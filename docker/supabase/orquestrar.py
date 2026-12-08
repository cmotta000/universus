"""
Orquestrador do stack Supabase + front do Universus em Docker Compose
(docker/supabase/docker-compose.yml, projeto `universus-supabase`).

Um comando para o ciclo inteiro:

    python docker/supabase/orquestrar.py tudo

    [1] preparar   confere config/, cria .env opcionais vazios
    [2] build      imagens customizadas (db com migrations, edge com functions, web)
    [3] subir      para a CLI, `docker compose up -d` e confere o DNS da rede
                   (recria a rede sozinho se o DNS interno estiver quebrado)
    [4] esperar    todos os containers rodando e healthy
    [4b] migrar    aplica migrations novas num banco que ja tem dados
    [5] testar    o MANUAL-DE-TESTE.md automatizado (para no 1o erro grave)
    [6] publicar   push das 11 imagens :v1supa - SO se todos os testes passaram

Subcomandos avulsos:

    preparar | build | subir | esperar | migrar | testar | publicar
    checar-hub              confere se DOCKERHUB_USERNAME/DOCKERHUB_TOKEN
                            podem fazer push em luismotta19/* (o CD roda antes de tudo)
    status                  containers e health
    logs <servico>          ultimas linhas de log (db, auth, kong, storage...)
    atualizar <servico>     recria um servico sem derrubar o resto
    parar                   `compose down` (volumes e dados ficam)
    zerar --sim             `compose down -v` (banco volta vazio)
    voltar-cli              parar + `npm run db:start`

Opcoes de `tudo`: --sem-build, --sem-publicar.

Sem dependencias: so a biblioteca padrao do Python e o docker no PATH.
"""

from __future__ import annotations

import json
import os
import re
import socket
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent.parent
PROJETO = "universus-supabase"           # o `name:` do docker-compose.yml
COMPOSE = ("docker", "compose", "-f", "docker-compose.yml")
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
# Podem nao existir. O compose aceita env_file opcional, mas criar
# vazio deixa o estado (ligado/desligado) explicito no `preparar`.
# Vazio = recurso desligado (Google / IA).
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


def compose(*args: str, env: dict | None = None) -> subprocess.CompletedProcess:
    return rodar(*COMPOSE, *args, env=env)


def websocket_status(caminho: str) -> int:
    """Status HTTP do handshake WebSocket (101 = upgrade aceito)."""
    host, porta = API.split("//", 1)[1].split(":")
    pedido = (f"GET {caminho} HTTP/1.1\r\nHost: {host}:{porta}\r\n"
              "Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n"
              "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n")
    try:
        with socket.create_connection((host, int(porta)), timeout=10) as s:
            s.sendall(pedido.encode())
            linha = s.recv(256).split(b"\r\n", 1)[0].decode("latin-1")
        return int(linha.split()[1])
    except (OSError, ValueError, IndexError):
        return 0


def container_do(servico: str) -> str:
    cid = saida(*COMPOSE, "ps", "-q", servico)
    if not cid:
        raise Falha(f"nenhum container rodando para {servico}")
    return cid.splitlines()[0]


def psql(sql: str) -> str:
    return saida("docker", "exec", container_do("db"), "psql", "-U", "postgres", "-tAc", sql)


def psql_arquivo(arquivo: Path) -> tuple[bool, str]:
    """Roda um script SQL no db (via stdin). Devolve (passou, ultima linha util)."""
    return psql_texto(arquivo.read_text(encoding="utf-8"))


def psql_texto(sql: str) -> tuple[bool, str]:
    r = subprocess.run(
        [shutil.which("docker") or "docker", "exec", "-i", container_do("db"),
         "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q"],
        input=sql, text=True, encoding="utf-8",
        errors="replace", capture_output=True,
    )
    linhas = [l.strip() for l in (r.stderr + r.stdout).splitlines() if l.strip()]
    erro = next((l for l in linhas if l.startswith("ERROR")), "")
    oks = [l for l in linhas if "ok caso" in l]
    return r.returncode == 0, (f"{len(oks)} casos ok" if r.returncode == 0 else erro or (linhas or ["?"])[-1])


def paridade_ml() -> tuple[bool, str]:
    """ml/tests/paridade.py no servico `ml` (profile ml, python:3.12-slim
    sem build) gera o SQL com as probabilidades do Python; o db confere."""
    r = subprocess.run(
        [*COMPOSE, "--profile", "ml", "run", "--rm", "-T", "ml", "sh", "-c",
         "pip install -q --root-user-action=ignore -r ml/requirements.txt >/dev/null 2>&1"
         " && python -I ml/tests/paridade.py"],
        cwd=AQUI, text=True, encoding="utf-8", errors="replace", capture_output=True,
    )
    if r.returncode != 0 or not r.stdout.strip():
        linhas = [l for l in r.stderr.splitlines() if l.strip()]
        return False, "python falhou: " + (linhas or ["?"])[-1]
    return psql_texto(r.stdout)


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

    # O compose monta os arquivos do Kong direto do disco. Mudou o
    # kong.yml? `orquestrar.py atualizar kong` recarrega.
    return {}


# ------------------------------------------------------------- 2. build

def build() -> None:
    titulo("[2] build (db, edge_runtime, web)")
    compose("build", "db", "edge_runtime", "web")


# ------------------------------------------------------------- 3. subir

def liberar_portas() -> None:
    """CLI e compose usam as mesmas portas: so um pode rodar."""
    cli = saida("docker", "ps", "-q", "--filter", "name=supabase_db_universus")
    if cli:
        print("  parando o stack da Supabase CLI (dados ficam)")
        rodar("npx", "supabase", "stop", cwd=RAIZ, capturar=True)


# Nomes que o Kong e os servicos usam para se achar na rede do compose.
NOMES_DA_REDE = ["db", "auth", "rest", "realtime", "storage", "edge_runtime",
                 "supabase_auth_universus", "supabase_rest_universus"]


def dns_quebrado() -> list[str]:
    """Nomes que o DNS interno do Docker nao resolve, vistos de dentro do Kong.

    Ja aconteceu: uma rede criada com o Docker em outro modo (Swarm) ficou
    com os containers saudaveis, mas sem DNS - o Kong respondia 503 para
    tudo. Containers no ar nao provam que a rede funciona; isto prova.
    """
    try:
        kong = container_do("kong")
    except Falha:
        return NOMES_DA_REDE
    r = rodar("docker", "exec", kong, "sh", "-c",
              " ".join(f'getent hosts {n} >/dev/null || echo {n};' for n in NOMES_DA_REDE),
              checar=False, capturar=True)
    return r.stdout.split()


def recriar_rede(env: dict) -> None:
    """down (volumes ficam) + up: o compose cria a rede do zero."""
    print("  recriando a rede do compose (containers saem, volumes e dados ficam)")
    compose("down", "--remove-orphans")
    compose("up", "-d", "--no-build", "--pull", "never", "--remove-orphans", env=env)


def subir(env: dict) -> None:
    titulo("[3] subir")
    if saida("docker", "info", "--format", "{{.Swarm.LocalNodeState}}") == "active":
        print("  AVISO: o Docker esta em modo Swarm. O compose funciona, mas redes\n"
              "  criadas assim ja perderam o DNS interno. Para sair: docker swarm leave --force")
    liberar_portas()
    # Maquina nova ou CI: baixa do Hub so o que falta e so as imagens que
    # NAO sao construidas aqui (kong, auth, rest...). db, edge e web ficam
    # de fora (--ignore-buildable): essas vem sempre do build da etapa [2].
    compose("pull", "--ignore-buildable", "--policy", "missing", "--quiet", env=env)
    # --no-build: o build e a etapa [2]. --pull never: nada mais e baixado
    # no `up`. Sem isso, uma tag :v1supa mais nova no Hub poderia
    # substituir o build que vai ser testado.
    # O compose compara o ID da imagem: se o build mudou a imagem, ele
    # recria so aquele container.
    compose("up", "-d", "--no-build", "--pull", "never", "--remove-orphans", env=env)
    print("  containers no ar")

    # O Kong sobe por ultimo (depends_on). Dando uns segundos para o DNS
    # registrar todos, se ainda faltar nome a rede esta quebrada: recria.
    for _ in range(10):
        falhando = dns_quebrado()
        if not falhando:
            print("  rede ok: o Kong resolve todos os servicos")
            return
        time.sleep(3)
    print(f"  DNS interno nao resolve: {falhando}")
    recriar_rede(env)
    for _ in range(10):
        falhando = dns_quebrado()
        if not falhando:
            print("  rede ok depois de recriada")
            return
        time.sleep(3)
    raise Falha(f"DNS interno continua quebrado depois de recriar a rede: {falhando}\n"
                "  reinicie o Docker Desktop e rode de novo")


def ids_servicos() -> dict[str, str]:
    """servico -> ID do container do projeto (inclusive parados)."""
    linhas = saida(*COMPOSE, "ps", "-a", "--format",
                   "{{.Service}} {{.ID}}").splitlines()
    return dict(l.split() for l in linhas if l.strip())


def imagens_desatualizadas() -> list[str]:
    """Servicos cujo container roda uma imagem diferente da tag local."""
    desatualizados = []
    for servico, cid in ids_servicos().items():
        ref = saida("docker", "inspect", cid, "--format", "{{.Config.Image}}")
        r = rodar("docker", "image", "inspect", ref, "--format", "{{.Id}}",
                  checar=False, capturar=True)
        if r.returncode != 0:
            continue
        if saida("docker", "inspect", cid, "--format", "{{.Image}}") != r.stdout.strip():
            desatualizados.append(servico)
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
  # Variaveis :'x' do psql so valem em script/stdin, nunca com -c.
  printf "insert into supabase_migrations.schema_migrations (version, name) values (:'versao', :'nome');\n" \
    | psql -v ON_ERROR_STOP=1 -U postgres -q -v versao="$versao" -v nome="$nome"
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
        linhas = saida(*COMPOSE, "ps", "-a", "--format",
                       "{{.Service}}|{{.State}}|{{.Health}}").splitlines()
        estados = [l.split("|") for l in linhas if l.strip()]
        parados = [s for s, st, _ in estados if st != "running"]
        sem_saude = [s for s, st, h in estados if st == "running" and h not in ("", "healthy")]
        resumo = (f"{len(estados) - len(parados)}/{len(estados)} rodando, "
                  f"{len(sem_saude)} aguardando health")
        if resumo != ultimo:
            print(f"  [{int(time.time() - inicio):>3}s] {resumo}", flush=True)
            ultimo = resumo
        if estados and not parados and not sem_saude:
            # Ultima barreira: o Kong respondendo pela porta publicada.
            if http("GET", "/auth/v1/health", apikey=ler_env(AQUI / ".env", "ANON_KEY"))[0] == 200:
                print("  tudo pronto")
                return
        if time.time() - inicio > limite_s:
            raise Falha(f"passou de {limite_s}s. Pendentes: {parados + sem_saude}\n"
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
        checa("compose/imagens-locais", not velhos,
              "todas iguais as locais" if not velhos else f"desatualizados: {velhos}")

        # banco
        esperadas = len(list((RAIZ / "supabase" / "migrations").glob("*.sql")))
        aplicadas = int(psql("select count(*) from supabase_migrations.schema_migrations"))
        # rede: o Kong acha cada servico pelo DNS interno do compose
        falhando = dns_quebrado()
        checa("rede/dns-interno", not falhando,
              f"{len(NOMES_DA_REDE)} nomes resolvidos" if not falhando else f"sem DNS: {falhando}")

        checa("db/migrations", aplicadas == esperadas, f"{aplicadas} de {esperadas}")

        # ML: cold start da ordem adaptativa (dados de teste em transacao,
        # desfeitos no fim - ml/tests/cold_start.sql)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "cold_start.sql")
        checa("ml/cold-start", passou, detalhe)
        # ML: snapshot da chance de acerto (ADR 0007, camada A)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "snapshot_chance.sql")
        checa("ml/snapshot", passou, detalhe)
        # ML: RPC da chance de acerto para o professor (ADR 0007, camada B)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "chance_acerto.sql")
        checa("ml/chance", passou, detalhe)
        # ML: previa da chance antes de o aluno comecar (20261206150000)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "chance_previa.sql")
        checa("ml/previa", passou, detalhe)
        # ML: chance pelo nivel do aluno (20261207120000)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "chance_nivel.sql")
        checa("ml/nivel", passou, detalhe)
        # ML: relatorio de promocao (AUC, Brier, log loss, criterios)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "relatorio_promocao.sql")
        checa("ml/relatorio", passou, detalhe)
        # ML: o modelo ordena as perguntas e embaralha (20261211130000)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "modelo_ordena.sql")
        checa("ml/ordena", passou, detalhe)
        # ML: modelo ativo, um vigente por vez, chance v2 (20261211140000)
        passou, detalhe = psql_arquivo(RAIZ / "ml" / "tests" / "modelo_ativo.sql")
        checa("ml/ativo", passou, detalhe)
        # Quiz: imagens e Verdadeiro ou Falso (20261210120000)
        passou, detalhe = psql_arquivo(RAIZ / "supabase" / "tests" / "imagens_vf_teste.sql")
        checa("quiz/imagens-vf", passou, detalhe)
        # ML: paridade Python (treino) x SQL (jogo), mesmos eventos, 1e-6
        passou, detalhe = paridade_ml()
        checa("ml/paridade", passou, detalhe)

        # auth
        st, corpo = http("POST", "/auth/v1/signup", apikey=anon,
                         corpo={"email": email, "password": "senha-teste-123",
                                "data": {"nome": "Orquestrador"}})
        token = json.loads(corpo).get("access_token", "") if st == 200 else ""
        checa("auth/cadastro", bool(token), f"HTTP {st}")
        st, corpo = http("POST", "/auth/v1/token?grant_type=password", apikey=anon,
                         corpo={"email": email, "password": "senha-teste-123"})
        checa("auth/login-senha", st == 200 and b"access_token" in corpo, f"HTTP {st}")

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
            sem_chave = "ANTHROPIC_API_KEY" in texto
            executou = st == 200 or sem_chave
            checa("functions/executa", executou,
                  "sem ANTHROPIC_API_KEY (ok, IA desligada)" if sem_chave else f"HTTP {st} {texto[:60]}")

        # realtime: o handshake WebSocket atravessa o Kong (101 = aceito)
        st = websocket_status(f"/realtime/v1/websocket?apikey={anon}&vsn=1.0.0")
        checa("realtime/websocket", st == 101, f"HTTP {st}")

        # front e ferramentas
        st, _ = http("GET", "/healthz", base="http://localhost:8080")
        checa("web/healthz", st == 200, f"HTTP {st}")
        st, html = http("GET", "/", base="http://localhost:8080")
        js = re.search(rb'/assets/[^"]+\.js', html) if st == 200 else None
        _, bundle = http("GET", js.group().decode(), base="http://localhost:8080") if js else (0, b"")
        checa("web/bundle-aponta-kong", API.encode() in bundle,
              "VITE_SUPABASE_URL = Kong local" if API.encode() in bundle else "URL do Kong ausente no JS")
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

# Erros de permissao nao melhoram com nova tentativa: falha na hora.
ERROS_DE_PERMISSAO = ("insufficient scopes", "authentication required",
                      "requested access to the resource is denied", "unauthorized")

MSG_TOKEN_SEM_ESCRITA = (
    "o token do Docker Hub nao tem permissao de escrita em {usuario}/*.\n"
    "  Gere um Personal Access Token com escopo 'Read & Write' em\n"
    "  https://app.docker.com/settings/personal-access-tokens e atualize o secret\n"
    "  DOCKERHUB_TOKEN do repositorio (Settings > Secrets and variables > Actions).\n"
    "  DOCKERHUB_USERNAME precisa ser '{usuario}' (ou um membro com escrita nos repos)."
)


def _push(ref: str) -> None:
    print(f"  push {ref}", flush=True)
    r = rodar("docker", "push", ref, checar=False, capturar=True)
    if r.returncode == 0:
        return
    erro = (r.stderr or r.stdout or "").strip()
    if any(m in erro.lower() for m in ERROS_DE_PERMISSAO):
        raise Falha(f"push negado: {ref}\n  {erro[-300:]}\n  "
                    + MSG_TOKEN_SEM_ESCRITA.format(usuario=USUARIO_HUB))
    # Rede instavel derrubou um push no teste manual: tenta de novo uma vez.
    print("    falhou, tentando de novo")
    rodar("docker", "push", ref, capturar=True)


def checar_hub() -> None:
    """Pede ao auth.docker.io um token de push e confere se 'push' foi concedido.

    Roda em segundos, entao o CD descobre um token errado antes dos ~40 min de
    build e testes. Usa DOCKERHUB_USERNAME e DOCKERHUB_TOKEN do ambiente.
    """
    import base64
    titulo("checar permissao de push no Docker Hub")
    usuario = os.environ.get("DOCKERHUB_USERNAME", "").strip()
    token = os.environ.get("DOCKERHUB_TOKEN", "").strip()
    if not usuario or not token:
        raise Falha("defina DOCKERHUB_USERNAME e DOCKERHUB_TOKEN (secrets do repositorio).")
    basic = base64.b64encode(f"{usuario}:{token}".encode()).decode()
    for nome in IMAGENS:
        repo = f"{USUARIO_HUB}/{nome}"
        url = ("https://auth.docker.io/token?service=registry.docker.io"
               f"&scope=repository:{repo}:pull,push")
        req = urllib.request.Request(url, headers={"Authorization": f"Basic {basic}"})
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                jwt = json.load(resp)["token"]
        except urllib.error.HTTPError as e:
            if e.code == 401:
                raise Falha("DOCKERHUB_USERNAME/DOCKERHUB_TOKEN recusados pelo Docker Hub "
                            "(usuario errado ou token revogado).") from None
            raise Falha(f"auth.docker.io respondeu HTTP {e.code} para {repo}") from None
        carga = jwt.split(".")[1]
        carga += "=" * (-len(carga) % 4)
        acessos = json.loads(base64.urlsafe_b64decode(carga)).get("access", [])
        acoes = {a for item in acessos if item.get("name") == repo
                 for a in item.get("actions", [])}
        if "push" not in acoes:
            raise Falha(f"sem 'push' em {repo} (concedido: {sorted(acoes) or 'nada'}).\n  "
                        + MSG_TOKEN_SEM_ESCRITA.format(usuario=USUARIO_HUB))
    print(f"  ok: push liberado nas {len(IMAGENS)} imagens de {USUARIO_HUB}/*")


def publicar() -> None:
    titulo("[6] publicar no Docker Hub")
    # TAGS_EXTRAS (ex.: "sha-abc123,2026-12-01") publica as mesmas imagens com
    # tags adicionais; o CD usa para ter uma tag imutavel por commit.
    extras = [t.strip() for t in os.environ.get("TAGS_EXTRAS", "").split(",") if t.strip()]
    for nome in IMAGENS:
        ref = f"{USUARIO_HUB}/{nome}:{TAG}"
        _push(ref)
        for extra in extras:
            ref_extra = f"{USUARIO_HUB}/{nome}:{extra}"
            rodar("docker", "tag", ref, ref_extra)
            _push(ref_extra)


# ------------------------------------------------------------ comandos

def status() -> None:
    compose("ps", "-a")


def logs(servico: str) -> None:
    compose("logs", "--tail", "60", "--no-log-prefix", servico)


def atualizar(servico: str) -> None:
    titulo(f"atualizar {servico}")
    # --no-deps: so este servico; os outros continuam no ar.
    compose("up", "-d", "--no-build", "--pull", "never", "--no-deps",
            "--force-recreate", "--wait", servico)


def parar() -> None:
    titulo("parar")
    compose("down", "--remove-orphans")
    print("  containers removidos (volumes mantidos)")


def zerar(confirmado: bool) -> None:
    if not confirmado:
        raise Falha("isto apaga o banco e os arquivos do Storage do compose.\n"
                    "  confirme com: python docker/supabase/orquestrar.py zerar --sim")
    titulo("zerar")
    compose("down", "--remove-orphans", "--volumes")
    print("  containers e volumes removidos")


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
        elif cmd == "checar-hub":
            checar_hub()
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
