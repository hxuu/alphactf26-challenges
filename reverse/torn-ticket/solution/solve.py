import re
import subprocess
import sys
from pathlib import Path


def solve(binary, core):
    assembly = subprocess.check_output(
        ["objdump", "-d", "--no-show-raw-insn", "--disassemble=unfold", binary],
        text=True,
    )
    # In this routine the first self-call doubles the return value. The
    # second doubles it and sets bit 0. GDB records the *next* instruction.
    sites = re.findall(r"\bcallq?\s+[0-9a-f]+ <unfold>\n\s*([0-9a-f]+):", assembly)
    if len(sites) != 2:
        raise ValueError("expected two recursive calls in unfold")
    bit_at = {int(address, 16): bit for bit, address in enumerate(sites)}

    stack = subprocess.check_output(
        ["gdb", "-nx", "-batch", "-iex", "set debuginfod enabled off",
         "-ex", "set width 0", "-ex", "set backtrace limit 0",
         "-ex", "echo Saved stack:\\n", "-ex", "bt", binary, core],
        text=True,
    )
    frames = stack.split("Saved stack:\n", 1)[1].splitlines()
    if (len(frames) < 11 or "end_of_tape" not in frames[0]
            or "unfold" not in frames[1] or "main" not in frames[-1]):
        raise ValueError("expected a complete ticket backtrace")

    value = 1
    ticket = bytearray()
    for number, frame in enumerate(frames[2:-1], start=2):
        match = re.fullmatch(r"#(\d+)\s+(0x[0-9a-f]+) in unfold \(\)", frame)
        if not match or int(match[1]) != number:
            raise ValueError(f"unexpected frame: {frame}")
        value = (value << 1) | bit_at[int(match[2], 16)]
        if value >= 0x100:
            ticket.append(value & 0xff)
            value = 1
    if value != 1:
        raise ValueError("backtrace ended mid-byte")
    return bytes(ticket)


if __name__ == "__main__":
    binary, core = map(Path, sys.argv[1:])
    sys.stdout.buffer.write(solve(binary, core) + b"\n")
