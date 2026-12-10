#!/usr/bin/env python3
"""
Generate the PLC challenge capture (author-side, NOT for players).

Scenario: a small water treatment plant. The HMI polls the PLC over Modbus/TCP every second,
an engineering workstation occasionally pushes a recipe, and an attacker connects, fingerprints
the PLC, sabotages the chlorine dosing and smuggles the flag into an unused holding-register
block (0x1000...) with Write Multiple Registers (FC 16). Each register holds 2 flag characters
(big endian). The writes are sent in shuffled order: the register address gives the real order.

Usage: python3 gen_pcap.py [--flag 'Alphactf{...}'] [--out dist/plc_capture.pcap] [--seed N]
"""
import argparse
import math
import random
import struct

from scapy.all import Ether, IP, TCP, Raw, wrpcap

DEFAULT_FLAG = "Alphactf{P0k3mOn_g0tT4_C4tch_Th3m_4ll!!_Wh4t_th3_H3ll_1S_Plc}"

PLC = ("10.10.20.10", "00:80:f4:3a:11:02")
HMI = ("10.10.20.21", "00:1b:21:8c:4e:90")
ENG = ("10.10.20.35", "3c:52:82:1f:7a:c4")
ATK = ("10.10.20.77", "08:00:27:5e:a1:3b")

FLAG_BASE = 0x1000          # unused holding-register block on the PLC


# ----------------------------------------------------------------------------- TCP plumbing
class Session:
    """One TCP connection with correct seq/ack numbers, handshake and teardown."""

    def __init__(self, cap, t, client, sport, server=PLC, dport=502):
        self.cap, self.c, self.s = cap, client, server
        self.sport, self.dport = sport, dport
        self.cseq = random.randrange(1 << 32)
        self.sseq = random.randrange(1 << 32)
        self.tid = random.randrange(1, 2000)
        self.cwin, self.swin = 64240, 8192
        self._pkt(t, True, "S", b"", seq=self.cseq, ack=0)
        self.cseq += 1
        self._pkt(t + 0.0004, False, "SA", b"", seq=self.sseq, ack=self.cseq)
        self.sseq += 1
        self._pkt(t + 0.0006, True, "A", b"")

    def _pkt(self, t, from_client, flags, data, seq=None, ack=None):
        src, dst = (self.c, self.s) if from_client else (self.s, self.c)
        sp, dp = (self.sport, self.dport) if from_client else (self.dport, self.sport)
        if seq is None:
            seq = self.cseq if from_client else self.sseq
        if ack is None:
            ack = self.sseq if from_client else self.cseq
        tcp = TCP(sport=sp, dport=dp, flags=flags, seq=seq & 0xFFFFFFFF,
                  ack=ack & 0xFFFFFFFF if "A" in flags else 0,
                  window=self.cwin if from_client else self.swin)
        if "S" in flags:
            tcp.options = [("MSS", 1460)]
        p = Ether(src=src[1], dst=dst[1]) / IP(src=src[0], dst=dst[0], ttl=128 if from_client else 64) / tcp
        if data:
            p = p / Raw(data)
        p.time = t
        self.cap.append(p)

    def transact(self, t, pdu, resp_pdu, unit=1, rtt=0.0021):
        """Request from client, response from PLC, client ACK. Returns the end time."""
        self.tid = (self.tid + 1) & 0xFFFF
        req = struct.pack(">HHHB", self.tid, 0, len(pdu) + 1, unit) + pdu
        rsp = struct.pack(">HHHB", self.tid, 0, len(resp_pdu) + 1, unit) + resp_pdu
        self._pkt(t, True, "PA", req)
        self.cseq += len(req)
        t2 = t + rtt * random.uniform(0.7, 1.6)
        self._pkt(t2, False, "PA", rsp)
        self.sseq += len(rsp)
        self._pkt(t2 + 0.0002, True, "A", b"")
        return t2

    def close(self, t):
        self._pkt(t, True, "FA", b"")
        self.cseq += 1
        self._pkt(t + 0.0005, False, "FA", b"")
        self.sseq += 1
        self._pkt(t + 0.0007, True, "A", b"")


# ----------------------------------------------------------------------------- Modbus PDUs
def regs(vals):
    return b"".join(struct.pack(">H", v & 0xFFFF) for v in vals)


def bits(vals):
    out = bytearray((len(vals) + 7) // 8)
    for i, v in enumerate(vals):
        if v:
            out[i // 8] |= 1 << (i % 8)
    return bytes(out)


def read_req(fc, addr, qty):
    return struct.pack(">BHH", fc, addr, qty)


def read_regs_rsp(fc, vals):
    data = regs(vals)
    return struct.pack(">BB", fc, len(data)) + data


def read_bits_rsp(fc, vals):
    data = bits(vals)
    return struct.pack(">BB", fc, len(data)) + data


def write_multi_req(addr, vals):
    data = regs(vals)
    return struct.pack(">BHHB", 16, addr, len(vals), len(data)) + data


def write_multi_rsp(addr, n):
    return struct.pack(">BHH", 16, addr, n)


def write_single(fc, addr, val):          # FC 5 / FC 6: response echoes the request
    p = struct.pack(">BHH", fc, addr, val)
    return p, p


def device_id():
    objs = [(0, b"AquaLogic Controls"), (1, b"AL-PLC 3400"), (2, b"v2.4.1")]
    body = struct.pack(">BBBBBBB", 0x2B, 0x0E, 1, 1, 0, 0, len(objs))
    for oid, s in objs:
        body += struct.pack(">BB", oid, len(s)) + s
    return struct.pack(">BBB", 0x2B, 0x0E, 1) + b"\x00", body


# ----------------------------------------------------------------------------- the plant
class Plant:
    """Holding regs 0-7 = setpoints, input regs 0-7 = sensors, coils 0-7 = pumps/valves."""

    def __init__(self):
        # 0 tank level SP (cm), 1 chlorine SP (ppm*100), 2 pH SP (*100), 3 pump speed %,
        # 4 high alarm (cm), 5 low alarm (cm), 6 backwash interval (min), 7 mode (1 = auto)
        self.hold = [350, 120, 720, 65, 480, 80, 240, 1]
        self.coils = [1, 1, 0, 0, 1, 0, 1, 0]
        self.extra = {}                    # registers written outside 0-7
        self.level = 342.0
        self.cl = 118.0

    def sensors(self, t):
        self.level += (self.hold[0] - self.level) * 0.02 + random.uniform(-0.8, 0.8)
        self.cl += (self.hold[1] - self.cl) * 0.015 + random.uniform(-0.6, 0.6)
        return [
            int(self.level),                                         # 0 tank level cm
            int(212 + 9 * math.sin(t / 37) + random.uniform(-3, 3)),  # 1 inlet flow m3/h *10
            int(205 + 8 * math.sin(t / 41) + random.uniform(-3, 3)),  # 2 outlet flow
            int(4120 + random.uniform(-25, 25)),                     # 3 pressure mbar
            int(self.cl),                                            # 4 chlorine ppm*100
            int(self.hold[2] + random.uniform(-6, 6)),               # 5 pH *100
            int(148 + 4 * math.sin(t / 300) + random.uniform(-1, 1)),  # 6 water temp *10
            int(87 + random.uniform(-2, 2)),                         # 7 turbidity NTU*100
        ]

    def read_hold(self, addr, qty):
        return [self.hold[a] if a < len(self.hold) else self.extra.get(a, 0)
                for a in range(addr, addr + qty)]


# ----------------------------------------------------------------------------- scenario
def build(flag, seed):
    random.seed(seed)
    cap, plant = [], Plant()
    t0 = 1765360800.0                      # capture start
    duration = 900.0

    raw = flag.encode()
    if len(raw) % 2:
        raw += b"\x00"
    flag_regs = [struct.unpack(">H", raw[i:i + 2])[0] for i in range(0, len(raw), 2)]

    # attacker's flag writes: split into chunks of 1-3 registers, then shuffle
    chunks, i = [], 0
    while i < len(flag_regs):
        n = random.choice((1, 2, 2, 3))
        chunks.append((FLAG_BASE + i, flag_regs[i:i + n]))
        i += n
    random.shuffle(chunks)
    while chunks[0][0] == FLAG_BASE:       # never start with the "Alphactf{" chunk
        random.shuffle(chunks)

    # Every action is scheduled on one timeline and run in time order, so the HMI's polls
    # show the effect of the recipe push and of the attack.
    sched = []                             # (time, order, fn)

    def at(t_, fn):
        sched.append((t_, len(sched), fn))

    # ---- HMI: one long-lived connection, polls every second
    sess = {}
    at(t0 + 0.05, lambda t_: sess.__setitem__("hmi", Session(cap, t_, HMI, 49731)))

    def poll(t_):
        h = sess["hmi"]
        h.transact(t_, read_req(3, 0, 8), read_regs_rsp(3, plant.read_hold(0, 8)))
        h.transact(t_ + 0.012, read_req(4, 0, 8), read_regs_rsp(4, plant.sensors(t_ - t0)))
        h.transact(t_ + 0.024, read_req(1, 0, 8), read_bits_rsp(1, plant.coils))

    t = t0 + 0.2
    while t < t0 + duration:
        at(t, poll)
        t += 1.0 + random.uniform(-0.01, 0.01)

    def op_coil(addr, v):
        def f(t_):
            plant.coils[addr] = v
            sess["hmi"].transact(t_, *write_single(5, addr, 0xFF00 if v else 0))
        return f

    def op_reg(addr, v):
        def f(t_):
            plant.hold[addr] = v
            sess["hmi"].transact(t_, *write_single(6, addr, v))
        return f

    # operator actions (normal noise)
    at(t0 + 95.53, op_coil(2, 1)); at(t0 + 96.31, op_coil(3, 0))
    at(t0 + 210.67, op_reg(3, 70)); at(t0 + 455.45, op_coil(2, 0))
    at(t0 + 701.62, op_reg(0, 360))
    at(t0 + duration + 0.5, lambda t_: sess["hmi"].close(t_))

    # ---- scripted sessions: list of (delay before step, step) run back to back
    def script(t_start, client, sport, steps, rtt):
        def run(t_):
            s_ = Session(cap, t_, client, sport)
            tt = t_
            for delay, step in steps:
                tt = step(s_, tt + delay, rtt)
            s_.close(tt + 1.5)
        at(t_start, run)

    def tx(pdu_fn):
        return lambda s_, t_, rtt: s_.transact(t_, *pdu_fn(), rtt=rtt)

    def rd(fc, addr, qty):
        if fc == 1:
            return tx(lambda: (read_req(1, addr, qty), read_bits_rsp(1, plant.coils[addr:addr + qty])))
        return tx(lambda: (read_req(3, addr, qty), read_regs_rsp(3, plant.read_hold(addr, qty))))

    def wr_multi(addr, vals):
        def f():
            for k, v in enumerate(vals):
                if addr + k < len(plant.hold):
                    plant.hold[addr + k] = v
                else:
                    plant.extra[addr + k] = v
            return write_multi_req(addr, vals), write_multi_rsp(addr, len(vals))
        return tx(f)

    def wr_reg(addr, v):
        def f():
            plant.hold[addr] = v
            return write_single(6, addr, v)
        return tx(f)

    def wr_coil(addr, v):
        def f():
            plant.coils[addr] = v
            return write_single(5, addr, 0xFF00 if v else 0)
        return tx(f)

    # engineering workstation pushes a recipe with FC 16 (legit FC 16 noise)
    script(t0 + 140.37, ENG, 52114, [
        (0.2, tx(device_id)), (0.8, rd(3, 0, 8)),
        (2.4, wr_multi(0, [345, 115, 715, 68])), (1.1, wr_multi(4, [470, 90])),
        (0.9, rd(3, 0, 8)),
    ], rtt=0.0021)

    # attacker: fingerprint, map registers, sabotage, then stash the flag out of order
    steps = [(0.3, tx(device_id))]
    steps += [(random.uniform(0.3, 0.9), rd(3, base, 8)) for base in (0, 8, 0x100, 0x1000)]
    steps += [(0.6, rd(1, 0, 8)),
              (3.2, wr_reg(7, 0)),        # mode -> manual
              (1.7, wr_reg(1, 950)),      # chlorine setpoint 1.20 -> 9.50 ppm
              (1.3, wr_coil(4, 0))]       # stop backwash pump
    steps += [(random.uniform(0.8, 3.5), wr_multi(addr, vals)) for addr, vals in chunks]
    script(t0 + 512.41, ATK, 40122, steps, rtt=0.004)

    sched.sort(key=lambda e: (e[0], e[1]))
    for t_, _, fn in sched:
        fn(t_)

    cap.sort(key=lambda p: p.time)
    return cap, chunks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--flag", default=DEFAULT_FLAG)
    ap.add_argument("--out", default="dist/plc_capture.pcap")
    ap.add_argument("--seed", type=int, default=1337)
    a = ap.parse_args()
    cap, chunks = build(a.flag, a.seed)
    wrpcap(a.out, cap)
    print(f"[+] {len(cap)} packets -> {a.out}")
    print("[+] flag chunk write order (address: registers):")
    for addr, vals in chunks:
        print(f"    0x{addr:04x}: {len(vals)}")


if __name__ == "__main__":
    main()
