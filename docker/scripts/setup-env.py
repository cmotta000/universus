#!/usr/bin/env python3
"""Generate private, matching credentials for the Docker Compose stack."""

import argparse
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import string
import time


def random_string(length):
    return "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(length))


def base64url(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def jwt(secret, role, issued_at):
    header = base64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    claims = base64url(json.dumps({
        "role": role, "iss": "supabase", "iat": issued_at,
        "exp": issued_at + 10 * 365 * 24 * 60 * 60,
    }, separators=(",", ":")).encode())
    payload = f"{header}.{claims}"
    signature = hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest()
    return f"{payload}.{base64url(signature)}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(".env.docker"))
    parser.add_argument(
        "--dominio",
        help="producao na VPS (ADR 0009): site e API em https://DOMINIO, "
             "atras do Caddy de compose.vps.yaml",
    )
    parser.add_argument(
        "--mostrar-anon", action="store_true",
        help="so imprime a ANON_KEY (publica por desenho) do arquivo ja gerado, "
             "para a Variable VITE_SUPABASE_ANON_KEY do GitHub",
    )
    args = parser.parse_args()
    if args.mostrar_anon:
        for linha in args.output.read_text(encoding="utf-8").splitlines():
            if linha.startswith("ANON_KEY="):
                print(linha.split("=", 1)[1])
                return
        parser.exit(1, f"ANON_KEY nao encontrada em {args.output}.\n")
    if args.dominio and not re.fullmatch(r"(?=.{1,253}$)([a-z0-9-]{1,63}\.)*[a-z0-9-]{1,63}", args.dominio):
        parser.exit(2, "--dominio: use so o nome, ex.: universus.exemplo.com.br\n")
    secret = random_string(64)
    issued_at = int(time.time())
    values = {
        "BIND_HOST": "127.0.0.1",
        "WEB_PORT": "8080",
        "KONG_HTTP_PORT": "54321",
        "STUDIO_PORT": "54323",
        "INBUCKET_PORT": "54324",
        "SITE_URL": "http://localhost:8080",
        "SUPABASE_PUBLIC_URL": "http://localhost:54321",
        "POSTGRES_PASSWORD": random_string(40),
        "JWT_SECRET": secret,
        "ANON_KEY": jwt(secret, "anon", issued_at),
        "SERVICE_ROLE_KEY": jwt(secret, "service_role", issued_at),
        "SECRET_KEY_BASE": random_string(64),
        "PG_META_CRYPTO_KEY": random_string(32),
        "ANTHROPIC_API_KEY": "",
    }
    if args.dominio:
        url = f"https://{args.dominio}"
        values.update({
            # Um dominio so: o Caddy manda /auth /rest /functions ... ao kong
            # e o resto ao front. Kong e Studio ficam so em 127.0.0.1.
            "DOMINIO": args.dominio,
            "SITE_URL": url,
            "SUPABASE_PUBLIC_URL": url,
            "ADDITIONAL_REDIRECT_URLS": f"{url},{url}/**",
            # Chave AES do Realtime (16 bytes); o compose.yaml usa uma fixa.
            "REALTIME_DB_ENC_KEY": random_string(16),
            # Login com Google: preencha e troque para true (ADR 0009).
            "GOOGLE_ENABLED": "false",
            "GOOGLE_CLIENT_ID": "",
            "GOOGLE_SECRET": "",
            # SMTP real antes de abrir cadastro por e-mail com confirmacao.
            "ENABLE_EMAIL_AUTOCONFIRM": "true",
            "SMTP_HOST": "inbucket",
            "SMTP_PORT": "1025",
            "SMTP_USER": "",
            "SMTP_PASS": "",
            "SMTP_ADMIN_EMAIL": f"nao-responda@{args.dominio}",
        })
    body = (
        "# Generated credentials: keep this file private and back it up with your data.\n"
        "# Adjust SITE_URL and SUPABASE_PUBLIC_URL before building for another host.\n"
        + "".join(f"{key}={value}\n" for key, value in values.items())
    )
    try:
        descriptor = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        parser.exit(1, f"{args.output} already exists; credentials were preserved.\n")
    with os.fdopen(descriptor, "w", encoding="utf-8") as output:
        output.write(body)
    print(f"Created {args.output} with mode 0600. No credentials were printed.")


if __name__ == "__main__":
    main()
