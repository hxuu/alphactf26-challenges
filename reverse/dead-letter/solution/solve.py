"""Recover the parcel label from the player ELF with GNU binutils."""
import argparse
import subprocess
import tempfile
from pathlib import Path


def recover(binary):
    section_headers = subprocess.check_output(["objdump", "-h", binary], text=True)
    base = next(int(row[3], 16) for line in section_headers.splitlines()
                if len(row := line.split()) >= 4 and row[1] == ".rodata")
    symbols = subprocess.check_output(["nm", "-S", binary], text=True)
    with tempfile.TemporaryDirectory() as folder:
        section = Path(folder) / "rodata"
        subprocess.run(["objcopy", "--dump-section", f".rodata={section}",
                        binary, Path(folder) / "copy"], check=True)
        data = section.read_bytes()

    def read_symbol(name):
        for line in symbols.splitlines():
            fields = line.split()
            if len(fields) == 4 and fields[3] == name:
                start = int(fields[0], 16) - base
                return data[start:start + int(fields[1], 16)]
        raise ValueError(f"Missing symbol {name}")

    filed = read_symbol("filed_label")
    key = read_symbol("postmark")
    order = read_symbol("print_order")
    label = bytearray(len(filed))
    for base_index in range(0, len(filed), len(order)):
        for printed, original in enumerate(order):
            label[base_index + original] = filed[base_index + printed] ^ key[original]
    return label.decode("ascii")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    print(recover(parser.parse_args().binary))
