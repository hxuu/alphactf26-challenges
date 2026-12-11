"""Generate the three read-only worker tables for the selected flag."""
from hashlib import sha256
from pathlib import Path
import sys

flag = Path(sys.argv[1]).read_bytes().removesuffix(b"\n")
if (len(flag) != 32 or not flag.startswith(b"Alphactf{") or flag[-1:] != b"}"
        or any(byte < 33 or byte > 126 for byte in flag)):
    raise SystemExit("flag must be 32 printable non-space ASCII bytes in Alphactf{...}")

order = sorted(range(32), key=lambda index: sha256(b"switchboard/wiring" + bytes([index])).digest())
mask = sha256(b"switchboard/offsets").digest()
reference = bytes((flag[source] + offset) % 256 for source, offset in zip(order, mask))
tables = [("PERMUTE", "permutation", order), ("ADD", "mask", mask), ("CHECK", "reference", reference)]
with Path(sys.argv[2]).open("w") as output:
    for guard, label, values in tables:
        print(f"#ifdef {guard}\n{label}: .byte " + ", ".join(map(str, values)) + "\n#endif", file=output)
