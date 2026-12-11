"""Exercise the distributed archive, independent solve, serial UI, and GDB route."""
import os
import re
from pathlib import Path
from selectors import DefaultSelector, EVENT_READ
import subprocess
import sys
import tarfile
import tempfile
import time

from solve import solve


def expect(pipe, marker):
    received = bytearray()
    end = time.monotonic() + 10
    with DefaultSelector() as poll:
        poll.register(pipe, EVENT_READ)
        while marker not in received:
            if not poll.select(max(0, end - time.monotonic())):
                raise RuntimeError(f"serial timeout waiting for {marker!r}")
            data = os.read(pipe.fileno(), 4096)
            if not data:
                raise RuntimeError("guest exited unexpectedly")
            received.extend(data)
    return bytes(received)


def gdb_script(sock, shell_syscall):
    return f"""
set pagination off
set confirm off
set architecture i386:x86-64
target remote {sock}
define log_page
    set $pdpt = (*(unsigned long long *)$cr3) & 0xfffff000
    set $pd = (*(unsigned long long *)$pdpt) & 0xfffff000
    set $pt = (*(unsigned long long *)($pd + 16)) & 0xfffff000
    set $page = (*(unsigned long long *)$pt) & 0xfffff000
    printf "TRACE op=%u arg=%u cr3=%#lx page=%#lx\\n", $rax, $rdi, $cr3, $page
end
hbreak *{shell_syscall:#x}
continue
printf "WRAPPER op=%u slot=%u size=%u cs=%#x\\n", $rax, $rdi, $rdx, $cs
stepi
printf "ENTRY rip=%#lx cs=%#x\\n", $rip, $cs
log_page
delete 1
set $entry = $rip
hbreak *$entry if $rax == 3
continue
log_page
continue
log_page
delete 2
hbreak *$entry if $rax == 5
continue
log_page
detach
"""


def test_guest(root, result):
    sock = root / "debug.sock"
    script = root / "trace.gdb"
    script.write_text(gdb_script(sock, result.shell_syscall))
    with subprocess.Popen([root / "boot.sh", "-S", "-gdb", f"unix:{sock},server=on,wait=off"],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as guest:
        try:
            deadline = time.monotonic() + 5
            while not sock.exists():
                if guest.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError("QEMU debugger did not start")
                time.sleep(0.02)
            with subprocess.Popen(["gdb", "-q", "-nx", "-batch", "-x", script, root / "kernel.elf"],
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as debugger:
                try:
                    expect(guest.stdout, b"restricted> ")
                    guest.stdin.write(b"unlock " + b"X" * 32 + b"\r")
                    guest.stdin.flush()
                    log, _ = debugger.communicate(timeout=12)
                    if debugger.returncode or "WRAPPER op=3 slot=7 size=32 cs=0x23" not in log:
                        raise RuntimeError(log)
                    if not re.search(r"ENTRY rip=0x1[0-9a-f]{4} cs=0x8", log):
                        raise RuntimeError(log)
                    trace = re.findall(r"TRACE op=(\d+) arg=(\d+) cr3=(0x\w+) page=(0x\w+)", log)
                    if ([(op, arg) for op, arg, _, _ in trace] != [("3", "7")] * 3 + [("5", "0")]
                            or [int(page, 16) for _, _, _, page in trace] != result.pages
                            or len({cr3 for _, _, cr3, _ in trace}) != 4):
                        raise RuntimeError(log)
                    print("\n".join(line for line in log.splitlines()
                                    if line.startswith(("WRAPPER ", "ENTRY ", "TRACE "))))
                finally:
                    if debugger.poll() is None:
                        debugger.kill()
            assert b"denied" in expect(guest.stdout, b"restricted> ")

            def command(line, prompt, expected):
                guest.stdin.write(line + b"\r\n")
                guest.stdin.flush()
                assert expected in expect(guest.stdout, prompt)

            command(b"help", b"restricted> ", b"unlock <token>")
            command(b"unlock short", b"restricted> ", b"expected 32 bytes")
            command(b"A" * 100, b"restricted> ", b"line too long")
            wrong = bytearray(result.token)
            for index in range(len(wrong)):
                wrong[index] = ord("!") if wrong[index] != ord("!") else ord("~")
                command(b"unlock " + wrong, b"restricted> ", b"denied")
                wrong[index] = result.token[index]
            for _ in range(2):
                command(b"unlock " + result.token, b"recovery> ", b"recovery online")
                command(b"status", b"recovery> ", b"mode: recovery")
                command(b"lock", b"restricted> ", b"restricted> ")
            command(b"status", b"restricted> ", b"mode: restricted")
        finally:
            guest.terminate()
            guest.wait(timeout=5)


def main():
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        with tarfile.open(sys.argv[1]) as archive:
            assert sorted(archive.getnames()) == ["PLAY.txt", "boot.sh", "kernel.elf", "switchboard.img"]
            archive.extractall(root, filter="data")
        image = (root / "switchboard.img").read_bytes()
        with tempfile.TemporaryDirectory() as check_dir:
            raw = Path(check_dir) / "kernel.bin"
            subprocess.run(["objcopy", "-O", "binary", root / "kernel.elf", raw], check=True)
            kernel = raw.read_bytes()
            assert image[512:512 + len(kernel)] == kernel
        result = solve(image)
        assert result.token == (Path(__file__).resolve().parents[1] / "flag.txt").read_bytes().strip()
        assert all(result.token not in p.read_bytes() for p in root.iterdir())
        test_guest(root, result)
        print("Archive, release-only solve, privilege transition, four address spaces and serial checks passed.")


if __name__ == "__main__":
    main()
