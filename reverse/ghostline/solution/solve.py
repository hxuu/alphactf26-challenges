"""Read the two route tables from the GDScript extracted from the player pack."""
import argparse
import ast
import re
from pathlib import Path


def itinerary(script):
    def read_array(name):
        match = re.search(rf"^const {name} := (\[[^\]]*\])", script, re.MULTILINE)
        if match is None:
            raise ValueError(f"Missing {name}. Supply the extracted route_book.gd.")
        return ast.literal_eval(match[1])

    roads = read_array("ROADS")
    marks = read_array("TIDE_MARKS")
    if len(roads) != 32 or len(marks) != 16:
        raise ValueError("Expected 32 road names and 16 tide marks.")
    for number, mark in enumerate(marks, 1):
        yield number, roads[mark ^ ((3 * number) & 31)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("route_book", type=Path)
    args = parser.parse_args()
    try:
        for number, road in itinerary(args.route_book.read_text(encoding="utf-8")):
            print(f"{number:02d}  {road}")
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
