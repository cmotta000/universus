#!/usr/bin/env python3
"""Exercise a disposable Docker stack without calling the paid Anthropic API.

Creates two temporary users and removes them through Auth's admin API afterward.
Only run against a stack that you own and intend to test.
"""

import argparse
import json
import os
from pathlib import Path
import secrets
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def read_env(path):
    values = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                values[key] = value.strip().strip("\"'")
    values.update(os.environ)
    return values


def request(url, method="GET", headers=None, body=None):
    data = body if isinstance(body, bytes) else json.dumps(body).encode() if body is not None else None
    all_headers = dict(headers or {})
    if data is not None:
        all_headers.setdefault("Content-Type", "application/octet-stream" if isinstance(body, bytes) else "application/json")
    req = Request(url, method=method, headers=all_headers, data=data)
    try:
        with urlopen(req, timeout=90) as response:
            return response.status, response.read(), response.headers
    except HTTPError as error:
        return error.code, error.read(), error.headers


def expect(status, allowed, label):
    if status not in allowed:
        raise RuntimeError(f"{label}: HTTP {status}, expected {sorted(allowed)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=Path(".env.docker"))
    parser.add_argument("--with-frontend", action="store_true", help="Also check the existing frontend image")
    args = parser.parse_args()
    env = read_env(args.env_file)
    api = env.get("SUPABASE_PUBLIC_URL", "http://localhost:54321").rstrip("/")
    web = env.get("SITE_URL", "http://localhost:8080").rstrip("/")
    anon = env.get("ANON_KEY", "")
    service = env.get("SERVICE_ROLE_KEY", "")
    if not anon or not service:
        parser.exit(1, "ANON_KEY and SERVICE_ROLE_KEY are required for smoke tests and cleanup.\n")
    public_headers = {"apikey": anon}
    admin_headers = {"apikey": service, "Authorization": f"Bearer {service}"}
    user_ids = []
    storage_bucket = None
    try:
        if args.with_frontend:
            for path in ("/healthz", "/ranking"):
                status, _, _ = request(web + path)
                expect(status, {200}, f"Frontend {path}")
            print("PASS frontend health and SPA route")
        status, _, _ = request(api + "/auth/v1/health", headers=public_headers)
        expect(status, {200}, "Auth health")
        status, _, _ = request(api + "/storage/v1/status", headers=admin_headers)
        expect(status, {200}, "Storage health")
        print("PASS Auth and Storage health")

        bucket = "docker-smoke-" + secrets.token_hex(8)
        status, _, _ = request(api + "/storage/v1/bucket", "POST", admin_headers, {
            "id": bucket, "name": bucket, "public": False,
        })
        expect(status, {200, 201}, "Create private Storage bucket")
        storage_bucket = bucket
        payload = b"Universus Storage integration smoke\n" + secrets.token_bytes(32)
        status, _, _ = request(api + f"/storage/v1/object/{bucket}/smoke.bin", "POST", admin_headers, payload)
        expect(status, {200, 201}, "Upload Storage object")
        status, downloaded, _ = request(api + f"/storage/v1/object/authenticated/{bucket}/smoke.bin", headers=admin_headers)
        expect(status, {200}, "Download private Storage object")
        if downloaded != payload:
            raise RuntimeError("Storage download did not match the uploaded bytes")
        print("PASS private Storage bucket upload and byte-for-byte download")

        sessions = []
        for index in range(2):
            email = f"docker-smoke-{secrets.token_hex(8)}@example.com"
            password = secrets.token_urlsafe(24)
            status, raw, _ = request(api + "/auth/v1/signup", "POST", public_headers, {
                "email": email, "password": password,
                "data": {"nome": f"Docker smoke {index}", "tipo": "aluno"},
            })
            expect(status, {200}, "Signup")
            signup = json.loads(raw)
            user = signup.get("user") or signup
            if not user.get("id"):
                raise RuntimeError("Signup did not return a user id")
            user_ids.append(user["id"])
            status, raw, _ = request(api + "/auth/v1/token?grant_type=password", "POST", public_headers, {
                "email": email, "password": password,
            })
            expect(status, {200}, "Password login (requires email autoconfirm)")
            session = json.loads(raw)
            token = session.get("access_token")
            if not token:
                raise RuntimeError("Login did not return an access token")
            sessions.append({"apikey": anon, "Authorization": f"Bearer {token}"})
        print("PASS signup and password login for two disposable users")

        status, raw, _ = request(api + f"/rest/v1/profiles?id=eq.{user_ids[0]}&select=id,name,role", headers=sessions[0])
        expect(status, {200}, "Profile trigger")
        profiles = json.loads(raw)
        if len(profiles) != 1 or profiles[0]["name"] != "Docker smoke 0" or profiles[0]["role"] != "aluno":
            raise RuntimeError("Profile trigger did not preserve nome/tipo signup metadata")
        status, raw, _ = request(api + "/rest/v1/rpc/minhas_turmas", "POST", sessions[0], {})
        expect(status, {200}, "minhas_turmas RPC")
        if json.loads(raw) != []:
            raise RuntimeError("A new student unexpectedly belongs to a class")
        print("PASS profile trigger and application RPC")

        status, _, _ = request(api + "/rest/v1/personagens_jogador", "POST", sessions[0], {"user_id": user_ids[0]})
        expect(status, {201}, "Create own avatar")
        status, raw, _ = request(api + f"/rest/v1/personagens_jogador?user_id=eq.{user_ids[0]}&select=user_id", headers=sessions[0])
        expect(status, {200}, "Read own avatar")
        if json.loads(raw) != [{"user_id": user_ids[0]}]:
            raise RuntimeError("Own avatar is not readable")
        for headers in (sessions[1], public_headers):
            status, raw, _ = request(api + f"/rest/v1/personagens_jogador?user_id=eq.{user_ids[0]}&select=user_id", headers=headers)
            expect(status, {200, 401, 403}, "RLS read isolation")
            if status == 200 and json.loads(raw) != []:
                raise RuntimeError("RLS leaked another user's avatar")
        status, _, _ = request(api + "/rest/v1/personagens_jogador", "POST", sessions[0], {"user_id": user_ids[1]})
        expect(status, {401, 403}, "RLS write isolation")
        print("PASS RLS read/write isolation between users and anonymous access")

        for function in ("gerar-questoes", "classificar-questoes"):
            url = api + "/functions/v1/" + function
            status, _, _ = request(url, "POST", public_headers, {})
            expect(status, {401}, f"{function} missing JWT")
            status, _, _ = request(url, "POST", {"apikey": anon, "Authorization": "Bearer invalid"}, {})
            expect(status, {401}, f"{function} invalid JWT")
            status, _, headers = request(url, "OPTIONS", {"Origin": web, "Access-Control-Request-Method": "POST"})
            expect(status, {200, 204}, f"{function} preflight")
            if not headers.get("Access-Control-Allow-Origin"):
                raise RuntimeError(f"{function} preflight lacks CORS headers")
            status, raw, _ = request(url, "POST", sessions[0], {})
            expect(status, {400, 500}, f"{function} invalid input")
            if status == 500 and "ANTHROPIC_API_KEY" not in json.loads(raw).get("erro", ""):
                raise RuntimeError(f"{function} returned an unexpected configuration error")
        print("PASS Edge Functions JWT, CORS and safe invalid input (no paid API calls)")
    finally:
        cleanup_failed = False
        if storage_bucket:
            try:
                status, _, _ = request(api + f"/storage/v1/object/{storage_bucket}", "DELETE", admin_headers, {
                    "prefixes": ["smoke.bin"],
                })
                expect(status, {200, 204}, "Remove temporary Storage object")
                status, _, _ = request(api + f"/storage/v1/bucket/{storage_bucket}", "DELETE", admin_headers)
                expect(status, {200, 204}, "Remove temporary Storage bucket")
                print("PASS temporary Storage object and bucket removed")
            except (RuntimeError, URLError, TimeoutError):
                cleanup_failed = True
        for user_id in user_ids:
            try:
                status, _, _ = request(api + "/auth/v1/admin/users/" + user_id, "DELETE", admin_headers)
                if status not in (200, 204):
                    cleanup_failed = True
            except (URLError, TimeoutError):
                cleanup_failed = True
        if cleanup_failed:
            raise RuntimeError("Could not remove every temporary smoke resource; inspect local Storage buckets and Auth users")
        if user_ids:
            print("PASS temporary users removed (including dependent rows)")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, URLError, TimeoutError, json.JSONDecodeError) as error:
        print(f"FAIL {error}", file=sys.stderr)
        sys.exit(1)
