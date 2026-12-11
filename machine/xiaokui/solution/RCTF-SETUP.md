# Xiaokui: rCTF setup

Same flow as Overcast: rCTF's docker-instancer provider talks to the
script-instancer adapter, which runs one instance per team. Three steps.

## 1. Let rCTF reach the adapter

The adapter listens on tcp 8090, but the VM firewall does not open it yet.
Open it to the rCTF server's address only:

```bash
gcloud compute firewall-rules create xiaokui-adapter --project timekeeper-ctf-33e412 \
  --network default --direction INGRESS --action ALLOW --rules tcp:8090 \
  --target-tags xiaokui-instancer --source-ranges <RCTF_SERVER_IP>/32
```

Optional: an A record (for example `xiaokui.alphabit.club`) to 34.178.186.96.

## 2. Add a docker-instancer provider for it

| Setting | Value |
|---|---|
| `DOCKER_INSTANCER_API_URL` | `http://34.178.186.96:8090` (endpoint path `/v1/instances/`) |
| `DOCKER_INSTANCER_AUTH_TOKEN` | read it on the VM (command below), sent as `rctfAuthToken` |

```bash
gcloud compute ssh xiaokui-instancer --project timekeeper-ctf-33e412 --zone europe-west4-b \
  --command 'sudo grep ^SCRIPT_INSTANCER_AUTH_TOKEN= /opt/xiaokui-deploy/adapter.env'
```

The token is generated on the VM and kept only there; pass it privately.

## 3. Register the challenge

See [challenge.yaml](challenge.yaml). The instancer part is what rCTF must send:

- `challengeIntegrationId`: **xiaokui** (allowlisted on the adapter; any other
  value is rejected)
- `config`: `{}` (the adapter rejects caller-chosen backends)
- `expose`: one http entry titled "Log Archive". The adapter returns the real
  endpoint `http://34.178.186.96:<30100-30199>` regardless of these values.
- `timeoutMilliseconds`: 3600000 suggested (adapter maximum 7200000, extendable)
- The flag is fixed (the same for every team), in challenge.yaml. The adapter
  does not use rCTF's per-team flags.

## Capacity

`SCRIPT_INSTANCER_GLOBAL_CAPACITY` is 100 (the port pool). One instance is 4
pods plus up to 3 short Jobs; about 10 to 12 concurrent instances fit the 16 GB
VM comfortably. Lower it in `/opt/xiaokui-deploy/adapter.env` to the number you
expect, then `sudo systemctl restart xiaokui-instancer`. A new instance takes
about 25 s on the VM.

## Check after wiring

From rCTF with a test team: start the instance, open the returned URL (the
"Log Archive" dashboard), stop it, start it again. On the VM,
`sudo kubectl get ns -l ctf.io/challenge=xiaokui` shows one `xk-...` namespace
per running instance, annotated with the rCTF team id.
