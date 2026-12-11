"""Port Meridian driving service. Run behind an HTTPS reverse proxy."""
import argparse
import ctypes
import os
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import NamedTuple

BUILD = Path(__file__).resolve().parents[1] / "build"
STAMP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
CROSSING_ROW = re.compile(rf"(-?[0-9]{{1,8}}),(-?[0-9]{{1,8}}),([0-9]{{1,4}}),([01]),([{STAMP_ALPHABET}]{{2}})")


class Run(ctypes.Structure):
    _fields_ = [(name, ctypes.c_int) for name in
                "level fork prefix distance lateral velocity side last_road last_level last_stamp sector_errors event".split()]


class TerminalRun(ctypes.Structure):
    _fields_ = [(name, ctypes.c_int) for name in
                "level x z speed exit hub_x hub_z yaw last_exit stamp errors event steer "
                "seed crossing_x crossing_z bearing last_correct height".split()]


class Crossing(NamedTuple):
    x: int
    z: int
    bearing: int
    correct: bool
    stamp: str

    def matches(self, row, bearing_matches):
        match = CROSSING_ROW.fullmatch(row)
        if not match:
            return False
        x, z, bearing, correct = map(int, match.groups()[:4])
        return (bearing_matches(bearing, self.bearing) and (x, z) == (self.x, self.z)
                and correct == self.correct and match[5] == self.stamp)


class Session:
    def __init__(self, now, run):
        self.run = run
        self.last = now
        self.credit = 10.0
        self.tick = 0
        self.previous = self.reply = ""
        self.crossings = []


class Dispatch:
    def __init__(self, flag, clock=time.monotonic, *, terminal=False):
        if not re.fullmatch(r"Alphactf\{[!-~]{1,86}\}", flag):
            raise ValueError("Set GHOSTLINE_FLAG to a printable Alphactf{...} flag of up to 96 characters")
        self.run_type = TerminalRun if terminal else Run
        self.levels = 16 if terminal else 32
        self.prefix = "/v9" if terminal else "/v1"
        lib = ctypes.CDLL(str(BUILD / ("libterminal.so" if terminal else "libroutes.so")))
        self.step = lib.terminal_step if terminal else lib.route_step
        self.step.argtypes = [ctypes.POINTER(self.run_type), ctypes.c_int]
        self.step.restype = None
        self.start = lib.terminal_start if terminal else None
        if self.start:
            self.bearing_matches = lib.terminal_bearing_matches
            self.bearing_matches.argtypes = [ctypes.c_int, ctypes.c_int]
            self.bearing_matches.restype = ctypes.c_int
            self.start.argtypes = [ctypes.POINTER(TerminalRun), ctypes.c_int]
            self.start.restype = None
        self.flag = flag
        self.clock = clock
        self.sessions = {}
        self.lock = threading.Lock()

    def request(self, path, body):
        with self.lock:
            now = self.clock()
            if path == self.prefix+"/session" and not body:
                self.sessions = {k: s for k, s in self.sessions.items() if now-s.last < 1800}
                if len(self.sessions) >= 2048:
                    return 503, "Session capacity reached"
                token = secrets.token_hex(24)
                run = self.run_type()
                if self.start:
                    self.start(ctypes.byref(run), secrets.randbits(31))
                self.sessions[token] = Session(now, run)
                return 200, f"READY {token}" + (f" {run.seed}" if self.start else "")
            if self.start and path == self.prefix+"/finish":
                return self.finish(body, now)
            if path != self.prefix+"/drive":
                return 404, "Unknown request"
            match = re.fullmatch(r"([a-f0-9]{48}) ([0-9]{1,12}) ([0-9a-f]{1,16})", body)
            if not match:
                return 400, "Invalid controls"
            token, first, controls = match.groups()
            s = self.sessions.get(token)
            if s is None or now-s.last >= 1800:
                return 410, "Run expired"
            if body == s.previous:
                return 200, s.reply
            if int(first) != s.tick or s.run.level == self.levels:
                return 409, "Run out of sequence"
            credit = min(32.0, s.credit + (now-s.last)*20)
            if len(controls) > credit:
                return 429, "Wait for race clock"
            audit = 0
            for used, nibble in enumerate(controls, 1):
                self.step(ctypes.byref(s.run), int(nibble, 16))
                if self.start and s.run.event:
                    run = s.run
                    stamp = STAMP_ALPHABET[run.stamp >> 5] + STAMP_ALPHABET[run.stamp & 31]
                    s.crossings.append(Crossing(run.crossing_x, run.crossing_z, run.bearing,
                                                bool(run.last_correct), stamp))
                    if run.event == 3:
                        del s.crossings[run.level:]
                if s.run.event >= 2:
                    audit = s.run.event
                    break
            s.tick += used
            s.credit = credit-used
            s.last = now
            s.previous = body
            s.reply = f"ACK {s.tick} {s.run.level} {audit}"
            if audit == 4 and not self.start:
                s.reply += " " + self.flag
            return 200, s.reply

    def finish(self, body, now):
        token, *rows = body.split(" ")
        session = self.sessions.get(token)
        if session is None or now - session.last >= 1800:
            return 410, "Run expired"
        if session.run.level != self.levels or len(session.crossings) != self.levels:
            return 409, "Run incomplete"
        if len(rows) != self.levels or not all(expected.matches(row, self.bearing_matches) for expected, row in zip(session.crossings, rows)):
            return 422, "Crossing manifest rejected"
        return 200, "FINISH " + self.flag


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def do_POST(self):
        length = self.headers.get("Content-Length", "0" if self.path.endswith("/session") else "")
        limit = 2048 if self.path == "/v9/finish" else 96
        if not re.fullmatch("[0-9]{1,4}", length) or int(length) > limit:
            self.send_error(400)
            return
        try:
            body = self.rfile.read(int(length)).decode("ascii")
        except UnicodeDecodeError:
            self.send_error(400)
            return
        status, reply = self.server.dispatch.request(self.path, body)
        data = reply.encode("ascii")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8749)
    parser.add_argument("--practice", action="store_true", help="issue a local practice flag")
    parser.add_argument("--terminal", action="store_true", help="serve the Godot harbour course on /v9")
    args = parser.parse_args()
    if args.practice and args.bind not in ("127.0.0.1", "localhost"):
        parser.error("Practice mode uses a loopback address")
    flag = ("Alphactf{practice_"+secrets.token_hex(8)+"}" if args.practice
            else os.environ.get("GHOSTLINE_FLAG", ""))
    try:
        dispatch = Dispatch(flag, terminal=args.terminal)
    except ValueError as error:
        parser.error(str(error))
    with ThreadingHTTPServer((args.bind, args.port), Handler) as server:
        server.dispatch = dispatch
        print(f"Ghostline dispatch listening on {args.bind}:{args.port}", flush=True)
        server.serve_forever()
