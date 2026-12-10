#!/usr/bin/env python3
"""Parts 1, 2 and 3 from a capture of a CS 1.6 (GoldSrc) game session.

usage: solve_pcap.py capture.pcap[ng] [server_port=27015] [out_dir=extracted]

0. Part 2: the server sends a connectionless packet (FF FF FF FF 00 + part 2, not munged)
   to every player every 3 s: it is plain text in Wireshark.
1. Every in-game (netchan) packet is obfuscated with COM_Munge2, keyed by the packet's
   sequence number: undo it.
2. Part 1: packets with the "fragments" bit carry pieces of the reliable stream.
   Stream 1 is the file stream: reassemble it -> filename, "bz2", size, data -> wav, whose spectrogram shows part 1.
3. Part 3: the "private admin chat" between the bots admin_1 and admin_2 is sent to
   every player as a custom user message (sender byte, name string, text string) that
   the client never displays: read it in the unmunged packets.
"""
import bz2
import re
import struct
import sys
from pathlib import Path

from scapy.all import UDP, PcapReader

MUNGE_TABLE = bytes([0x05, 0x61, 0x7A, 0xED, 0x1B, 0xCA, 0x0D, 0x9B,
                     0x4A, 0xF1, 0x64, 0xC7, 0xB5, 0x8E, 0xDF, 0xA0])


def unmunge2(data: bytes, seq: int) -> bytes:
    """Inverse of COM_Munge2 (engine/common.cpp). Trailing bytes (len % 4) are left as is."""
    out = bytearray(data)
    for i in range(len(data) // 4):
        c = struct.unpack_from("<I", out, i * 4)[0] ^ seq
        b = bytearray(struct.pack("<I", c))
        for j in range(4):
            b[j] ^= 0xA5 | (j << j) | j | MUNGE_TABLE[(i + j) & 0x0F]
        c = struct.unpack(">I", bytes(b))[0]          # LongSwap
        c ^= ~seq & 0xFFFFFFFF
        struct.pack_into("<I", out, i * 4, c)
    return bytes(out)


def server_packets(path, port):
    """Yield the UDP payloads sent by the server, in capture order.
    Large packets are sent split (FE FF FF FF, long seq, byte part<<4|total, data): rejoin them."""
    splits = {}
    with PcapReader(path) as reader:
        for pkt in reader:
            if UDP not in pkt or pkt[UDP].sport != port:
                continue
            raw = bytes(pkt[UDP].payload)
            if raw[:4] == b"\xfe\xff\xff\xff":
                seq = struct.unpack_from("<i", raw, 4)[0]
                got = splits.setdefault(seq, {})
                got[raw[8] >> 4] = raw[9:]
                if len(got) < (raw[8] & 0x0F):
                    continue
                raw = b"".join(got[i] for i in range(raw[8] & 0x0F))
                del splits[seq]
            yield raw


def main():
    pcap = sys.argv[1]
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 27015
    out_dir = Path(sys.argv[3] if len(sys.argv) > 3 else "extracted")
    out_dir.mkdir(exist_ok=True)

    file_frags = {}          # (bufferid) -> bytes, for the transfer in progress
    files = []               # list of dicts of fragments, one per transferred file
    chat = []                # (name, text) in order, without retransmitted duplicates
    oob = set()              # plain-text connectionless packets sent to players
    packets = 0

    for raw in server_packets(pcap, port):
        if raw[:4] == b"\xff\xff\xff\xff":                  # connectionless packets are not munged
            if b"part of the flag" in raw:
                oob.add(raw[4:].strip(b"\x00\n").decode(errors="replace"))
            continue
        if len(raw) < 8:
            continue
        packets += 1
        w1, _w2 = struct.unpack_from("<II", raw)
        body = unmunge2(raw[8:], w1 & 0xFF)

        # --- fragment headers (only present when the fragment bit is set) ---
        pos = 0
        frags = []
        if w1 & (1 << 30):
            for stream in range(2):
                present = body[pos]; pos += 1
                if present:
                    fragid, start, length = struct.unpack_from("<IHH", body, pos); pos += 8
                    frags.append((stream, fragid >> 16, fragid & 0xFFFF, start, length))
        payload = body[pos:]

        for stream, buf_id, count, start, length in frags:
            if stream != 1:                       # stream 0 = normal signon data
                continue
            chunk = payload[start:start + length]
            if buf_id == 1 and 1 in file_frags and file_frags[1] != chunk:
                files.append(file_frags)          # first fragment of a new file
                file_frags = {}
            file_frags[buf_id] = chunk
            file_frags["count"] = count

        # --- part 3: hidden admin chat (custom user message) ---
        for m in re.finditer(rb"(admin_\d)\x00([\x20-\x7e]+)\x00", payload):
            line = (m.group(1).decode(), m.group(2).decode())
            if not chat or chat[-1] != line:      # reliable data can be resent
                chat.append(line)

    if file_frags:
        files.append(file_frags)

    print(f"[*] {packets} server netchan packets unmunged")

    # --- part 2 ---
    for text in sorted(oob):
        print(f"[+] part 2 (plain-text out-of-band packet): {text}")
    if not oob:
        print("[!] part 2: no out-of-band leak packet found")

    # --- part 1: rebuild the downloaded file(s); welcome.wav holds the spectrogram ---
    for frags in files:
        count = frags.pop("count")
        missing = [i for i in range(1, count + 1) if i not in frags]
        if missing:
            print(f"[!] transfer incomplete, missing fragments {missing}")
            continue
        stream = b"".join(frags[i] for i in range(1, count + 1))
        name, _, rest = stream.partition(b"\x00")
        comp, _, rest = rest.partition(b"\x00")
        size = struct.unpack_from("<I", rest)[0]
        data = rest[4:]
        if comp.lower() == b"bz2":
            data = bz2.decompress(data)
        assert len(data) == size, (len(data), size)
        dst = out_dir / Path(name.decode()).name
        dst.write_bytes(data)
        print(f"[+] downloaded file '{name.decode()}' ({comp.decode()}, {count} fragments) -> {dst}")
        print(f"    render it: python3 {Path(__file__).parent / 'spectrogram.py'} {dst} spec.png")

    # --- part 3 ---
    if chat:
        print(f"[+] hidden admin chat ({len(chat)} lines):")
        for name, text in chat:
            print(f"    {name}: {text}")
        for name, text in chat:
            if "part of the flag" in text:
                print(f"[+] part 3: {text.split(':', 1)[1].strip()}")
                break
    else:
        print("[!] part 3: no hidden admin chat found")


if __name__ == "__main__":
    main()
