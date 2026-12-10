# Solution — autopwn

```bash
python3 solve.py <instance-host>   # production, via ncat --ssl :9305
python3 solve.py --local           # against a local 127.0.0.1:1337 service
```

Requires `ncat` and `pwntools` on the solver machine.

## How it works

The server plays 0x100 rounds. Each round it generates a fresh binary
from `chall.s` with a randomized buffer size, canary, and NOP padding
before `win`, sends it base64-encoded between `ELFSTART`/`ELFEND`
marker lines, reads back a base64 payload,
executes it, and continues only while the output contains `correct`.

`solve.py` automates that loop. Per round it recovers from the received
binary (symbols and constants are all present in the generated ELF):

- `win` address — ELF symbol `win`
- buffer size — `sub rsp, BUF_SIZE + 16` at the top of `vuln`
- canary — `movabs rax, CANARY` in `vuln` (both from `ELF.disasm`)

and replies with:

```python
b"A" * buffer_size + p64(canary) + b"B" * 8 + p64(win)
```

i.e. fill the buffer, replay the canary so the stack check passes,
overwrite saved RIP with `win`, which prints `correct`. After round
0x100 the server sends the flag, which the script prints.

Failure modes: a `WRONG!` round ends the session immediately — check the
three recovered values against `objdump -d`/`nm` of that round's binary
(the canary regex must match the first `movabs` in `vuln`, the buffer
size is the `sub rsp` immediate minus 16). Connection drops mid-round
usually mean the payload length was wrong and smashed the canary slot.
The script itself uses pwntools (`remote` locally, an `ncat --ssl`
process tube in production) and `ELF` for the per-round analysis.
