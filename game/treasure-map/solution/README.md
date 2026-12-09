# Treasure Map / Solution

## Overview

A CS 1.6 location and reversing challenge. Players connect to a game server, find a hidden AMX Mod X plugin among the files their client downloads, decompile it, decode the target spot and conditions, then stand on the spot with the right loadout and type `/sc` to get the flag.

The game server runs on the author's own VPS, not on the AlphaCTF cluster. This directory only defines the rCTF entry. The flag in `../flag.txt` must match the `FLAG` value the VPS server is started with.

## Step 1: Find the plugin

When connecting, the client downloads `resource/null.res`. It is not a resource list but a compiled AMX Mod X plugin (magic bytes `\x00\x00\x03\xF1`). Rename it to `.amxx`.

## Step 2: Decompile

Use Lysis (github.com/peace-maker/lysis-java) or any AMXX decompiler:

    java -jar lysis.jar null.res

The decompiled output reveals:
- `_c(id)` is the check function
- Conditions: alive, team 1 (Terrorist), weapon 26 (Deagle), money 150
- XOR-encoded coordinates: `_q0 ^ 0x1F3A`, `_q1 ^ 0x1F3A`, `_q2 ^ 0x1F3A`
- XOR-encoded yaw: `(_r ^ 0x2C55) / 7 - 180.0`
- Tolerance: distance <= 48 units, height <= 40, yaw <= 15 degrees

## Step 3: Decode

    _q0 = -6492, _q1 = 5833, _q2 = 8094
    K1 = 0x1F3A = 7994

    X = -6492 ^ 7994 = -534
    Y = 5833 ^ 7994 = 2163
    Z = 8094 ^ 7994 = 164

    _r = 11816, K2 = 0x2C55 = 11349
    yaw_raw = 11816 ^ 11349 = 981
    yaw = 981 / 7 - 180.0 = 140.14 - 180.0 = -39.86 degrees

## Step 4: Execute

1. Join the Terrorist team
2. Buy a Deagle and spend money down to exactly $150
3. Move to X:-534 Y:2163 Z:~164 (use `/where` to check)
4. Face yaw ~-40 degrees
5. Type `/sc` in chat

The flag prints in the console.

## Notes

- `/where` is provided by the loader plugin (not downloaded) to help navigation. The server advertises it every 10 seconds.
- 2 second cooldown between `/sc` attempts.
- The check plugin reads the flag from cvar `_sm_v`, set at runtime. The flag is not in the plugin binary or source.
- `src/spotcheck.sma` is the readable source, `src/sm.sma` the obfuscated build source, `src/loader.sma` the `/where` helper.
