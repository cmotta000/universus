"""
Orquestrador do stack Supabase + front do Universus em Docker Swarm.

Um comando para o ciclo inteiro:

    python docker/supabase/orquestrar.py tudo

    [1] preparar   confere config/, cria .env opcionais vazios, hash das configs
    [2] build      imagens customizadas (db com migrations, edge com functions, web)
    [3] subir      libera as portas (CLI/compose) e faz `docker stack deploy`
    [4] esperar    todos os servicos 1/1 e healthy
    [4b] migrar    aplica migrations novas num banco que ja tem dados
    [5] testar    o MANUAL-DE-TESTE.md automatizado (para no 1o erro grave)
    [6] publicar   push das 11 imagens :v1supa - SO se todos os testes passaram

Subcomandos avulsos:

    preparar | build | subir | esperar | migrar | testar | publicar
    status                  servicos e replicas
    logs <servico>          ultimas linhas de log (db, auth, kong, storage...)
    atualizar <servico>     reinicia um servico sem derrubar o resto
    parar                   remove o stack (volumes e dados ficam)
    zerar --sim             remove o stack E os volumes (banco volta vazio)
    voltar-cli              parar + `npm run db:start`

Opcoes de `tudo`: --sem-build, --sem-publicar.

Sem dependencias: so a biblioteca padrao do Python e o docker no PATH.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent.parent
STACK = "universus"
API = "http://127.0.0.1:54321"

# Ordem de push: as customizadas primeiro (sao as que mudam).
IMAGENS = [
    "universus-supabase-db", "universus-supabase-edge-runtime", "universus-web",
    "universus-supabase-kong", "universus-supabase-auth", "universus-supabase-rest",
    "universus-supabase-realtime", "universus-supabase-storage",
    "universus-supabase-studio", "universus-supabase-pg-meta",
    "universus-supabase-inbucket",
]
TAG = "v1supa"
USUARIO_HUB = "luismotta19"

ENV_OBRIGATORIOS = ["db", "kong", "auth", "rest", "realtime", "storage",
                    "edge_runtime", "studio", "pg_meta", "inbucket"]
# Podem nao existir; o Swarm nao aceita env_file opcional, entao
# criamos vazios. Vazio = recurso desligado (Google / IA).
ENV_OPCIONAIS = ["auth-google", "segredos"]
ARQUIVOS_KONG = ["kong.yml", "custom_nginx.template", "localhost.crt", "localhost.key"]

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


# ---------------------------------------------------------------- util

class Falha(Exception):
    """Erro esperado: mensagem para o usuario, sem traceback."""


def titulo(texto: str) -> None:
    print(f"\n== {texto}", flush=True)


def rodar(*cmd: str, checar: bool = True, capturar: bool = False,
          env: dict | None = None, cwd: Path = AQUI) -> subprocess.CompletedProcess:
    exe = shutil.which(cmd[0]) or cmd[0]
    resultado = subprocess.run(
        [exe, *cmd[1:]], cwd=cwd, text=True, encoding="utf-8", errors="replace",
        capture_output=capturar, env={**os.environ, **(env or {})},
    )
    if checar and resultado.returncode != 0:
        detalhe = (resultado.stderr or resultado.stdout or "").strip()[-800:] if capturar else ""
        raise Falha(f"comando falhou: {' '.join(cmd)}\n{detalhe}")
    return resultado


def saida(*cmd: str) -> str:
    return rodar(*cmd, capturar=True).stdout.strip()


def ler_env(arquivo: Path, chave: str) -> str:
    for linha in arquivo.read_text(encoding="utf-8").splitlines():
        if linha.startswith(f"{chave}="):
            return linha.split("=", 1)[1].strip()
    raise Falha(f"{chave} nao encontrada em {arquivo}")


def http(metodo: str, caminho: str, *, token: str | None = None, apikey: str | None = None,
         corpo: bytes | dict | None = None, tipo: str = "application/json",
         base: str = API) -> tuple[int, bytes]:
    """Requisicao simples. Devolve (status, corpo) - nunca levanta por HTTP 4xx/5xx."""
    if isinstance(corpo, dict):
        corpo = json.dumps(corpo).encode()
    req = urllib.request.Request(base + caminho, data=corpo, method=metodo)
    if apikey:
        req.add_header("apikey", apikey)
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    if corpo is not None:
        req.add_header("Content-Type", tipo)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
        return 0, str(e).encode()


def container_do(servico: str) -> str:
    cid = saida("docker", "ps", "-q", "--filter",
                f"label=com.docker.swarm.service.name={STACK}_{servico}")
    if not cid:
        raise Falha(f"nenhum container rodando para {servico}")
    return cid.splitlines()[0]


def psql(sql: str) -> str:
    return saida("docker", "exec", container_do("db"), "psql", "-U", "postgres", "-tAc", sql)


# ---------------------------------------------------------- 1. preparar

def preparar() -> dict:
    titulo("[1] preparar")
    faltando = [f"config/env/{n}.env" for n in ENV_OBRIGATORIOS
                if not (AQUI / "config" / "env" / f"{n}.env").exists()]
    faltando += [f"config/kong/{a}" for a in ARQUIVOS_KONG
                 if not (AQUI / "config" / "kong" / a).exists()]
    if not (AQUI / ".env").exists():
        faltando.append(".env")
    if faltando:
        raise Falha("falta a config local: " + ", ".join(faltando) +
                    "\n  rode: npm run db:start && python docker/supabase/gerar-config.py")

    for nome in ENV_OPCIONAIS:
        arquivo = AQUI / "config" / "env" / f"{nome}.env"
        if not arquivo.exists():
            arquivo.write_text("", encoding="utf-8")
            print(f"  criado vazio: {arquivo.relative_to(AQUI)}")
        estado = "ligado" if arquivo.read_text(encoding="utf-8").strip() else "desligado"
        print(f"  {nome:<12} {estado}")

    h = hashlib.sha256()
    for a in ARQUIVOS_KONG:
        h.update((AQUI / "config" / "kong" / a).read_bytes())
    hash_config = h.hexdigest()[:12]
    print(f"  hash das configs do Kong: {hash_config}")
    return {"CONFIG_HASH": hash_config}


# ------------------------------------------------------------- 2. build

def build() -> None:
    titulo("[2] build (db, edge_runtime, web)")
    rodar("docker", "compose", "-f", "docker-compose.yml", "build", "db", "edge_runtime", "web")


# ------------------------------------------------------------- 3. subir

def garantir_swarm() -> None:
    estado = saida("docker", "info", "--format", "{{.Swarm.LocalNodeState}}")
    if estado == "active":
        return
    print("  Docker ainda nao esta em modo Swarm - iniciando (docker swarm init)")
    r = rodar("docker", "swarm", "init", checar=False, capturar=True)
    if r.returncode != 0:
        # Mais de uma interface de rede: o Swarm pede para escolher.
        rodar("docker", "swarm", "init", "--advertise-addr", "127.0.0.1", capturar=True)


def liberar_portas() -> None:
    """CLI, compose e Swarm usam as mesmas portas: so um pode rodar."""
    compose = saida("docker", "ps", "-q", "--filter", "label=com.docker.compose.project=universus-supabase")
    if compose:
        print("  parando o stack do docker compose (volumes ficam)")
        rodar("docker", "compose", "-f", "docker-compose.yml", "down", capturar=True)
    cli = saida("docker", "ps", "-q", "--filter", "name=supabase_db_universus")
    if cli:
        print("  parando o stack da Supabase CLI (dados ficam)")
        rodar("npx", "supabase", "stop", cwd=RAIZ, capturar=True)


def subir(env: dict) -> None:
    titulo("[3] subir")
    garantir_swarm()
    liberar_portas()
    # --resolve-image never: usa as imagens LOCAIS. Assim o que acabou de
    # ser construido e testado antes de ir para o Hub.
    # Isso nao basta: com a tag ja publicada no Hub, o Swarm faz `pull` ao
    # iniciar cada task referenciada por TAG e sobrescreve o build local com
    # a imagem antiga. Referenciada por DIGEST que ja existe localmente, ele
    # nao puxa - por isso as customizadas vao fixadas no digest local.
    rodar("docker", "stack", "deploy", "-c", "stack.yml", "--prune",
          "--resolve-image", "never", "--detach=true", STACK,
          env={**env, **digests_locais()})
    print("  deploy enviado")
    sincronizar_imagens()


CUSTOMIZADAS = {"IMG_DB": "universus-supabase-db",
                "IMG_EDGE": "universus-supabase-edge-runtime",
                "IMG_WEB": "universus-web"}


def digests_locais() -> dict:
    """IMG_* do stack.yml apontando para repo@digest da imagem local."""
    env = {}
    for var, nome in CUSTOMIZADAS.items():
        repo = f"{USUARIO_HUB}/{nome}"
        r = rodar("docker", "image", "inspect", f"{repo}:{TAG}", "--format", "{{.Id}}",
                  checar=False, capturar=True)
        if r.returncode == 0 and r.stdout.strip().startswith("sha256:"):
            env[var] = f"{repo}@{r.stdout.strip()}"
            print(f"  {nome}: fixada em {r.stdout.strip()[:19]}")
    return env


def ref_local(spec: str) -> str:
    """Tag local equivalente a imagem da spec (que pode vir como repo@digest)."""
    ref = spec.split("@")[0]
    if ":" not in ref.rsplit("/", 1)[-1]:
        ref += f":{TAG}"
    return ref


def sincronizar_imagens() -> None:
    """Troca os containers que rodam uma imagem mais velha que a local.

    A tag e sempre :v1supa. Depois de um build, a imagem local muda mas a
    spec do servico continua igual - e o Swarm so recria task quando a
    spec muda. Sem isto, o `testar` rodaria contra os containers antigos e
    o `publicar` mandaria para o Hub imagens que nunca foram testadas.
    """
    for servico in imagens_desatualizadas():
        print(f"  {servico}: imagem nova, recriando o container")
        # --no-resolve-image: sem isso o `service update` consulta o Hub,
        # puxa a :v1supa publicada (antiga) e sobrescreve a tag local recem
        # construida - os testes rodariam contra a imagem velha.
        rodar("docker", "service", "update", "--force", "--no-resolve-image",
              "--detach=true", servico, capturar=True)


def imagens_desatualizadas() -> list[str]:
    """Servicos com algum container rodando imagem diferente da local."""
    desatualizados = []
    servicos = saida("docker", "service", "ls", "--filter",
                     f"label=com.docker.stack.namespace={STACK}",
                     "--format", "{{.Name}}").splitlines()
    for servico in servicos:
        ref = ref_local(saida("docker", "service", "inspect", servico, "--format",
                              "{{.Spec.TaskTemplate.ContainerSpec.Image}}"))
        local = saida("docker", "image", "inspect", ref, "--format", "{{.Id}}")
        cids = saida("docker", "ps", "-q", "--filter",
                     f"label=com.docker.swarm.service.name={servico}").splitlines()
        for cid in cids:
            if saida("docker", "inspect", cid, "--format", "{{.Image}}") != local:
                desatualizados.append(servico)
                break
    return desatualizados


def migrar() -> None:
    """Aplica as migrations que o banco ainda nao tem.

    A imagem do db so roda migrations no 1o boot (volume vazio). Num banco
    que ja tem dados, migration nova ficaria de fora - e o teste
    db/migrations bloquearia a publicacao. Aqui aplicamos so as pendentes,
    a partir dos arquivos embutidos na propria imagem (a mesma versao que
    sera publicada), e registramos na tabela da Supabase CLI.
    """
    titulo("[4b] migrations pendentes")
    script = r'''
set -eu
dir=/docker-entrypoint-initdb.d/universus-migrations
aplicadas=$(psql -U postgres -tAc "select version from supabase_migrations.schema_migrations")
n=0
for sql in "$dir"/*.sql; do
  arquivo=$(basename "$sql" .sql); versao=${arquivo%%_*}; nome=${arquivo#*_}
  echo "$aplicadas" | grep -qx "$versao" && continue
  echo "  aplicando $arquivo"
  psql -v ON_ERROR_STOP=1 -U postgres -q -f "$sql"
  psql -v ON_ERROR_STOP=1 -U postgres -q -v versao="$versao" -v nome="$nome" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values (:'versao', :'nome')"
  n=$((n+1))
done
echo "  $n migration(s) aplicada(s)"
'''
    print(saida("docker", "exec", container_do("db"), "sh", "-c", script))


# ----------------------------------------------------------- 4. esperar

def esperar(limite_s: int = 420) -> None:
    titulo("[4] esperar ficar saudavel")
    inicio = time.time()
    ultimo = ""
    while True:
        servicos = saida("docker", "service", "ls", "--filter",
                         f"label=com.docker.stack.namespace={STACK}",
                         "--format", "{{.Name}} {{.Replicas}}").splitlines()
        conteineres = saida("docker", "ps", "--filter",
                            f"label=com.docker.stack.namespace={STACK}",
                            "--format", "{{.Label \"com.docker.swarm.service.name\"}} {{.Status}}").splitlines()
        pendentes = [s.split()[0] for s in servicos
                     if s.split()[1].split("/")[0] != s.split()[1].split("/")[1].split()[0]]
        nao_saudaveis = [c.split()[0] for c in conteineres
                         if "(health: starting)" in c or "(unhealthy)" in c]
        # Troca de imagem em andamento (start-first deixa o container velho
        # saudavel ate o novo subir) ou ainda nao iniciada.
        em_troca = [s.split()[0] for s in servicos
                    if saida("docker", "service", "inspect", s.split()[0], "--format",
                             "{{if .UpdateStatus}}{{.UpdateStatus.State}}{{end}}") == "updating"]
        if not em_troca and not pendentes:
            em_troca = imagens_desatualizadas()
        resumo = (f"{len(servicos) - len(pendentes)}/{len(servicos)} rodando, "
                  f"{len(nao_saudaveis)} aguardando health, {len(em_troca)} trocando imagem")
        if resumo != ultimo:
            print(f"  [{int(time.time() - inicio):>3}s] {resumo}", flush=True)
            ultimo = resumo
        if servicos and not pendentes and not nao_saudaveis and not em_troca:
            # Ultima barreira: o Kong respondendo pela porta publicada.
            if http("GET", "/auth/v1/health", apikey=ler_env(AQUI / ".env", "ANON_KEY"))[0] == 200:
                print("  tudo pronto")
                return
        if time.time() - inicio > limite_s:
            raise Falha(f"passou de {limite_s}s. Pendentes: {pendentes + nao_saudaveis + em_troca}\n"
                        f"  veja: python docker/supabase/orquestrar.py logs <servico>")
        time.sleep(5)


# ------------------------------------------------------------ 5. testar

def testar() -> bool:
    titulo("[5] testar")
    anon = ler_env(AQUI / ".env", "ANON_KEY")
    srv = ler_env(AQUI / "config" / "env" / "storage.env", "SERVICE_KEY")
    email = f"orquestrador-{int(time.time())}@example.com"
    bucket = f"orquestrador-{int(time.time())}"
    resultados: list[tuple[str, bool, str]] = []

    def checa(nome: str, ok: bool, detalhe: str = "") -> bool:
        resultados.append((nome, ok, detalhe))
        print(f"  {'ok    ' if ok else 'FALHOU'} {nome:<28} {detalhe}", flush=True)
        return ok

    try:
        # O que esta rodando e exatamente o que sera publicado?
        velhos = imagens_desatualizadas()
        checa("swarm/imagens-locais", not velhos,
              "todas iguais as locais" if not velhos else f"desatualizados: {velhos}")

        # banco
        esperadas = len(list((RAIZ / "supabase" / "migrations").glob("*.sql")))
        aplicadas = int(psql("select count(*) from supabase_migrations.schema_migrations"))
        checa("db/migrations", aplicadas == esperadas, f"{aplicadas} de {esperadas}")

        # auth
        st, corpo = http("POST", "/auth/v1/signup", apikey=anon,
                         corpo={"email": email, "password": "senha-teste-123",
                                "data": {"nome": "Orquestrador"}})
        token = json.loads(corpo).get("access_token", "") if st == 200 else ""
        checa("auth/cadastro", bool(token), f"HTTP {st}")

        # rest + RLS
        if token:
            st, corpo = http("GET", f"/rest/v1/profiles?select=role&email=eq.{email}",
                             apikey=anon, token=token)
            perfis = json.loads(corpo) if st == 200 else []
            checa("rest/profile-do-trigger", len(perfis) == 1, f"{perfis}")
        st, corpo = http("GET", "/rest/v1/profiles?select=id", apikey=anon)
        checa("rls/anon-nao-ve-nada", st == 200 and json.loads(corpo) == [], f"HTTP {st} {corpo[:40]!r}")

        # storage - ciclo completo
        conteudo = b"ola universus"
        st, _ = http("POST", "/storage/v1/bucket", apikey=srv, token=srv,
                     corpo={"id": bucket, "name": bucket, "public": False})
        checa("storage/criar-bucket", st == 200, f"HTTP {st}")
        st, _ = http("POST", f"/storage/v1/object/{bucket}/pasta/teste.txt", apikey=srv,
                     token=srv, corpo=conteudo, tipo="text/plain")
        checa("storage/upload", st == 200, f"HTTP {st}")
        st, corpo = http("GET", f"/storage/v1/object/{bucket}/pasta/teste.txt", apikey=srv, token=srv)
        checa("storage/download", st == 200 and corpo == conteudo, f"HTTP {st}")
        st, _ = http("GET", f"/storage/v1/object/{bucket}/pasta/teste.txt", apikey=anon, token=anon)
        checa("storage/anon-bloqueado", st >= 400, f"HTTP {st}")
        st, corpo = http("POST", f"/storage/v1/object/sign/{bucket}/pasta/teste.txt",
                         apikey=srv, token=srv, corpo={"expiresIn": 60})
        url = json.loads(corpo).get("signedURL", "") if st == 200 else ""
        st2, corpo2 = http("GET", "/storage/v1" + url) if url else (0, b"")
        checa("storage/url-assinada", st2 == 200 and corpo2 == conteudo, f"HTTP {st2}")

        # edge functions
        st, _ = http("POST", "/functions/v1/classificar-questoes", apikey=anon,
                     token="token-invalido", corpo={})
        checa("functions/jwt-invalido-401", st == 401, f"HTTP {st}")
        if token:
            st, corpo = http("POST", "/functions/v1/classificar-questoes", apikey=anon, token=token,
                             corpo={"questoes": [{"pergunta": "Quanto e 2+2?",
                                                  "alternativas": ["3", "4", "5", "6"]}]})
            texto = corpo.decode("utf-8", "replace")
            sem_chave = "GEMINI_API_KEY" in texto
            executou = st == 200 or sem_chave
            checa("functions/executa", executou,
                  "sem GEMINI_API_KEY (ok, IA desligada)" if sem_chave else f"HTTP {st} {texto[:60]}")

        # front e ferramentas
        st, _ = http("GET", "/healthz", base="http://localhost:8080")
        checa("web/healthz", st == 200, f"HTTP {st}")
        st, _ = http("GET", "/ranking", base="http://localhost:8080")
        checa("web/rota-spa", st == 200, f"HTTP {st}")
        st, _ = http("GET", "/", base="http://127.0.0.1:54323")
        checa("studio", 0 < st < 500, f"HTTP {st}")
        st, _ = http("GET", "/", base="http://127.0.0.1:54324")
        checa("mailpit", st == 200, f"HTTP {st}")
    finally:
        # Limpeza sempre, mesmo se algo falhou no meio.
        http("DELETE", f"/storage/v1/object/{bucket}", apikey=srv, token=srv,
             corpo={"prefixes": ["pasta/teste.txt"]})
        http("DELETE", f"/storage/v1/bucket/{bucket}", apikey=srv, token=srv)
        try:
            psql(f"delete from auth.users where email = '{email}'")
        except Falha:
            pass

    falhas = [r for r in resultados if not r[1]]
    print(f"\n  {len(resultados) - len(falhas)}/{len(resultados)} testes passaram")
    return not falhas


# ---------------------------------------------------------- 6. publicar

def publicar() -> None:
    titulo("[6] publicar no Docker Hub")
    for nome in IMAGENS:
        ref = f"{USUARIO_HUB}/{nome}:{TAG}"
        print(f"  push {ref}", flush=True)
        r = rodar("docker", "push", ref, checar=False, capturar=True)
        if r.returncode != 0:
            # Rede instavel derrubou um push no teste manual: tenta de novo uma vez.
            print("    falhou, tentando de novo")
            rodar("docker", "push", ref, capturar=True)


# ------------------------------------------------------------ comandos

def status() -> None:
    rodar("docker", "stack", "services", STACK)


def logs(servico: str) -> None:
    rodar("docker", "service", "logs", "--tail", "60", "--no-trunc", f"{STACK}_{servico}")


def atualizar(servico: str) -> None:
    titulo(f"atualizar {servico}")
    rodar("docker", "service", "update", "--force", "--detach=false", f"{STACK}_{servico}")


def parar() -> None:
    titulo("parar")
    rodar("docker", "stack", "rm", STACK, checar=False)
    # stack rm volta antes de os containers sairem; esperar evita "porta
    # em uso" num `subir` logo em seguida.
    for _ in range(60):
        if not saida("docker", "ps", "-q", "--filter", f"label=com.docker.stack.namespace={STACK}"):
            break
        time.sleep(2)
    print("  stack removido (volumes mantidos)")


def zerar(confirmado: bool) -> None:
    if not confirmado:
        raise Falha("isto apaga o banco e os arquivos do Storage do Swarm.\n"
                    "  confirme com: python docker/supabase/orquestrar.py zerar --sim")
    parar()
    for vol in ("db-data", "storage-data"):
        rodar("docker", "volume", "rm", f"{STACK}_{vol}", checar=False, capturar=True)
    print("  volumes removidos")


def voltar_cli() -> None:
    parar()
    titulo("subindo a Supabase CLI")
    rodar("npm", "run", "db:start", cwd=RAIZ)


def tudo(args: list[str]) -> int:
    env = preparar()
    if "--sem-build" not in args:
        build()
    subir(env)
    esperar()
    migrar()
    if not testar():
        print("\nTESTES FALHARAM - nada foi publicado. O stack continua no ar para investigar.")
        return 1
    if "--sem-publicar" in args:
        print("\nTudo verde. Publicacao pulada (--sem-publicar).")
    else:
        publicar()
        print("\nTudo verde e publicado no Docker Hub.")
    print("  front http://localhost:8080 | API :54321 | Studio :54323 | e-mails :54324")
    return 0


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help", "ajuda"):
        print(__doc__)
        return 0
    cmd, args = argv[0], argv[1:]
    try:
        if cmd == "tudo":
            return tudo(args)
        if cmd == "preparar":
            preparar()
        elif cmd == "build":
            build()
        elif cmd == "subir":
            subir(preparar())
        elif cmd == "esperar":
            esperar()
        elif cmd == "migrar":
            migrar()
        elif cmd == "testar":
            return 0 if testar() else 1
        elif cmd == "publicar":
            publicar()
        elif cmd == "status":
            status()
        elif cmd == "logs" and args:
            logs(args[0])
        elif cmd == "atualizar" and args:
            atualizar(args[0])
        elif cmd == "parar":
            parar()
        elif cmd == "zerar":
            zerar("--sim" in args)
        elif cmd == "voltar-cli":
            voltar_cli()
        else:
            print(f"comando desconhecido: {' '.join(argv)}\n")
            print(__doc__)
            return 2
        return 0
    except Falha as e:
        print(f"\nERRO: {e}")
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
