# Solution — ret2shellcode

```bash
python3 solve.py <instance-host>   # production, via ncat --ssl :9305
python3 solve.py --local           # against a local 127.0.0.1:1337 service
```

## How it works

1. The binary `mmap`s a 4096-byte RWX page and prints its (leaked) address.
2. Send a 4-byte little-endian shellcode length, then the shellcode itself (`open("/flag")`, `sendfile` to stdout, `exit`). It lands on the RWX page.
3. At the `data:` prompt, send the overflow: 72 bytes of padding (64-byte buffer + saved RBP) followed by the leaked page address as saved RIP.
4. The read into the buffer is capped at 80 bytes — exactly through the return address — so this single overwrite is the whole exploit. `vuln` returns into the page and the shellcode runs.

`solve.py` performs the protocol above and prints the flag.

Failure modes: a crash after `data:` usually means the return offset (72) or the leaked address was mis-parsed; nothing happening after the overflow means the page wasn't executable (rebuild/redeploy with the RWX `mmap` intact) or the shellcode length prefix was sent in a coalesced write the server's first `read_exact` didn't split correctly — send length and shellcode as separate writes, as the solver does.
