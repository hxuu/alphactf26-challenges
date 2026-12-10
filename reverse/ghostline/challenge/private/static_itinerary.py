"""Read the road sequence from ghostline.pck or an archived native-switch release."""
import argparse
from ast import literal_eval
import hashlib
from pathlib import Path
import re
import struct
import subprocess

# File offsets found in the current player ELF. The switch contains signed
# displacements relative to its own base, in road-ID order.
SEAL_ROUTINES = {
    "0e657a77df93aec28803e5259f1c229b8ffdda09b8c903ddd60a6fe8a964413c": 0x20A90,
    "0c3b95135e2b6829842190951e3def924b293fe95ffd46d29231679e63653d46": 0x20AB0,
}
JUMP_TABLE = 0x131260
MANIFEST = 0x1312E0
EXITS = 0x1315E0
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def pack_roads(data):
    # The release stores the actual GDScript as text in the Godot resource pack.
    start = data.find(b"extends FreightRecorder\n")
    if start < 0:
        raise ValueError("The pack has no readable route book.")
    source = data[start:].split(b"\x00", 1)[0].decode("utf-8")
    def array(name):
        found = re.search(rf"^const {name} := (\[[^\]]*\])", source, re.MULTILINE)
        if not found:
            raise ValueError(f"Missing {name} in the route book.")
        return literal_eval(found[1])

    names, marks = array("ROADS"), array("TIDE_MARKS")
    return [names[mark ^ ((3 * number) & 31)] for number, mark in enumerate(marks, 1)]


def read_cases(path, elf, check_seal):
    offsets = struct.unpack_from("<32i", elf, JUMP_TABLE)
    targets = [JUMP_TABLE + offset for offset in offsets]
    listing = subprocess.check_output([
        "objdump", "-d", "-M", "intel", "--no-show-raw-insn",
        f"--start-address={min(targets)}", f"--stop-address={check_seal}", str(path),
    ], text=True)

    cases = []
    for target in targets:
        body = listing.split(f" {target:x}:\t", 1)[1].split("\tret", 1)[0]
        def immediate(instruction):
            match = re.search(instruction + r",(0x[0-9a-f]+|[0-9]+)\b", body)
            if not match:
                raise ValueError(f"Unexpected switch case at 0x{target:x}")
            return int(match[1], 0)

        add = immediate(r"\badd\s+eax")
        # A 10-bit left rotate by n uses a right shift by 10-n.
        rotate = 10 - immediate(r"\bshr\s+eax")
        mask = immediate(r"\bxor\s+(?:eax|al)")
        cases.append((add, rotate, mask))
    return cases


def itinerary(path):
    elf = path.read_bytes()
    check_seal = SEAL_ROUTINES.get(hashlib.sha256(elf).hexdigest())
    if check_seal is None:
        raise ValueError("Different build: locate the tables and switch in this ELF first.")
    cases = read_cases(path, elf, check_seal)
    start = elf.index(b"Anchor Way\0")
    names = [s.decode("ascii") for s in elf[start:].split(b"\0", 32)[:32]]
    entry = 4  # Zero-based south gate on a fresh start.
    for level in range(16):
        salt, seal = struct.unpack_from("<HH", elf, MANIFEST + 4 * level)
        roads = list(struct.unpack_from("8B", elf, EXITS + 8 * level))
        reserve = (level + 4) % 8
        roads[entry], roads[reserve] = roads[reserve], roads[entry]
        x = (salt ^ (73 * level)) & 1023
        matches = []
        for gate, road in enumerate(roads):
            add, rotate, mask = cases[road]
            v = (x + add) & 1023
            stamp = (((v << rotate) | (v >> (10 - rotate))) & 1023) ^ mask
            check = ((197 * stamp + salt + 31 * level) & 0xffff) ^ 0x5ba7
            if check == seal:
                matches.append((gate, road, stamp))
        if len(matches) != 1:
            raise ValueError(f"Level {level + 1} has {len(matches)} matching roads")
        gate, road, stamp = matches[0]
        yield level + 1, gate + 1, names[road], ALPHABET[stamp >> 5] + ALPHABET[stamp & 31]
        entry = (gate + 4) % 8


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifact", type=Path, help="ghostline.pck, or libmeridian.so from an older release")
    args = parser.parse_args()
    try:
        if args.artifact.suffix == ".pck":
            for level, road in enumerate(pack_roads(args.artifact.read_bytes()), 1):
                print(f"{level:02d}  {road}")
        else:
            for level, gate, road, stamp in itinerary(args.artifact.resolve()):
                print(f"{level:02d}  Exit {gate:02d}  {road:<14}  {stamp}")
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")
