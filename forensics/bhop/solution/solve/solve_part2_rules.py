#!/usr/bin/env python3
"""Part 2 (backup route): ask the server for its public cvars (A2S_RULES), no game needed.

usage: solve_part2_rules.py <host> [port]
"""
import socket
import struct
import sys

host = sys.argv[1]
port = int(sys.argv[2]) if len(sys.argv) > 2 else 27015
sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.settimeout(3)
HDR = b"\xff\xff\xff\xff"


def recv_full():
    """Receive one answer, reassembling GoldSrc split packets (0xFFFFFFFE) if needed."""
    data, _ = sock.recvfrom(65535)
    if data[:4] == HDR:
        return data[4:]
    if data[:4] != b"\xfe\xff\xff\xff":
        raise ValueError("unexpected packet")
    parts, total = {}, None
    while True:
        req_id, num = struct.unpack_from("<iB", data, 4)
        total, index = num & 0x0F, num >> 4
        parts[index] = data[9:]
        if len(parts) == total:
            break
        data, _ = sock.recvfrom(65535)
    return b"".join(parts[i] for i in range(total))[4:]


def rules():
    sock.sendto(HDR + b"V" + HDR, (host, port))           # ask for a challenge
    ans = recv_full()
    if ans[:1] == b"A":                                     # challenge received: ask again with it
        sock.sendto(HDR + b"V" + ans[1:5], (host, port))
        ans = recv_full()
    assert ans[:1] == b"E", ans[:16]
    count = struct.unpack_from("<H", ans, 1)[0]
    fields = ans[3:].split(b"\x00")
    return {fields[2 * i].decode(errors="replace"): fields[2 * i + 1].decode(errors="replace")
            for i in range(count)}


for k, v in sorted(rules().items()):
    mark = "   <==" if k.startswith("wiretap") else ""
    print(f"{k:32} {v}{mark}")
