"""Recover the Revenge route from the shipped Linux archive or its stripped ELF."""
import argparse
from pathlib import Path
import re
import struct
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile


def solve_library(path):
    data = path.read_bytes()
    sections = subprocess.check_output(["objdump", "-h", path], text=True)
    # Convert the disassembler's virtual addresses to offsets in the ELF.
    row = next(line.split() for line in sections.splitlines() if " .rodata " in line)
    base, offset = int(row[3], 16), int(row[5], 16)
    listing = subprocess.check_output([
        "objdump", "-d", "-j", ".text", "-M", "intel", "--no-show-raw-insn", path,
    ], text=True)
    instructions = [(int(addr, 16), " ".join(asm.split())) for addr, asm in
                    re.findall(r"^\s*([0-9a-f]+):\t(.*)$", listing, re.MULTILINE)]
    ops = "\n".join(asm for _, asm in instructions)

    def table(pattern, name):
        match = re.search(pattern, ops)
        if not match:
            raise ValueError(f"Cannot locate {name} in this build")
        return int(match[1], 16)

    target = r"\[rip[^\]]*\] # ([0-9a-f]+)"
    # Stamp switch, seal comparison, and the bounded (junction, gate) lookup.
    switch = table(r"and eax,0x3ff\ncmp esi,0x1f\nja [^\n]+\nlea rcx," + target, "stamp switch")
    manifest = table(r"imul esi,esi,0xc5\nlea rdx," + target, "manifest")
    exits = table(r"cmp edi,0xf\nja [^\n]+\ncmp esi,0x7\nja [^\n]+\nmov edi,edi\nlea rax," + target,
                  "exit table")
    relative = struct.unpack_from("<32i", data, switch - base + offset)
    by_address = {addr: index for index, (addr, _) in enumerate(instructions)}
    cases = []
    for displacement in relative:
        i = by_address[switch + displacement]
        body = "\n".join(asm for _, asm in instructions[i:i + 16]).split("\nret", 1)[0]

        def constant(pattern):
            match = re.search(pattern + r",(0x[0-9a-f]+|[0-9]+)\b", body)
            if not match:
                raise ValueError(f"Unrecognized stamp case at 0x{switch + displacement:x}")
            return int(match[1], 0)

        cases.append((constant("add eax"), 10 - constant("shr eax"), constant("xor (?:al|eax)")))

    start = data.index(b"Anchor Way\0Ballast Row\0")
    names = [s.decode("ascii") for s in data[start:].split(b"\0", 32)[:32]]
    entry = 4
    result = []
    for level in range(16):
        salt, seal = struct.unpack_from("<HH", data, manifest - base + offset + 4 * level)
        roads = list(struct.unpack_from("8B", data, exits - base + offset + 8 * level))
        reserve = (level + 4) % 8
        roads[entry], roads[reserve] = roads[reserve], roads[entry]
        matches = []
        for gate, road in enumerate(roads):
            add, shift, mask = cases[road]
            value = ((salt ^ (73 * level)) + add) & 1023
            stamp = ((value << shift | value >> (10 - shift)) & 1023) ^ mask
            check = ((stamp * 197 + salt + 31 * level) & 65535) ^ 0x5ba7
            if check == seal:
                matches.append((gate, road))
        if len(matches) != 1:
            raise ValueError(f"Junction {level + 1} has {len(matches)} valid exits")
        gate, road = matches[0]
        result.append((level, gate, names[road]))
        entry = (gate + 4) % 8
    return result


def solve(artifact):
    """Return (zero-based junction, zero-based physical exit, road name) triples."""
    artifact = Path(artifact)
    if artifact.suffix != ".zip":
        return solve_library(artifact)
    with ZipFile(artifact) as archive, TemporaryDirectory() as temp:
        (member,) = [name for name in archive.namelist() if Path(name).name == "libmeridian.so"]
        path = Path(temp) / "libmeridian.so"
        path.write_bytes(archive.read(member))
        return solve_library(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifact", type=Path)
    for level, gate, name in solve(parser.parse_args().artifact):
        print(f"{level + 1:02d}   Exit {gate + 1:02d}   {name}")
