"""
Gera a configuracao local do stack Supabase em Docker Compose.

Le os containers que a Supabase CLI sobe (`npm run db:start`) e copia
para esta pasta tudo o que o docker-compose.yml precisa e que NAO pode
ir para uma imagem publica no Docker Hub:

  config/env/<servico>.env   variaveis de cada container (senhas, JWT,
                             chave privada de assinatura do GoTrue)
  config/kong/               kong.yml (rotas + chaves de API) e certs

E tambem o que vai DENTRO das imagens (nada secreto):

  db/postgresql.schema.sql   SQL que a CLI roda ao criar o banco
  edge/main/index.ts         servico principal do edge runtime

Uso (com o stack da CLI no ar):
    npm run db:start
    python docker/supabase/gerar-config.py

A pasta config/ esta no .gitignore. Rode de novo sempre que atualizar
a Supabase CLI: versoes novas mudam imagens e variaveis.
"""

import json
import os
import subprocess
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
PROJETO = "universus"
SERVICOS = ["db", "kong", "auth", "rest", "realtime", "storage",
            "edge_runtime", "studio", "pg_meta", "inbucket"]

# Variaveis que dependem de caminho da maquina de quem gerou, ou que a
# imagem do edge ja traz embutidas. Ficam fora dos .env.
IGNORAR = {
    "studio": {"SNIPPETS_MANAGEMENT_FOLDER", "EDGE_FUNCTIONS_MANAGEMENT_FOLDER"},
    "edge_runtime": {"SUPABASE_INTERNAL_FUNCTIONS_CONFIG"},
}


def docker(*args: str) -> str:
    return subprocess.run(["docker", *args], check=True, capture_output=True,
                          text=True, encoding="utf-8").stdout


def inspecionar(nome: str) -> dict:
    return json.loads(docker("inspect", nome))[0]


def env_do_container(servico: str) -> list[str]:
    container = inspecionar(f"supabase_{servico}_{PROJETO}")
    imagem = json.loads(docker("image", "inspect", container["Config"]["Image"]))[0]
    padrao = set(imagem["Config"].get("Env") or [])
    ignorar = IGNORAR.get(servico, set())
    linhas = []
    for item in container["Config"]["Env"]:
        if item in padrao:
            continue
        chave, valor = item.split("=", 1)
        if chave in ignorar:
            continue
        # Formato de env_file do compose: sem aspas, uma por linha.
        # Valor com quebra de linha nao existe nestes containers.
        linhas.append(f"{chave}={valor}")
    return linhas


def copiar_de(container: str, origem: str, destino: str) -> None:
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    subprocess.run(["docker", "cp", f"{container}:{origem}", destino],
                   check=True, env=env)


def schema_do_banco() -> str:
    # A CLI escreve o SQL via heredoc no comando do container:
    #   cat <<'EOF' > /etc/postgresql.schema.sql && ... \n<SQL>\nEOF\n...
    cmd = inspecionar(f"supabase_db_{PROJETO}")["Config"]["Cmd"][-1]
    corpo = cmd.split("exec docker-entrypoint.sh postgres -D /etc/postgresql", 1)[1]
    corpo = corpo.split("\n", 1)[1]
    return corpo.split("\nEOF\n", 1)[0] + "\n"


def main() -> int:
    try:
        docker("inspect", f"supabase_db_{PROJETO}")
    except subprocess.CalledProcessError:
        print("O stack da CLI nao esta no ar. Rode `npm run db:start` antes.")
        return 1

    for servico in SERVICOS:
        caminho = os.path.join(AQUI, "config", "env", f"{servico}.env")
        os.makedirs(os.path.dirname(caminho), exist_ok=True)
        with open(caminho, "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(env_do_container(servico)) + "\n")
        print("env  ", os.path.relpath(caminho, AQUI))

    # .env desta pasta: o compose le para interpolar ${ANON_KEY} no build
    # do front. A anon key local e a mesma do `npm run db:status`.
    anon = next(linha.split("=", 1)[1] for linha in env_do_container("storage")
                if linha.startswith("ANON_KEY="))
    with open(os.path.join(AQUI, ".env"), "w", encoding="utf-8", newline="\n") as f:
        f.write(f"ANON_KEY={anon}\n")
    print("env   .env (ANON_KEY)")

    kong = f"supabase_kong_{PROJETO}"
    for arquivo in ["kong.yml", "custom_nginx.template", "localhost.crt", "localhost.key"]:
        copiar_de(kong, f"/home/kong/{arquivo}",
                  os.path.join(AQUI, "config", "kong", arquivo))
        print("kong ", arquivo)

    with open(os.path.join(AQUI, "db", "postgresql.schema.sql"), "w",
              encoding="utf-8", newline="\n") as f:
        f.write(schema_do_banco())
    print("db    postgresql.schema.sql")

    copiar_de(f"supabase_edge_runtime_{PROJETO}", "/root/index.ts",
              os.path.join(AQUI, "edge", "main", "index.ts"))
    print("edge  main/index.ts")
    return 0


if __name__ == "__main__":
    sys.exit(main())
