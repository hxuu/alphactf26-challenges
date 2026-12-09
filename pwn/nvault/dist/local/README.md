# Your local instance

Runs the exact binary from this handout against a private TPM in a container, so
you can poke it as much as you like. Nothing here is connected to the remote.

```bash
docker compose up -d
docker compose logs -f          # watch provisioning
```

Then talk to `localhost:31337`. If something else already holds that port, pick
another one: `NV_PORT=31338 docker compose up -d`.

```bash
nc localhost 31337
```

The remote endpoint is TLS. Locally there is no TLS, so wrap your own client
only when you aim it at the instance from the panel.

Set your own flag:

```bash
FLAG='flag{my_local_test}' docker compose up --build -d
```

Reset back to a pristine TPM (new owner authorization, NV indices zeroed,
flag re-sealed):

```bash
docker compose down -v && docker compose up --build -d
```

## Poking the TPM directly

The TPM is only on loopback inside the container, but if you want to watch the
real NV state change you can use the `tpm2-tools` installed in the image:

```bash
docker compose exec nvault bash
export TPM2TOOLS_TCTI="swtpm:host=127.0.0.1,port=2321"
tpm2_nvread 0x01500020 -C 0x01500020 -s 8     # the index the policy cares about
tpm2_nvreadpublic
tpm2_readpublic -c 0x81000002
```

That is the fastest way to see the difference between what the menu reports and
what the TPM actually holds.

## What is inside

| Path | What |
|---|---|
| `nvault` | the challenge binary (same build as the remote service) |
| `local/Dockerfile` | swtpm + tpm2-tools + socat + the binary |
| `local/entrypoint.sh` | starts swtpm, provisions once, serves the menu under socat |
| `local/provision.sh` | creates the NV indices and seals the flag |

The owner authorization is generated at provisioning time and lives only inside
the container's volume at `/var/lib/nvault/owner.auth`. The flag is shredded
after it is sealed.
