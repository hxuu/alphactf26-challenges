"""Organizer reference solve. Its sole input is the public BIOS disk image."""
import argparse
from dataclasses import dataclass
from pathlib import Path
from struct import unpack_from

LOAD = 0x10000
PAGE = 4096
WIDTH = 32


@dataclass
class Solution:
    token: bytes
    pages: list[int]
    shell_syscall: int


def solve(disk: bytes) -> Solution:
    if disk[510:512] != b"\x55\xaa":
        raise ValueError("missing BIOS signature")
    # The boot sector loads the next 96 sectors at physical 0x10000.
    kernel = disk[512:512 + 96 * 512]
    prompt = kernel.index(b"restricted> ")
    shell = LOAD + (prompt // PAGE) * PAGE

    # The initialization loop walks four 16-byte descriptors. Locate the
    # shell descriptor by its page pointer, then follow local slot 7.
    base = kernel.index(shell.to_bytes(8, "little") + bytes(7))
    pages, index, visited = [], 0, set()
    while index not in visited:
        visited.add(index)
        page, routes = unpack_from("<Q8s", kernel, base + 16 * index)
        if not (LOAD <= page <= LOAD + len(kernel) - PAGE and page % PAGE == 0):
            raise ValueError("invalid task image")
        pages.append(page)
        slot = routes[7]
        if not slot:
            break
        index = slot - 1
        if index >= 4:
            raise ValueError("invalid endpoint")
    if len(pages) != 4 or slot:
        raise ValueError("unexpected IPC route")

    def image(address: int) -> bytes:
        return kernel[address - LOAD:address - LOAD + PAGE]

    def table(page: int, lea: bytes) -> bytes:
        # Resolve the RIP-relative LEA identified in each worker's loop.
        data = image(page)
        insn = data.index(lea)
        start = insn + 7 + unpack_from("<i", data, insn + 3)[0]
        if not 0 <= start <= PAGE - WIDTH:
            raise ValueError("table outside worker page")
        return data[start:start + WIDTH]

    order = table(pages[1], bytes.fromhex("48 8d 1d"))
    offsets = table(pages[2], bytes.fromhex("48 8d 1d"))
    target = table(pages[3], bytes.fromhex("48 8d 3d"))
    if sorted(order) != list(range(WIDTH)):
        raise ValueError("first worker table is not a permutation")
    token = bytearray(WIDTH)
    for i, dest in enumerate(order):
        token[dest] = (target[i] - offsets[i]) & 255

    wrapper = image(shell).index(bytes.fromhex("b8 03 00 00 00 0f 05 c3"))
    return Solution(bytes(token), pages, 0x400000 + wrapper + 5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    result = solve(parser.parse_args().image.read_bytes())
    print(result.token.decode("ascii"))
