#!/usr/bin/env python3
"""Reference solver for blue room (blockchain/blue-room). Pure Python + Foundry cast."""
import json
import os
import re
import socket
import subprocess
from fractions import Fraction

HOST = os.environ.get("CHALL_HOST", "app.alpha.openscaler.net")
MENU_PORT = int(os.environ.get("CHALL_MENU_PORT", "9384"))
CAST = os.environ.get("CAST_BIN", "cast")

Q = 21888242871839275222246405745257275088548364400416034343698204186575808495617
UINT64_MAX = (1 << 64) - 1


def dot(u, v):
    return sum(a * b for a, b in zip(u, v))


def gram_schmidt(B):
    n = len(B)
    ortho = []
    mu = [[Fraction(0)] * n for _ in range(n)]
    norm_sq = [Fraction(0)] * n
    for i in range(n):
        v = [Fraction(x) for x in B[i]]
        for j in range(i):
            mu[i][j] = dot(v, ortho[j]) / norm_sq[j]
            v = [v[k] - mu[i][j] * ortho[j][k] for k in range(len(v))]
        ortho.append(v)
        norm_sq[i] = dot(v, v)
    return ortho, mu, norm_sq


def lll_reduce(basis, delta=Fraction(3, 4)):
    B = [list(row) for row in basis]
    n = len(B)
    ortho, mu, norm_sq = gram_schmidt(B)
    k = 1
    while k < n:
        for j in range(k - 1, -1, -1):
            if abs(mu[k][j]) > Fraction(1, 2):
                q = round(mu[k][j])
                B[k] = [B[k][m] - q * B[j][m] for m in range(len(B[k]))]
                ortho, mu, norm_sq = gram_schmidt(B)
        if norm_sq[k] >= (delta - mu[k][k - 1] ** 2) * norm_sq[k - 1]:
            k += 1
        else:
            B[k], B[k - 1] = B[k - 1], B[k]
            ortho, mu, norm_sq = gram_schmidt(B)
            k = max(k - 1, 1)
    return B


def babai_nearest_plane(B, target):
    ortho, _, norm_sq = gram_schmidt(B)
    n = len(B)
    b = [Fraction(x) for x in target]
    for i in range(n - 1, -1, -1):
        c = round(dot(b, ortho[i]) / norm_sq[i])
        b = [b[k] - c * B[i][k] for k in range(len(b))]
    return [int(target[k] - b[k]) for k in range(len(target))]


def forge_opening(w, v, target_per_slot=12_500_000_000_000_000_000):
    n = len(w)
    inv_w0 = pow(w[0], -1, Q)
    basis = [[0] * n for _ in range(n)]
    basis[0][0] = Q
    for i in range(1, n):
        basis[i][0] = (-w[i] * inv_w0) % Q
        basis[i][i] = 1

    reduced = lll_reduce(basis)
    delta_target = [target_per_slot - vi for vi in v]
    d = babai_nearest_plane(reduced, delta_target)
    v_forged = [vi + di for vi, di in zip(v, d)]

    assert sum(wi * vi for wi, vi in zip(w, v_forged)) % Q == sum(wi * vi for wi, vi in zip(w, v)) % Q
    assert all(0 <= x <= UINT64_MAX for x in v_forged)
    return v_forged


def menu_cmd(*lines: str) -> str:
    s = socket.create_connection((HOST, MENU_PORT), timeout=30)
    s.settimeout(15)
    chunks = [s.recv(4096).decode(errors="replace")]
    for line in lines:
        s.sendall((line + "\n").encode())
        data = s.recv(4096).decode(errors="replace")
        chunks.append(data)
        if "spawning your private chain" in data:
            while True:
                more = s.recv(4096).decode(errors="replace")
                if not more:
                    break
                chunks.append(more)
                if "save your uuid" in more:
                    break
    while True:
        try:
            more = s.recv(4096).decode(errors="replace")
            if not more:
                break
            chunks.append(more)
        except Exception:
            break
    s.close()
    return "".join(chunks)


def run(cmd: list[str]) -> str:
    return subprocess.check_output(cmd, text=True).strip()


def main() -> None:
    out = menu_cmd("2", "1")
    uid = re.search(r"uuid:\s+(\S+)", out).group(1)
    rpc = re.search(r"rpc endpoint:\s+(\S+)", out).group(1)
    setup = re.search(r"setup contract:\s+(\S+)", out).group(1)
    pk = re.search(r"player key:\s+(\S+)", out).group(1)
    print(f"[+] Spawned instance {uid} at {rpc}")

    try:
        blk = json.loads(run([CAST, "block", "1", "--json", "--rpc-url", rpc]))
        tx_hash = blk["transactions"][0]
        tx_input = run([CAST, "tx", tx_hash, "input", "--rpc-url", rpc])
        tail = bytes.fromhex(tx_input[2:])[-512:]
        w = [int.from_bytes(tail[i * 32:(i + 1) * 32], "big") for i in range(8)]

        vault = run([CAST, "call", setup, "vault()(address)", "--rpc-url", rpc])
        challenge = run([CAST, "call", setup, "challenge()(address)", "--rpc-url", rpc])
        v_str = run([CAST, "call", challenge, "getVector()(uint64[8])", "--rpc-url", rpc])
        v = [int(x.strip().split()[0]) for x in v_str.strip("[]").split(",")]

        v_forged = forge_opening(w, v)
        vec_arg = "[" + ",".join(str(x) for x in v_forged) + "]"
        run([
            CAST, "send", vault,
            "withdraw(uint64[8],address)", vec_arg, challenge,
            "--private-key", pk,
            "--rpc-url", rpc,
        ])

        solved = run([CAST, "call", setup, "isSolved()(bool)", "--rpc-url", rpc])
        print(f"[+] isSolved(): {solved}")
        assert solved == "true"

        flag_out = menu_cmd("2", "3", uid)
        for line in flag_out.splitlines():
            if "flag:" in line.lower():
                print(f"[+] {line.strip()}")
    finally:
        kill_out = menu_cmd("2", "2", uid)
        if "instance killed" in kill_out:
            print("[+] Instance cleaned up.")


if __name__ == "__main__":
    main()
