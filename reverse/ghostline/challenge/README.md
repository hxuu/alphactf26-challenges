# Build Ghostline

Run `make release` on Linux x86-64 with a C/C++ toolchain, CMake, GNU Make, Python 3, Godot 4.5.1 and its Linux release template installed. The first native build downloads the pinned godot-cpp source. Override `GODOT` and `GODOT_TEMPLATE` if the engine or template is in a different location. The output is `dist/ghostline-terminal-linux.zip` under this directory.

Run `make test` to exercise the release against an isolated scorer. The test checks every exit and drives a complete itinerary, including a failed sector, a retry and the finish receipt.

For manual practice, run `make practice`. In a second terminal, open the extracted game with `./ghostline -- --server http://127.0.0.1:8749`. Practice issues a fresh practice flag. The event process reads `GHOSTLINE_FLAG` from its environment and serves the same protocol with `make server`. Both listen on loopback by default. The event HTTPS reverse proxy provides the certificate trusted by the distributed client.
