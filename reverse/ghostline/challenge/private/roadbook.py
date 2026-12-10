"""Compute the organizer itinerary from the dispatch scoring data."""
import re
import sys
from pathlib import Path

src = Path(__file__).resolve().parents[1] / "src"
source = (src / "routes.c").read_text()
names = re.findall(r'"([^"]+)"', source.split("road_names[32]={")[1].split("};")[0])
cases = [(int(a, 16), int(b), int(c, 16)) for a, b, c in
         re.findall(r"return rotate10\(\(x\+(0x\w+)\)&1023,(\d+)\)\^(0x\w+);", source)]
manifest = re.findall(r"ROAD_PAGE\((0x\w+),(0x\w+)\)", (src / "manifest.inc").read_text())


def roadbook():
    assert len(manifest) == len(cases) == len(names) == 32
    roads = []
    for level, (salt, seal) in enumerate(manifest):
        salt, seal = int(salt, 16), int(seal, 16)
        matches = []
        x = (salt ^ (level * 73)) & 1023
        for i, (offset, bits, mask) in enumerate(cases):
            v = (x + offset) & 1023
            stamp = (((v << bits | v >> (10-bits)) & 1023) ^ mask)
            if (((stamp * 197 + salt + level * 31) & 65535) ^ 0x5ba7) == seal:
                matches.append(i)
        assert len(matches) == 1
        roads.append(matches[0])
    return roads


def terminal_itinerary():
    rows = (src / "terminal_exits.inc").read_text().splitlines()
    roads = roadbook()[:len(rows)]
    entry = 4  # The car starts on Lantern Square's south approach.
    for level, (row, road) in enumerate(zip(rows, roads, strict=True)):
        exits = list(map(int, re.findall(r"\d+", row)))
        reserve = (level + 4) % 8
        assert len(set(exits)) == len(exits) == 8 and exits[reserve] != road
        assert exits[entry] != road, "Clean itinerary differs from the neutral atlas"
        exits[entry], exits[reserve] = exits[reserve], exits[entry]
        gate = exits.index(road)
        assert gate != entry
        yield level + 1, gate + 1, names[road]
        entry = (gate + 4) % 8


if __name__ == "__main__":
    if "--terminal" in sys.argv[1:]:
        for level, gate, name in terminal_itinerary():
            print(f"{level:02d}   Exit {gate:02d}   {name}")
        sys.exit(0)
    for level, road in enumerate(roadbook(), 1):
        turns = "".join("R" if road & (1 << bit) else "L" for bit in range(4, -1, -1))
        print(f"{level:02d}   {names[road]:14s}   {turns}")
