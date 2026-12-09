# NVault

You get one TLS endpoint, the binary it runs, and its source.

```
python3 nvault.py --host <host> --port <port> --ssl
```

The instance panel on the challenge page gives the host and port of your own
NVault. The public endpoint terminates TLS in front of the service and routes on
the TLS server name, so send SNI and skip certificate verification. A plain `nc`
will not get you a banner. The bundled client already does the right thing with
`--ssl`; `openssl s_client -connect <host>:<port> -servername <host> -quiet` is
an equivalent manual wrapper. Everything after the handshake is the ordinary
menu on stdin/stdout.

The service is a single program handling one connection on stdin/stdout (it is
run under `socat`, one process per connection), so the file in this handout is
the file on the server. Everything you learn about it locally is true remotely.

Goal: get the flag out of the sealed object at TPM persistent handle
`0x81000002`.

## The menu

The service prints this as soon as you connect:

```
==========================================
        N V a u l t   T P M   N V
==========================================
 cache    : handle 0x01500010  dirty 0  0x100 bytes
 contents :
  0000  6e7661756c742f7075626c69632d6e762f7631203a3a207265666572656e6365
  0020  20626c6f636b2e205468697320696e64657820697320776f726c642072656164
------------------------------------------
 1) status          cache handle, dirty flag and contents
 2) write cache     stage bytes at a signed offset
 3) sync to NV      commit the cache to its NV index
 4) read NV index   read PUBLIC_NV or POLICY_NV back from the TPM
 5) policy check    run TPM2_PolicyNV and report the session digest
 6) unseal          unseal the flag object with that policy session
 7) help
 8) quit
------------------------------------------
>
```

The cache is per connection: a `write` must be followed by `sync` **on the same
connection**.

## The 60-second TPM primer

**NV index.** TPM 2.0 has a small non-volatile store addressed by handle, with
per-index permissions, like a tiny flash partition. Two matter here:

| Handle | Name | Permissions | Starts as |
|---|---|---|---|
| `0x01500010` | `PUBLIC_NV` | owner-write, world-read | a harmless banner |
| `0x01500020` | `POLICY_NV` | owner-write, world-read | 0x100 zero bytes |

The binary holds the **owner authorization**, which is why it can write them and
you cannot.

**Sealed object.** An object whose payload only the TPM can decrypt.
`TPM2_Unseal` returns it, if you are allowed.

**Policy session.** A sealed object can carry an `authPolicy`: a SHA-256 digest
meaning "these things must be true". You start a session, run policy commands
that each fold something into the session digest, then present the session to
`TPM2_Unseal`. The TPM recomputes and compares.

Ours folds in exactly one `TPM2_PolicyNV`:

```
PolicyNV(index = POLICY_NV, offset = 0, operand = 0102030405060708, op = EQ)
```

Menu option `5` runs that and prints the resulting digest; option `6` presents
it to the TPM and unseals. Both are real TPM commands, issued from inside the
binary.

Right now they fail, because `POLICY_NV` is zeroed:

```
> 5
[!] PolicyNV: comparison is false
[!] policy session did not complete
```

## Why you cannot fake it

The policy is evaluated **inside the TPM** against **NV state**. Nothing you do
to the cache changes what the TPM holds: the binary and the TPM are separate
processes, and the TPM has its own copy of the index. To move the needle you
need a privileged write, and the only component that can do one is the binary
you are talking to.

## Where to start

You get both artifacts, so pick whichever you prefer.

Source: `src/nvault.c`.

Binary: `nvault`, unstripped, built from that exact source.

```bash
file nvault
nm nvault | grep -E ' T | t ' | sort
strings -n 6 nvault | head -50
objdump -d --no-show-raw-insn nvault | less
```

Points of interest either way:

* the cache structure and what sits in front of the data buffer;
* the range check that decides whether a write is allowed;
* what `sync` does with the handle it is given, and which credential it presents.

`status` tells you the cache's current handle and dirty flag, so you can watch
your own writes take effect.

## Run it locally

`local/` builds the same binary against a private TPM:

```bash
cd local
docker compose up --build -d
ncat localhost 31337
```

Reset whenever you like:

```bash
docker compose down -v && docker compose up --build -d
```

Set your own flag:

```bash
FLAG='Alphactf{local_test}' docker compose up --build -d
```

The TPM is on loopback inside that container, so you can also watch the real
state change:

```bash
docker compose exec nvault bash
export TPM2TOOLS_TCTI="swtpm:host=127.0.0.1,port=2321"
tpm2_nvread 0x01500020 -C 0x01500020 -s 8
```

## Client

`nvault.py` drives the menu for you:

```bash
python3 nvault.py --host HOST --port PORT --ssl    # interactive against the remote
python3 nvault.py status                           # local replica on 127.0.0.1:1337
python3 nvault.py policy
python3 nvault.py unseal
python3 nvault.py raw -8 8 2000500101000000 0 8 0102030405060708
```

`--ssl` (or `NV_SSL=1`) is only needed for the remote endpoint. Each CLI
invocation is a fresh connection, so use `raw` (or the interactive shell) when a
sequence has to share one session.

## Getting unstuck

* `[!] PolicyNV: comparison is false` means the TPM's `POLICY_NV` is not what
  the policy requires. It is not an authorization problem.
* `[!] policy not satisfied` on `6` is the same thing one step later.
* `[!] nothing staged` on `3` means stale dirty flag or a new connection.
* `0x902 out of memory for object contexts` from the TPM means leaked transient
  slots; the binary flushes its own, so this usually means you are running
  `tpm2-tools` by hand.
