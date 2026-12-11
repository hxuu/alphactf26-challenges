"""Drive the actual extracted Godot export against an isolated timing office."""
import os
import ctypes
import math
import re
import secrets
import subprocess
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root/"server"),str(root/"private")]
from dispatch import Crossing, Dispatch, Handler, TerminalRun
from junctions import DISTRICTS, Plan
from roadbook import names, roadbook, terminal_itinerary
from static_itinerary import solve

exits = [list(map(int,re.findall(r"\d+",line))) for line in (root/"src/terminal_exits.inc").read_text().splitlines()]
assert len(exits)==16 and all(len(set(row))==len(row)==8 for row in exits)
correct_roads = roadbook()[:len(exits)]
correct_names = [names[road] for road in correct_roads]
flag = "Alphactf{qa_"+secrets.token_hex(18)+"}"
now = [0.0]
def clock():
    now[0] += 1
    return now[0]

class TestDispatch(Dispatch):
    submitted = ""
    final_drive_ack = ""

    rate_limited = False
    drive_reply_lost = False
    finish_reply_lost = False

    def request(self, path, body):
        if path == self.prefix+"/drive" and len(self.sessions) == 2 and not self.rate_limited:
            self.rate_limited = True
            return 429, "Wait for race clock"
        status, reply = super().request(path, body)
        if path == self.prefix+"/drive":
            assert flag not in reply
            if status == 200 and self.rate_limited and not self.drive_reply_lost:
                self.drive_reply_lost = True
                return 503, "Receipt unavailable"
            if status == 200:
                assert re.fullmatch(r"ACK [0-9]+", reply)
                if self.sessions[body.split()[0]].run.level == self.levels:
                    self.final_drive_ack = reply
        if path == self.prefix+"/finish" and status == 200:
            self.submitted = body
            if not self.finish_reply_lost:
                self.finish_reply_lost = True
                return 503, "Receipt unavailable"
        return status, reply


def check_manifest(dispatch):
    token, *rows = dispatch.submitted.split()
    assert dispatch.rate_limited and dispatch.drive_reply_lost and dispatch.finish_reply_lost
    assert len(rows) == 16 and dispatch.final_drive_ack
    finish = dispatch.prefix+"/finish"
    _, fresh = dispatch.request(dispatch.prefix+"/session", "")
    assert dispatch.request(finish, " ".join([fresh.split()[1], *rows]))[0] == 422
    assert dispatch.request(finish, token+" "+" ".join(rows[:-1]))[0] == 422
    assert dispatch.request(finish, " ".join([token, *rows, *rows]))[0] == 422
    assert dispatch.request(finish, " ".join([token, *reversed(rows)]))[0] == 422
    x, z, bearing, stamp = rows[0].split(",")
    for field, wrong in enumerate([str(int(x)+1), str(int(z)+1), str((int(bearing)+20)%3600),
                                   "AA" if stamp != "AA" else "BB"]):
        now[0] += 5
        changed = [x, z, bearing, stamp]
        changed[field] = wrong
        status, reply = dispatch.request(finish, " ".join([token, ",".join(changed), *rows[1:]]))
        assert status == 422 and flag not in reply
    # A repeated finish after a lost reply must return the same receipt.
    assert dispatch.request(finish, dispatch.submitted) == (200, "FINISH "+flag)
    expected = Crossing(10, 20, 0, "AB")
    assert expected.matches("10,20,3599,AB", dispatch.bearing_matches)
    assert not expected.matches("10,20,3598,AB", dispatch.bearing_matches)

def check_return_to_junction(dispatch):
    for level in (0, 2, 15):
        for gate in range(8):
            run = TerminalRun()
            dispatch.start(ctypes.byref(run), 17)
            angle = math.tau * gate / 8
            axis = (math.sin(angle), math.cos(angle))
            run.level, run.yaw, run.speed = level, 2048 * gate, 22
            run.x, run.z = (round(a * 3880) for a in axis)
            for _ in range(12):
                dispatch.step(ctypes.byref(run), 4)
            assert run.exit == gate + 1 and (run.crossing_x or run.crossing_z)
            for _ in range(100):
                dispatch.step(ctypes.byref(run), 8)
                if not run.exit:
                    break
            assert run.exit == 0 and run.level == level and run.event == 0
            assert run.crossing_x == run.crossing_z == run.bearing == 0
            for _ in range(12):
                dispatch.step(ctypes.byref(run), 8)
            assert run.x * axis[0] + run.z * axis[1] < 3600
            for _ in range(60):
                dispatch.step(ctypes.byref(run), 4)
                if run.exit:
                    break
            assert run.exit == gate + 1 and (run.crossing_x or run.crossing_z)

def check_incoming_roads(dispatch):
    lib = ctypes.CDLL(str(root/"build/libterminal.so"))
    itinerary = list(terminal_itinerary())
    assert len(itinerary) == len(exits)
    entry = 4
    for level, gate_number, name in itinerary:
        gate = gate_number-1
        slot = lib.terminal_gate_slot(level-1, gate, entry)
        assert gate != entry and names[exits[level-1][slot]] == name == correct_names[level-1]
        entry = (gate+4)%8
    for level, row in enumerate(exits):
        for entry in range(8):
            accepted = []
            for gate in range(8):
                slot = lib.terminal_gate_slot(level, gate, entry)
                assert 0 <= slot < 8 and lib.terminal_gate_slot(level, slot, entry) == gate
                named_road = row[slot]
                run = TerminalRun()
                dispatch.start(ctypes.byref(run), 17)
                # Start just before arrival to exercise the same scoring step for every approach.
                run.level, run.last_exit, run.exit = level, (entry+4)%8, gate+1
                run.yaw = 2048*gate
                dx, dz = math.sin(math.tau*gate/8), math.cos(math.tau*gate/8)
                run.x = round(dx)*20000 - round(dx*3380)
                run.z = round(dz)*20000 - round(dz*3380)
                dispatch.step(ctypes.byref(run), 4)
                assert run.event and run.last_exit == gate
                assert run.stamp == lib.route_stamp(level, named_road), (level, entry, gate, named_road)
                assert bool(run.last_correct) == (named_road == correct_roads[level])
                if run.last_correct:
                    accepted.append(gate)
            assert len(accepted) == 1 and accepted[0] != entry, (level, entry, accepted)

def check_ferry_decks(dispatch):
    for level, spec in enumerate(spec for district in DISTRICTS for spec in district):
        if spec[1] != "ferry":
            continue
        plan = Plan(spec)
        center_x = spec[4]
        for upper in (False, True):
            run = TerminalRun()
            dispatch.start(ctypes.byref(run), 17)
            run.level = level
            run.x, run.z = plan.rotate(0, 3200) if upper else plan.rotate(-3000, 0)
            x, z = plan.rotate(center_x, -7) if upper else plan.rotate(12, 0)
            run.yaw = round(math.atan2(x-run.x/100, z-run.z/100)*16384/math.tau) % 16384
            crossed = False
            for _ in range(160):
                dispatch.step(ctypes.byref(run), 4 if run.speed < 35 else 0)
                gx, gz = plan.rotate(center_x*100, 0)
                if math.hypot(run.x-gx, run.z-gz) < 260:
                    assert run.height > 520 if upper else run.height == 0
                    crossed = True
            assert crossed, f"Missed crossing in {plan.name}, upper={upper}"

with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
    server.dispatch=TestDispatch(flag,clock,terminal=True)
    check_return_to_junction(server.dispatch)
    check_incoming_roads(server.dispatch)
    check_ferry_decks(server.dispatch)
    assert re.fullmatch(r"/dispatch/[a-f0-9]{32}", server.dispatch.prefix)
    assert all(server.dispatch.request(path+"/session","")[0]==404 for path in ("/v1","/v2","/v3","/v4","/v5","/v6","/v7","/v8","/v9"))
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    try:
        archive = root/"dist/ghostline-revenge-linux.zip"
        expected_itinerary = [(level-1, gate-1, name) for level, gate, name in terminal_itinerary()]
        assert solve(archive) == expected_itinerary
        with ZipFile(archive) as bundle:
            assert bundle.testzip() is None
            expected = {
                "ghostline-revenge", "ghostline-revenge.pck", "libmeridian.so",
                "licenses/Godot.txt", "licenses/Godot-third-party.txt", "licenses/godot-cpp.txt",
                "licenses/BARLOW-LICENSE.txt", "licenses/FONT-LICENSE.txt", "licenses/SCENE-CREDITS.txt",
            }
            assert sorted(bundle.namelist()) == sorted("ghostline-revenge-linux/"+name for name in expected)
            for entry in bundle.namelist():
                data = bundle.read(entry)
                assert flag.encode() not in data
                assert b"Find route_book.gd inside" not in data
            bundle.extractall(tmp)
        game=Path(tmp)/"ghostline-revenge-linux/ghostline-revenge"
        player_library = game.with_name("libmeridian.so")
        library = player_library.read_bytes()
        pack = game.with_name("ghostline-revenge.pck").read_bytes()
        assert b".ghostline_roads" not in library and b"ghostline_route_for_level" not in library
        assert (root/"terminal/game/route_book.gd").read_bytes() in pack
        for script_oracle in (b"TIDE_MARKS", b"road_for_terminal", b"stamp_arrival"):
            assert script_oracle not in pack, script_oracle
        assert b"dispatch-ca.crt" not in pack
        assert server.dispatch.prefix.encode() in library and server.dispatch.prefix.encode() not in pack
        assert b"dispatch.ghostline.internal" in library
        game.chmod(0o755)
        env={**os.environ,"XDG_DATA_HOME":tmp,"GHOSTLINE_TEST_ROADS":",".join(correct_names),"GHOSTLINE_TEST_FLAG":flag}
        command=[game,"--headless","--max-fps","400","--script",root/"tests/terminal_run.gd","--","--server",f"http://127.0.0.1:{server.server_port}"]
        result=subprocess.run(command,env=env,cwd=tmp,timeout=135,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        print(result.stdout,end="")
        assert result.returncode==0 and "Godot export verified" in result.stdout and "ERROR:" not in result.stdout and "SCRIPT ERROR" not in result.stdout
        check_manifest(server.dispatch)
        print("Finish verification passed for altered and incomplete manifests, session binding and receipt retries.")
    finally:
        server.shutdown()
