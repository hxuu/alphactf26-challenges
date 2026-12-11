# Ghostline · Organizer solve

Start with the Linux x86-64 ZIP from `dist/`. The static puzzle yields sixteen road names. To earn the flag, drive those roads in order and let dispatch verify the run.

## Recover the route book

Run these commands from the challenge directory with Python 3, unzip, and Godot RE Tools on your path. The commands assume the Linux GDRE binary is named `gdre_tools.x86_64`.

```bash
work=$(mktemp -d)
unzip -q dist/ghostline-terminal-linux.zip -d "$work"
game="$work/ghostline-terminal-linux"
gdre_tools.x86_64 --headless --extract="$game/ghostline.pck" \
  '--include=res://route_book.gd' --output="$work/scripts"
python3 solution/solve.py "$work/scripts/route_book.gd"
```

Open `advance()` in the extracted script. It compares the road the car reached with `road_for_terminal(number)`. The script adds one to the simulation’s level index, so the first call uses terminal number 1. Its lookup is just two lines.

```gdscript
var road_id: int = TIDE_MARKS[number - 1] ^ ((3 * number) & 31)
return ROADS[road_id]
```

For terminal 01 the tide mark is 6. Three times the terminal number is 3, and `6 ^ 3` gives 5. Counting from zero, `ROADS[5]` is **Cable Street**. Terminal 02 has mark 21, so `21 ^ 6` gives 19, **Grain Wharf**. The script above applies the same rule to all sixteen marks.

| Terminal | Road sign | Terminal | Road sign |
| --- | --- | --- | --- |
| 01 | Cable Street | 09 | Anchor Way |
| 02 | Grain Wharf | 10 | Capstan Way |
| 03 | Ferry Road | 11 | Chandler Row |
| 04 | Beacon Road | 12 | Tide Street |
| 05 | Winch Lane | 13 | Crane Lane |
| 06 | Coal Wharf | 14 | Derrick Row |
| 07 | Ballast Row | 15 | Signal Road |
| 08 | Buoy Street | 16 | Compass Way |

## Drive and verify

Launch `"$game/ghostline"` with a graphical display and a connection to the event service. In the atlas, mark **Cable Street** and choose **Drive level 01**. Accelerate with W, steer with A/D, and brake or reverse with S. Hold E at a gold diamond to read the fork signs. Use M to open the atlas between terminals.

Cross the dashed exit line and look for **Signal recorded**. Continue until the game shows the road name and its two-character stamp. A stamp means you reached the next junction. Even a wrong road earns one. After four arrivals, dispatch accepts the sector or sends you back to its first level. On a retry, follow the road names again because the numbered exits can move with your approach. If you catch a wrong turn before arrival, reverse across the dashed line and take another exit.

The native recorder measures the bearing from the car’s heading to the session’s amber signal at the crossing. Dispatch replays the driving inputs and compares all sixteen records. Position, validity, and stamp must match. The bearing can differ by one tenth of a degree, including across the boundary between 359.9° and 0°. A fresh session has new signal positions.

At terminal 16, take **Compass Way** and continue through the finish. The success screen reads **Manifest accepted**, prints the server-issued flag on the pennant, and offers **Copy flag**. For an event acceptance test, compare the copied value with the private `flag.txt` in the challenge directory. A local practice run issues its own practice flag.
