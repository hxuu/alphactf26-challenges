import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def capture(binary, flag_file, output):
    flag = flag_file.read_bytes().removesuffix(b"\n")
    if not flag.isascii() or not 1 <= len(flag) <= 64:
        raise ValueError("ticket must contain 1 to 64 ASCII bytes")
    tape = "".join(f"{byte:08b}" for byte in flag)[::-1]
    with tempfile.TemporaryDirectory() as directory:
        shutil.copy2(binary, Path(directory, "torn-ticket"))
        Path(directory, "roll").write_text(tape + "\n", encoding="ascii")
        subprocess.run(
            ["gdb", "-nx", "-batch", "-iex", "set debuginfod enabled off",
             "-ex", "set disable-randomization off", "-ex", "break end_of_tape",
             "-ex", "run < roll", "-ex", "gcore torn-ticket.core", "./torn-ticket"],
            cwd=directory, env={"PATH": os.defpath, "LC_ALL": "C"}, check=True,
        )
        shutil.move(Path(directory, "torn-ticket.core"), output)


if __name__ == "__main__":
    binary, flag_file, output = map(Path, sys.argv[1:])
    capture(binary, flag_file, output)
