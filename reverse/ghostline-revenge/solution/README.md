# Ghostline Revenge solution

The Linux handout contains a Godot export and a stripped native extension, `libmeridian.so`. Use the extension to recover the signed road for each junction, then drive the route to earn the server-issued flag. All commands below start in `reverse/ghostline-revenge`.

## Recover the roads

The game's route book inherits from the native `FreightRecorder` class. In the extension, follow the registered `advance` method to the arrival logic. The road chosen by the car selects a stamp calculation. A junction-specific check determines whether that stamp belongs on the manifest. Find three pieces of read-only data through their code references:

1. The 16-by-8 exit table maps each junction's exit slots to road IDs. Each row contains eight distinct IDs. The road-name strings include `Anchor Way` and `Ballast Row`.
2. Each junction uses a pair of little-endian 16-bit values, a salt and an expected seal. The seal check multiplies the stamp by 197.
3. A 32-case switch maps each road ID to a stamp calculation. Each case adds its own offset, rotates a ten-bit value left, and XORs with its own mask.

For zero-based junction `level`, try the eight possible road IDs with that junction's salt. Use the constants from each road's own switch case:

```python
value = ((salt ^ (73 * level)) + offset) & 1023
stamp = (((value << shift) | (value >> (10 - shift))) & 1023) ^ mask
seal = ((stamp * 197 + salt + 31 * level) & 65535) ^ 0x5ba7
```

For the first junction, the salt is `0xa7fd` and the expected seal is `0x5024`. Anchor Way uses offset `0x3cf`, rotation 3 and mask `0x3a9`. Its stamp is `0x1ce`, giving the required seal. It is signed at physical exit 3.

To predict numbered exits on a clean drive, start with incoming spoke 4 (zero-based). In each exit row, swap that spoke with slot `(level + 4) % 8` before looking up the chosen road. After leaving by zero-based exit `gate`, the next incoming spoke is `(gate + 4) % 8`. Follow the road name on a retry because a different approach can change its physical exit.

The reference solver reads just the player archive or its extracted library and prints all sixteen junctions. It needs Python 3 and GNU objdump.

```sh
python3 solution/solve.py dist/ghostline-revenge-linux.zip
```

## Verify the finish

Extract the ZIP, enter `ghostline-revenge-linux/`, and run `./ghostline-revenge` on Linux x86-64. Drive the roads in the order printed by the solver. W accelerates, A and D steer, S brakes or reverses, and holding E displays road signs. At each checkpoint, a wrong road requires repeating the four-road sector. At the ferry terminal the client submits the crossings from the current session to dispatch. A successful run displays **Manifest accepted** and a **Copy flag** button. Compare that value privately against `flag.txt`.

The event client contacts the separately hosted scoring service through its built-in HTTPS connection. rCTF distributes the ZIP and checks the submitted flag. The organizer service unit is [ghostline-revenge.service](../challenge/server/ghostline-revenge.service). It runs the scorer on loopback, and the event proxy forwards the client requests to it. The service reads the registered event flag from `GHOSTLINE_REVENGE_FLAG` in its environment file. For a local test with a disposable value, use `make practice` in `challenge/` and launch the extracted client with `-- --server http://127.0.0.1:8752`. See [build and test instructions](../challenge/README.md).
