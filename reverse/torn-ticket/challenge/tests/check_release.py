import re
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path


def check(archive, flag_file, solver):
    flag = flag_file.read_bytes().removesuffix(b"\n")
    with tempfile.TemporaryDirectory() as directory, tarfile.open(archive) as release:
        if sorted(release.getnames()) != ["PLAY.txt", "torn-ticket", "torn-ticket.core"]:
            raise ValueError("unexpected release contents")
        release.extractall(directory, filter="data")
        binary = Path(directory, "torn-ticket")
        core = Path(directory, "torn-ticket.core")
        tape = "".join(f"{byte:08b}" for byte in flag)[::-1].encode()
        for path in Path(directory).iterdir():
            content = path.read_bytes()
            if flag in content or tape in content:
                raise ValueError(f"{path.name} contains the flag or the punched roll")
        recovered = subprocess.check_output(
            [sys.executable, solver.resolve(), binary, core]
        ).removesuffix(b"\n")
        if recovered != flag:
            raise ValueError("release-only solve produced the wrong ticket")

        stack = subprocess.check_output(
            ["gdb", "-nx", "-batch", "-iex", "set debuginfod enabled off",
             "-ex", "set width 0", "-ex", "set backtrace limit 0",
             "-ex", "echo Saved stack:\\n", "-ex", "bt", binary, core],
            text=True,
        ).split("Saved stack:\n", 1)[1]
        frames = re.findall(r"^#\d+\s+", stack, re.MULTILINE)
        expected_frames = len(flag) * 8 + 3
        if len(frames) != expected_frames:
            raise ValueError(
                f"expected {expected_frames} saved frames, found {len(frames)}"
            )

        training = subprocess.check_output([binary], input=b"10000010\n")
        if training != b"A":
            raise ValueError("training roll failed")
        if subprocess.check_output([binary], input=tape) != flag:
            raise ValueError("binary printed the wrong ticket")

        invalid_rolls = (b"\n", b"0000000\n", b"0000000x\n", b"0" * 513)
        for invalid_roll in invalid_rolls:
            result = subprocess.run([binary], input=invalid_roll, capture_output=True)
            if result.returncode == 0 or result.stdout:
                raise ValueError("binary accepted a malformed or oversized roll")
    print("Verified the player archive, training roll, GDB core solve and ticket output.")


if __name__ == "__main__":
    check(*map(Path, sys.argv[1:]))
