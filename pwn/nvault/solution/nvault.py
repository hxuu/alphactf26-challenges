#!/usr/bin/env python3
"""NVault menu client.

The service runs one process of the challenge binary per connection under
socat, so this is a very thin driver: send a menu number, answer its prompts,
read until the next "> " prompt.

The public endpoint terminates TLS, so pass --ssl (or export NV_SSL=1) when you
connect to the instance from the panel.  A local replica speaks plain TCP.

    python3 nvault.py                      # small interactive shell
    python3 nvault.py status
    python3 nvault.py write -8 8 2000500101000000
    python3 nvault.py sync
    python3 nvault.py read 2
    python3 nvault.py policy
    python3 nvault.py unseal
    python3 nvault.py raw 2 -8 8 2000500101000000   # write + sync in one session

    python3 nvault.py --host HOST --port PORT --ssl status
"""

from __future__ import annotations

import argparse
import os
import socket
import ssl as ssllib
import sys

DEFAULT_HOST = os.environ.get("NV_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("NV_PORT", "1337"))
DEFAULT_SSL = os.environ.get("NV_SSL", "").lower() not in ("", "0", "no", "false")

PROMPT = b"> "
MAGIC = bytes.fromhex("0102030405060708")


class MenuError(RuntimeError):
    """The service said [!] instead of [+], or closed the connection."""


class Session:
    def __init__(self, host: str = DEFAULT_HOST, port: int = DEFAULT_PORT,
                 timeout: float = 15.0, use_ssl: bool = DEFAULT_SSL):
        self.sock = socket.create_connection((host, port), timeout=timeout)
        if use_ssl:
            # The CTF endpoint uses a hostname-routed TLS front end; SNI selects
            # the instance.  The certificate is not a public CA certificate, so
            # verification is off, exactly like `ncat --ssl`.
            ctx = ssllib._create_unverified_context()
            self.sock = ctx.wrap_socket(self.sock, server_hostname=host)
        self.sock.settimeout(timeout)
        self.buf = b""
        self.banner = self._until_prompt()

    # -- plumbing ---------------------------------------------------------
    def _fill(self) -> None:
        chunk = self.sock.recv(4096)
        if not chunk:
            raise MenuError("service closed the connection")
        self.buf += chunk

    def _until_prompt(self) -> str:
        while PROMPT not in self.buf:
            self._fill()
        out, _, self.buf = self.buf.partition(PROMPT)
        return out.decode("utf-8", "replace")

    def _line(self, text: str) -> str:
        self.sock.sendall(text.encode() + b"\n")
        return self._until_prompt()

    def _expect_ok(self, out: str) -> str:
        if "[!]" in out:
            raise MenuError(out.strip())
        return out

    # -- menu actions -----------------------------------------------------
    def status(self) -> str:
        return self._line("1")

    def write(self, offset: int, data: bytes) -> str:
        self.sock.sendall(b"2\n")
        self._until_prompt()                       # " offset > "
        self.sock.sendall(f"{offset}\n".encode())
        self._until_prompt()                       # " length > "
        self.sock.sendall(f"{len(data)}\n".encode())
        self._until_prompt()                       # " hex    > "
        self.sock.sendall(data.hex().encode() + b"\n")
        return self._expect_ok(self._until_prompt())

    def sync(self) -> str:
        return self._expect_ok(self._line("3"))

    def read_nv(self, which: int) -> str:
        self.sock.sendall(b"4\n")
        self._until_prompt()
        self.sock.sendall(f"{which}\n".encode())
        return self._expect_ok(self._until_prompt())

    def read_nv_bytes(self, which: int) -> bytes:
        return parse_hexdump(self.read_nv(which))

    def policy_check(self) -> str:
        return self._line("5")

    def unseal(self) -> str:
        return self._line("6")

    def close(self) -> None:
        try:
            self.sock.sendall(b"8\n")
        except OSError:
            pass
        try:
            self.sock.close()
        finally:
            self.buf = b""

    def __enter__(self) -> "Session":
        return self

    def __exit__(self, *exc) -> None:
        self.close()


def parse_hexdump(text: str) -> bytes:
    """Parse the server's ` 0010  aabbcc...` dump lines back into bytes."""
    out = bytearray()
    for line in text.splitlines():
        parts = line.split()
        if len(parts) != 2:
            continue
        offset, blob = parts
        if len(offset) != 4 or len(blob) % 2 or not blob.isalnum():
            continue
        try:
            int(offset, 16)
            out += bytes.fromhex(blob)
        except ValueError:
            continue
    return bytes(out)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="NVault menu client")
    ap.add_argument("--host", default=DEFAULT_HOST)
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--ssl", action="store_true", default=DEFAULT_SSL,
                    help="connect with TLS (the public instance endpoint)")
    ap.add_argument("action", nargs="?", default="shell",
                    choices=["shell", "status", "write", "sync", "read", "policy", "unseal", "raw"])
    ap.add_argument("args", nargs="*")
    a = ap.parse_args(argv)

    if a.action == "shell":
        with Session(a.host, a.port, use_ssl=a.ssl) as s:
            print(s.banner, end="")
            while True:
                try:
                    line = input("> ")
                except (EOFError, KeyboardInterrupt):
                    break
                if line.strip() in ("8", "q", "quit"):
                    break
                try:
                    print(s._line(line.strip()))
                except MenuError as exc:
                    print(f"error: {exc}")
                print("", end="", flush=True)
        return 0

    if a.action == "raw":
        # raw <offset> <len> <hex> [<offset> <len> <hex> ...] then sync
        with Session(a.host, a.port, use_ssl=a.ssl) as s:
            for i in range(0, len(a.args), 3):
                off, ln, hexdata = int(a.args[i]), int(a.args[i + 1]), bytes.fromhex(a.args[i + 2])
                if len(hexdata) != ln:
                    raise SystemExit("length does not match hex data")
                print(s.write(off, hexdata), end="")
            print(s.sync(), end="")
        return 0

    with Session(a.host, a.port, use_ssl=a.ssl) as s:
        if a.action == "status":
            print(s.status(), end="")
        elif a.action == "write":
            offset, length, hexdata = int(a.args[0]), int(a.args[1]), bytes.fromhex(a.args[2])
            if len(hexdata) != length:
                raise SystemExit("length does not match hex data")
            print(s.write(offset, hexdata), end="")
        elif a.action == "sync":
            print(s.sync(), end="")
        elif a.action == "read":
            print(s.read_nv(int(a.args[0]) if a.args else 2), end="")
        elif a.action == "policy":
            print(s.policy_check(), end="")
        elif a.action == "unseal":
            print(s.unseal(), end="")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except MenuError as exc:
        print(f"error: {exc}", file=sys.stderr)
        sys.exit(1)
