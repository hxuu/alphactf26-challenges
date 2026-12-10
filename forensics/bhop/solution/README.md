# Wiretap — solution

**Flag:** `Alphactf{1_h0P3_y0u_4R3_4_KZ_Pl4y3r_0r_M4yB3_Bh0P!?!?!?_Pl4yer!}`

Players join a CS 1.6 deathmatch server ("AlphaCTF", de_dust2) while capturing its UDP traffic.

| Part | Value | Where |
|---|---|---|
| 1 | `Alphactf{1_h0P3_y0u` | Spectrogram of `sound/dust2pro/welcome.wav`. Every client downloads it on connect (never played in game). In the game folder: `cstrike_downloads/sound/dust2pro/`. From the pcap: undo the netchan munge, rebuild the bz2 file stream. |
| 2 | `_4R3_4_KZ` | Plain-text out-of-band packet `FF FF FF FF 00 Second part of the flag : _4R3_4_KZ`, sent to every player every 3 s. Wireshark: `udp.srcport == 27015 && frame contains "flag"`. Also the public cvar `wiretap_part2` (A2S_RULES). |
| 3 | `_Pl4y3r_0r_M4yB3_Bh0P!?!?!?_Pl4yer!}` | Bots `admin_1`/`admin_2` chat visibly about sending the third part "on our admin channel". The line goes to every player as a hidden custom user message `AdminChat`, inside the munged netchan. Undo COM_Munge2 (key = sequence & 0xFF) and read the strings. |

Solve a capture: `python3 solve/solve_pcap.py capture.pcapng` (prints all three parts and extracts the downloaded files; render part 1 with `solve/spectrogram.py`).

**Infra:** hosted on vps1, not by Konata. Docker container `de_wiretap` from `/opt/de_wiretap/server/` (`runtime: runc`, because vps1 defaults to gVisor, which can't run the 32-bit server). UDP 27015, 32 slots, VAC off (`-insecure`) so non-Steam clients can join. Source: `solution/server/` (ReHLDS + ReGameDLL + Metamod-R + AMXX + ReUnion). Build locally with `DOCKER_BUILDKIT=0 docker build -t alphactf/de_wiretap:latest .` and ship with `docker save | ssh vps1 docker load`. Full author notes: `AUTHOR-NOTES.md`.
