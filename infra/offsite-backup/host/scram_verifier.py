#!/usr/bin/env python3
"""The backup_reader password, born on the backup host, and its SCRAM-SHA-256 verifier.

The plaintext never leaves this host: it goes into the libpq password file the runner reads,
and only the verifier — what Postgres stores, which reveals nothing about a 256-bit random
password — is printed, to be set with

    alter role backup_reader password 'SCRAM-SHA-256$4096:...';

(production logs DDL, so a plaintext ALTER ROLE ... PASSWORD would be written to its log).

    scram_verifier.py generate --pgpass FILE --host H --port P --user U --verifier-out FILE [--rotate]
    scram_verifier.py check --pgpass FILE --verifier-file FILE      exit 0 when the pair matches

On-disk form (RFC 5802 / RFC 7677, as Postgres' src/backend/libpq/auth-scram.c writes it):
    SCRAM-SHA-256$<iterations>:<salt b64>$<StoredKey b64>:<ServerKey b64>
    SaltedPassword = PBKDF2-HMAC-SHA-256(password, salt, iterations, 32)
    ClientKey = HMAC(SaltedPassword, "Client Key"); StoredKey = SHA-256(ClientKey)
    ServerKey = HMAC(SaltedPassword, "Server Key")
SASLprep is the identity on printable ASCII; the generated password is base64url, and anything
else is refused rather than normalised approximately.
"""
import argparse
import base64
import hashlib
import hmac
import os
import re
import secrets
import sys

ITERATIONS = 4096  # Postgres' default scram_iterations
SALT_BYTES = 16  # SCRAM_DEFAULT_SALT_LEN
PASSWORD_BYTES = 32
VERIFIER_RE = re.compile(
    r"^SCRAM-SHA-256\$(\d{1,9}):([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2}):([A-Za-z0-9+/]+={0,2})$"
)


def saslprep(password: str) -> str:
    if not password or not re.fullmatch(r"[\x21-\x7e]+", password):
        raise ValueError("only non-empty printable ASCII passwords are supported")
    return password


def derive(password: str, salt: bytes, iterations: int = ITERATIONS):
    salted = hashlib.pbkdf2_hmac("sha256", saslprep(password).encode("ascii"), salt, iterations, 32)
    client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
    stored_key = hashlib.sha256(client_key).digest()
    server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()
    return stored_key, server_key


def verifier(password: str, salt: bytes = None, iterations: int = ITERATIONS) -> str:
    salt = salt if salt is not None else secrets.token_bytes(SALT_BYTES)
    stored_key, server_key = derive(password, salt, iterations)
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return f"SCRAM-SHA-256${iterations}:{b64(salt)}${b64(stored_key)}:{b64(server_key)}"


def check(password: str, text: str) -> bool:
    match = VERIFIER_RE.match(text.strip())
    if not match:
        raise ValueError("not a SCRAM-SHA-256 verifier")
    iterations = int(match.group(1))
    salt = base64.b64decode(match.group(2))
    stored_key, server_key = derive(password, salt, iterations)
    return hmac.compare_digest(stored_key, base64.b64decode(match.group(3))) and hmac.compare_digest(
        server_key, base64.b64decode(match.group(4))
    )


def pgpass_field(value: str) -> str:
    return value.replace("\\", "\\\\").replace(":", "\\:")


def read_password(pgpass_path: str) -> str:
    with open(pgpass_path, encoding="ascii", newline="") as handle:
        line = handle.readline().rstrip("\r\n")
    # host:port:db:user:password — the password is the last field (ours never holds a colon).
    return line.rsplit(":", 1)[1]


def write_private(path: str, text: str, mode: int) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    # newline="\n": LF on every platform (libpq and the check below read the line as is).
    with os.fdopen(fd, "w", encoding="ascii", newline="\n") as handle:
        handle.write(text)
    os.chmod(path, mode)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    gen = sub.add_parser("generate")
    gen.add_argument("--pgpass", required=True)
    gen.add_argument("--host", required=True)
    gen.add_argument("--port", required=True)
    gen.add_argument("--user", required=True)
    gen.add_argument("--verifier-out", required=True)
    gen.add_argument("--rotate", action="store_true", help="replace an existing password")
    chk = sub.add_parser("check")
    chk.add_argument("--pgpass", required=True)
    chk.add_argument("--verifier-file", required=True)
    args = parser.parse_args(argv)

    if args.command == "generate":
        if os.path.exists(args.pgpass) and not args.rotate:
            print(f"refused: {args.pgpass} exists (use --rotate to replace the password)", file=sys.stderr)
            return 2
        if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", args.host) or not re.fullmatch(r"\d{1,5}", args.port) \
                or not re.fullmatch(r"[a-z_][a-z0-9_.]{0,100}", args.user):
            print("refused: host, port or user is not plain", file=sys.stderr)
            return 2
        password = base64.urlsafe_b64encode(secrets.token_bytes(PASSWORD_BYTES)).decode("ascii").rstrip("=")
        text = verifier(password)
        line = ":".join([pgpass_field(args.host), args.port, "*", pgpass_field(args.user), password]) + "\n"
        write_private(args.pgpass, line, 0o600)
        write_private(args.verifier_out, text + "\n", 0o644)
        print(text)
        return 0

    with open(args.verifier_file, encoding="ascii") as handle:
        text = handle.read().strip()
    try:
        ok = check(read_password(args.pgpass), text)
    except (ValueError, IndexError) as error:
        print(f"cannot check: {error}", file=sys.stderr)
        return 2
    print("match: the password file derives this verifier" if ok else "MISMATCH")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
