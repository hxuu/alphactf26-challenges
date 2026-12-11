# de_wiretap: AlphaCTF network forensics (CS 1.6 / GoldSrc)

**Flag:** `Alphactf{1_h0P3_y0u_4R3_4_KZ_Pl4y3r_0r_M4yB3_Bh0P!?!?!?_Pl4yer!}`

| Part | Value | Where | How to solve it |
|---|---|---|---|
| 1 | `Alphactf{1_h0P3_y0u` | Spectrogram of `sound/dust2pro/welcome.wav`, which every client downloads (it is never played in game; the "Downloading sound/dust2pro/welcome.wav" line on connect is the hint), next to 3 decoy files (`round_start.wav`, `round_end.wav`, `gfx/dust2pro/logo.bmp`) | Players with the game find it in `cstrike_downloads/sound/dust2pro/`. From the pcap: undo the netchan munge, reassemble file stream 1 (fragment headers), strip the `filename\0bz2\0size` header, bunzip2, then view the spectrogram. |
| 2 | `_4R3_4_KZ` | A plain-text **out-of-band packet** (`FF FF FF FF 00 Second part of the flag : _4R3_4_KZ`) sent to every connected player every 3 s, plus the public cvar `wiretap_part2` | Connect with Wireshark running: filter `udp.srcport == 27015 && frame contains "flag"`. The game ignores the packet, so it never shows in game. Backup route: an A2S_RULES query. |
| 3 | `_Pl4y3r_0r_M4yB3_Bh0P!?!?!?_Pl4yer!}` | A "private admin chat": the fake clients `admin_1` and `admin_2` (visible on the scoreboard) talk in the normal, visible chat about passing the third part over their "admin channel". That one line is sent by the Metamod plugin (AMXX refuses unregistered message ids) to every player as the custom user message `AdminChat` (byte sender, string name, string text); the CS client has no handler for it, so it never appears on screen | Undo the munge on server packets and read the strings: `admin_2` ... `Third part of the flag : _Pl4y3r_0r_M4yB3_Bh0P!?!?!?_Pl4yer!}`. |

No hints are sent by the server.

## Layout
```
server/   Dockerfile (HLDS steam_legacy + ReHLDS 3.15 + Metamod-R 1.3 + AMXX 1.10 + ReUnion 0.2 for non-Steam clients + ReGameDLL 5.30 for deathmatch; server name "AlphaCTF", 32 slots), docker-compose.yml,
          mmplugin/wiretap_oob.cpp (Metamod plugin: part 2 out-of-band leak via ReHLDS NET_SendPacket),
          plugin/wiretap.sma (AMXX: part 1 files, part 3 admin bots + chat, rules cvar), config/, files/ (the 4 downloads). Keep both sources private.
build/    make_part1_wav.py (part-1 wav), make_decoys.py (decoy files)
solve/    solve_part2_rules.py (A2S_RULES), solve_pcap.py (unmunge + all 3 parts), spectrogram.py
captures/ local test captures
```

## Run locally (WSL)
```bash
cd server && docker compose up -d --build
python3 ../solve/solve_part2_rules.py <WSL-IP>            # get the IP with: ip -4 addr show eth0
```
From Windows, open the CS 1.6 console and type `connect <WSL-IP>:27015`. The WSL IP changes after a reboot.

**Retesting part 1:** the client downloads the wav only once. Delete
`...\Steam\steamapps\common\Half-Life\cstrike_downloads\sound\dust2pro\` before reconnecting.

## Things that must stay this way
- **No `-nomaster`.** With the current `steamclient.so`, the server then stops answering every A2S query, which breaks the A2S_RULES route to part 2.
- **HLDS from the `steam_legacy` branch.** The current HLDS build ships a `libsteam_api.so` that ReHLDS can't load ("undefined symbol: SteamGameServer_Init").
- Part 2 is sent through the engine's own socket (ReHLDS `NET_SendPacket`), so it leaves from port 27015 and passes players' NAT. AMXX's sockets module would send from a random port, which home routers drop.
- `sv_downloadurl ""`, so files only travel through the munged UDP channel (no HTTP shortcut in Wireshark). `sv_filetransfercompression 1` adds the bz2 layer.

## Deploying for the event
- Change `+sv_lan 1` to `+sv_lan 0` in `docker-compose.yml`, so Steam-authenticated players can connect over the internet.
- rcon is disabled (empty `rcon_password`), uploads are off, and the container runs as an unprivileged user with all capabilities dropped and a memory limit.
- Give players the server's IP:port and the pcap (`dist/`) for those without the game.

## Description for players (draft)
> Our community CS 1.6 server was compromised. The attacker installed something that sends
> data to every player who joins. We captured a session from one player's machine.
> Find out what they were leaking.
>
> Server: `<ip>:27015`. Attachment: `de_wiretap.pcapng`
