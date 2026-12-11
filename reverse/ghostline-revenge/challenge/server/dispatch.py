"""Authoritative Ghostline Revenge driving service. Run behind the event HTTPS proxy."""
import argparse
import ctypes
import json
import os
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
PREFIX = json.loads((ROOT / "src/dispatch_prefix.inc").read_text())
if not re.fullmatch(r"/dispatch/[0-9a-f]{32}", PREFIX):
    raise RuntimeError("Invalid dispatch prefix")
SESSION_PATH = PREFIX + "/session"
DRIVE_PATH = PREFIX + "/drive"
FINISH_PATH = PREFIX + "/finish"
BODY_LIMITS = {SESSION_PATH: 0, DRIVE_PATH: 96, FINISH_PATH: 2048}
SESSION_TTL = 1800
MAX_SESSIONS = 2048
SESSION_BURST = 64
SESSION_RATE = 1.0
FINISH_BURST = 3
FINISH_RATE = 0.2
LEVELS = 16
STAMP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
DRIVE_PACKET = re.compile(r"([a-f0-9]{48}) ([0-9]{1,12}) ([0-9a-f]{1,16})")
CROSSING_ROW = re.compile(rf"(-?[0-9]{{1,8}}),(-?[0-9]{{1,8}}),([0-9]{{1,4}}),([{STAMP_ALPHABET}]{{2}})")
REJECT = (422, "Run rejected")


class TerminalRun(ctypes.Structure):
    _fields_ = [(name, ctypes.c_int) for name in
                "level x z speed exit hub_x hub_z yaw last_exit stamp errors event steer "
                "seed crossing_x crossing_z bearing last_correct height".split()]


class Crossing(NamedTuple):
    x: int
    z: int
    bearing: int
    stamp: str

    def matches(self, row, bearing_matches):
        match = CROSSING_ROW.fullmatch(row)
        if not match:
            return False
        x, z, bearing = map(int, match.groups()[:3])
        return (0 <= bearing < 3600 and bearing_matches(bearing, self.bearing)
                and (x, z) == (self.x, self.z) and match[4] == self.stamp)


class Bucket:
    def __init__(self, now, capacity, per_second):
        self.last = now
        self.capacity = capacity
        self.per_second = per_second
        self.balance = float(capacity)

    def spend(self, now):
        self.balance = min(self.capacity, self.balance + (now - self.last) * self.per_second)
        self.last = now
        if self.balance < 1:
            return False
        self.balance -= 1
        return True


class Session:
    def __init__(self, now, run):
        self.run = run
        self.last = now
        self.credit = 10.0
        self.tick = 0
        self.previous = self.reply = ""
        self.crossings = []
        self.finish_budget = Bucket(now, FINISH_BURST, FINISH_RATE)
        self.accepted = None


class Dispatch:
    def __init__(self, flag, clock=time.monotonic, *, terminal=True):
        if not terminal:
            raise ValueError("This service accepts Revenge clients only")
        if not re.fullmatch(r"Alphactf\{[!-~]{1,86}\}", flag):
            raise ValueError("Set GHOSTLINE_REVENGE_FLAG to a printable Alphactf{...} flag of up to 96 characters")
        self.levels = LEVELS
        self.prefix = PREFIX
        lib = ctypes.CDLL(str(ROOT / "build/libterminal.so"))
        self.step = lib.terminal_step
        self.step.argtypes = [ctypes.POINTER(TerminalRun), ctypes.c_int]
        self.step.restype = None
        self.start = lib.terminal_start
        self.start.argtypes = [ctypes.POINTER(TerminalRun), ctypes.c_int]
        self.start.restype = None
        self.bearing_matches = lib.terminal_bearing_matches
        self.bearing_matches.argtypes = [ctypes.c_int, ctypes.c_int]
        self.bearing_matches.restype = ctypes.c_int
        self.flag = flag
        self.clock = clock
        self.issuance = Bucket(clock(), SESSION_BURST, SESSION_RATE)
        self.sessions = {}
        self.lock = threading.Lock()

    def request(self, path, body):
        limit = BODY_LIMITS.get(path)
        if limit is None:
            return 404, "Unknown request"
        if len(body) > limit or not body.isascii():
            return 400, "Invalid request"
        with self.lock:
            now = self.clock()
            if path == SESSION_PATH:
                if not self.issuance.spend(now):
                    return 429, "Wait for dispatch"
                self.sessions = {k: s for k, s in self.sessions.items() if now - s.last < SESSION_TTL}
                if len(self.sessions) >= MAX_SESSIONS:
                    return 503, "Session capacity reached"
                token = secrets.token_hex(24)
                run = TerminalRun()
                self.start(ctypes.byref(run), secrets.randbits(31))
                self.sessions[token] = Session(now, run)
                return 200, f"READY {token} {run.seed}"
            if path == FINISH_PATH:
                return self.finish(body, now)
            match = DRIVE_PACKET.fullmatch(body)
            if not match:
                return 400, "Invalid controls"
            token, first, controls = match.groups()
            s = self.sessions.get(token)
            if s is None or now - s.last >= SESSION_TTL:
                return 410, "Run expired"
            if body == s.previous:
                return 200, s.reply
            if int(first) != s.tick:
                return 409, "Run out of sequence"
            credit = min(32.0, s.credit + (now - s.last) * 20)
            if len(controls) > credit:
                return 429, "Wait for race clock"
            for nibble in controls:
                if s.run.level == LEVELS:
                    break
                self.step(ctypes.byref(s.run), int(nibble, 16))
                if s.run.event:
                    run = s.run
                    stamp = STAMP_ALPHABET[run.stamp >> 5] + STAMP_ALPHABET[run.stamp & 31]
                    s.crossings.append(Crossing(run.crossing_x, run.crossing_z, run.bearing, stamp))
                    if run.event == 3:
                        del s.crossings[run.level:]
            # Racing packets acknowledge controls only. Road and checkpoint feedback
            # comes from the player's native simulation, even on a failed sector.
            s.tick += len(controls)
            s.credit = credit - len(controls)
            s.last = now
            s.previous = body
            s.reply = f"ACK {s.tick}"
            return 200, s.reply

    def finish(self, body, now):
        token, *rows = body.split(" ")
        s = self.sessions.get(token)
        if s is None or now - s.last >= SESSION_TTL:
            return REJECT
        if s.accepted == body:
            return 200, "FINISH " + self.flag
        if not s.finish_budget.spend(now):
            return 429, "Wait for dispatch"
        if s.run.level != LEVELS or len(s.crossings) != LEVELS or len(rows) != LEVELS:
            return REJECT
        # Examine every row and disclose only the verdict for the entire drive.
        if sum(record.matches(row, self.bearing_matches)
               for record, row in zip(s.crossings, rows)) != LEVELS:
            return REJECT
        s.accepted = body
        return 200, "FINISH " + self.flag


class DispatchHTTPServer(ThreadingHTTPServer):
    def __init__(self, address, handler):
        self.workers = threading.BoundedSemaphore(64)
        super().__init__(address, handler)

    def process_request(self, request, client_address):
        self.workers.acquire()
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.workers.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.workers.release()


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def do_POST(self):
        limit = BODY_LIMITS.get(self.path)
        if limit is None:
            self.send_error(404)
            return
        sizes = self.headers.get_all("Content-Length", [])
        if not sizes and self.path == SESSION_PATH:
            sizes = ["0"]
        if (self.headers.get("Transfer-Encoding") is not None or len(sizes) != 1
                or not re.fullmatch("[0-9]{1,4}", sizes[0]) or int(sizes[0]) > limit):
            self.send_error(400)
            return
        length = int(sizes[0])
        data = self.rfile.read(length)
        if len(data) != length or not data.isascii():
            self.send_error(400)
            return
        status, reply = self.server.dispatch.request(self.path, data.decode("ascii"))
        output = reply.encode("ascii")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(output)))
        self.end_headers()
        self.wfile.write(output)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8752)
    parser.add_argument("--practice", action="store_true", help="issue a local practice flag")
    parser.add_argument("--terminal", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.practice and args.bind not in ("127.0.0.1", "localhost"):
        parser.error("Practice mode uses a loopback address")
    flag = ("Alphactf{practice_" + secrets.token_hex(8) + "}" if args.practice
            else os.environ.get("GHOSTLINE_REVENGE_FLAG", ""))
    try:
        dispatch = Dispatch(flag)
    except ValueError as error:
        parser.error(str(error))
    with DispatchHTTPServer((args.bind, args.port), Handler) as server:
        server.dispatch = dispatch
        print(f"Ghostline Revenge listening on {args.bind}:{args.port}", flush=True)
        server.serve_forever()
