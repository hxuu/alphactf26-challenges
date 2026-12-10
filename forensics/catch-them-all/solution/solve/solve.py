#!/usr/bin/env python3
"""Solve the PLC capture: collect every Modbus Write Multiple Registers (FC 16) request,
place each register at its address, then read the blocks back in address order as ASCII."""
import struct
import sys

from scapy.all import IP, TCP, PcapReader

path = sys.argv[1] if len(sys.argv) > 1 else "dist/plc_capture.pcap"
writes = {}                                   # client ip -> {address: value}
for pkt in PcapReader(path):
    if TCP not in pkt or pkt[TCP].dport != 502:
        continue
    data = bytes(pkt[TCP].payload)
    while len(data) >= 8:                     # MBAP header: tid, proto, length, unit
        length = struct.unpack_from(">H", data, 4)[0]
        pdu = data[7:6 + length]
        data = data[6 + length:]
        if not pdu or pdu[0] != 16:
            continue
        addr, qty = struct.unpack_from(">HH", pdu, 1)
        vals = struct.unpack_from(f">{qty}H", pdu, 6)
        regs = writes.setdefault(pkt[IP].src, {})
        for i, v in enumerate(vals):
            regs[addr + i] = v

for ip, regs in writes.items():
    print(f"[*] FC 16 writes from {ip}: {len(regs)} registers")
    addrs = sorted(regs)
    raw = b"".join(struct.pack(">H", regs[a]) for a in addrs)
    print(f"    addresses 0x{addrs[0]:04x}-0x{addrs[-1]:04x}: {raw.rstrip(b'\0')!r}")
