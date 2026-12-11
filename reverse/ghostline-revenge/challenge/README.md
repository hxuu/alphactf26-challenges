# Ghostline Revenge

Ghostline Revenge is a Linux x86-64 Godot reversing challenge. Players inspect the native route validator, drive the sixteen junctions in the game, and collect the flag from dispatch at the finish.

## Build and test

Install a C/C++ toolchain, CMake, GNU Make, Python 3.10+, GNU objdump, Godot 4.5.1, and the matching Linux x86-64 release template. Run these commands from this directory.

```sh
make release
make test
```

The first native build downloads the pinned godot-cpp source. Set `GODOT` and `GODOT_TEMPLATE` to override the engine and release template paths. Distribute `dist/ghostline-revenge-linux.zip`. The extracted executable is `ghostline-revenge-linux/ghostline-revenge`.

The tests recover the itinerary from the shipped library, drive the exported client against a temporary local scorer, and verify all sixteen crossings, a rejected sector, network retries, and the finish receipt.

## Run a local practice session

Run `make practice`. In another terminal, extract the release and launch the client.

```sh
unzip dist/ghostline-revenge-linux.zip
./ghostline-revenge-linux/ghostline-revenge -- --server http://127.0.0.1:8752
```

The practice scorer listens on loopback and issues a local practice flag. Launch the extracted executable without arguments to use the event service.

## Event service

Set `GHOSTLINE_REVENGE_FLAG` in the scorer's environment and run `make server`. The service binds to `127.0.0.1:8752`. The event HTTPS proxy should forward the three POST routes under the prefix in `src/dispatch_prefix.inc` to this port and present the certificate trusted by the client. The backend replays driving inputs, checks the recorded crossings against the submitted finish manifest, and issues the flag for a completed run.

## Organizer solve

The Godot client in `terminal/game/` renders the atlas and roads. The GDExtension in `terminal/native/` builds the shipped `libmeridian.so` with the shared native validation code in `src/routes.c` and `src/terminal.c`.

Run the organizer solver against the player archive to print the exit number and signed road name at each junction.

```sh
python3 private/static_itinerary.py dist/ghostline-revenge-linux.zip
```
