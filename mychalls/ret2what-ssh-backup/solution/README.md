# Solution — ret2what (argv)

Run inside the instance SSH shell (python3 + pwntools are installed there):

```bash
cd /app
python3 exp.py        # or: python3 exp.py /app/chall
```

## How it works

1. Start `chall` with a large `argv[1]`: `0x3000` NOPs followed by null-free shellcode (`open("/flag")`, `sendfile` to stdout, `exit`).
2. The binary prints a stack buffer address (`addr: 0x...`). The saved return address is at `buffer + 0x28`.
3. Answer `Address:` with `buffer + 0x28` and `Value:` with `buffer + 0x28 + 0x2400`. That address lands inside the argv NOP sled, slides into the shellcode, and the flag is printed.
4. `exp.py` does exactly this and drops into `pwntools` interactive mode.

Notes:

- In the container, `/app/chall` is setuid `flaguser`, so the exploited process runs with euid `flaguser` and can read `/home/flaguser/flag` (via the `/flag` symlink) even though the shell user cannot.
- The exact `+0x2400` target only needs to land somewhere in the 0x3000-byte NOP sled; the window is wide.
- Failure modes: crash on `Value:` means the sled offset or buffer offset is wrong for your binary build (re-derive from `disassembly` of `main`); no flag output but a clean exit usually means the shellcode couldn't open `/flag` (wrong euid — run the setuid `/app/chall`, not a copy).
