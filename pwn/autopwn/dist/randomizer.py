#!/usr/bin/env python3

import secrets
import random
import subprocess
import base64
import sys
import os
from pathlib import Path

TEMPLATE = Path(__file__).parent / "chall.s"
ROUNDS = 0x100
FLAG = os.environ.get("FLAG", "flag{test_flag}")


def clean_env():
    # Environment for child processes: never pass FLAG down.
    # Children run as nobody, so they also cannot read the
    # randomizer's /proc/<pid>/environ (owned by another user).
    return {k: v for k, v in os.environ.items() if k != "FLAG"}


def send(data):
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def generate(output):
    buf_size = random.randrange(64, 513, 16)
    padding = random.randint(1, 4096)
    canary = secrets.randbits(64)

    asm = TEMPLATE.read_text()

    asm = asm.replace("@BUF_SIZE@", str(buf_size))
    asm = asm.replace("@PADDING@", str(padding))
    asm = asm.replace("@CANARY@", hex(canary))

    generated = Path(f"{output}.s")
    generated.write_text(asm)

    subprocess.run([
        "gcc",
        "-x", "assembler",
        str(generated),
        "-o", output,
        "-no-pie",
        "-fno-stack-protector",
        "-Wl,-z,noexecstack",
        "-Wl,--build-id=none"
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, user=65534, env=clean_env())

    return {
        "buffer_size": buf_size,
        "return_offset": buf_size + 16,
        "canary": canary,
        "padding": padding
    }


def read_input():
    line = sys.stdin.buffer.readline()

    if not line:
        raise EOFError

    return base64.b64decode(line.strip(), validate=True)


def main():
    for i in range(1, ROUNDS + 1):
        output = f"/tmp/chall_{os.getpid()}"

        try:
            generate(output)

            binary = Path(output).read_bytes()

            # Send executable, framed by ELFSTART/ELFEND markers
            send(b"ELFSTART\n" + base64.b64encode(binary) + b"\nELFEND\n")

            # Receive payload
            payload = read_input()

            # Execute challenge as nobody (less privileged
            # than the randomizer) with no FLAG in its env.
            result = subprocess.run(
                [output],
                input=payload,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                timeout=5,
                user=65534,
                env=clean_env()
            )

            if b"correct" not in result.stdout.lower():
                send(f"[-] Round {i}/{ROUNDS}: WRONG!\n".encode())
                return

            send(f"[+] Round {i}/{ROUNDS}: CORRECT!\n".encode())

        except (EOFError, ValueError, subprocess.TimeoutExpired):
            return

        finally:
            Path(output).unlink(missing_ok=True)
            Path(f"{output}.s").unlink(missing_ok=True)

    send(f"[+] Congratulations! {FLAG}\n".encode())


if __name__ == "__main__":
    main()
