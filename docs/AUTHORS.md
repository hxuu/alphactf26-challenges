# AlphaCTF Challenge Author Guide

**Goal:** write the challenge, not the infrastructure. The toolkit creates native Konata v0.0.33 configuration. You never need production SSH, GHCR write access, Kubernetes credentials, or an rCTF admin token.

## Quick start

Prerequisites are Git, Python 3.12+, Docker Engine with Compose v2 for online challenges, and access to the private challenge repo. From the repo root, [create a challenge branch](../README.md#1-create-a-challenge-branch) and [complete the deployment interview](../README.md#2-complete-the-deployment-interview) before scaffolding. Activate an existing virtual environment or create one below.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r tools/requirements.txt konata==0.0.33
python tools/challenge.py new instanced-web web/my-web
```

Edit `web/my-web/challenge.yaml`, implement the app in `challenge/`, and document a working solution in `solution/README.md`.

Use the [description skill](../.agents/skills/alphactf-challenge-description/SKILL.md) for player-facing copy. Write in active voice, skip em dashes, and use rCTF's Markdown formatting for player instructions.

```yaml
type: instanced-web
name: My Web Challenge
author: your-handle
description: Find the flag.
flag: Alphactf{replace_with_your_flag}
hidden: true
port: 8080
```

```bash
python tools/challenge.py local web/my-web  # Ctrl+C stops and removes local containers
# In a second terminal: curl -f http://127.0.0.1:8080
python tools/challenge.py render web/my-web --konata
python tools/challenge.py check --konata
git add web/my-web
git commit -m 'Add my web challenge'
```

## Submit for review

With write access, push your challenge branch with `git push -u origin HEAD` and open a PR against `main`. With read-only access, export the commits on your challenge branch.

```bash
git format-patch --stdout origin/main..HEAD > ../my-web.patch
```

Send the patch privately to a maintainer because it may contain flags and solution files. The maintainer applies it with `git am` on a review branch, pushes the branch, and opens the PR. Approved merges to `main` trigger deployment.

## Choose your template

| Template | When to use | Example path | Default port |
|---|---|---|---|
| static | No container, no handout needed | misc/welcome | — |
| attachments | Offline crypto, reversing, forensics or games | crypto/puzzle | — |
| instanced-web | One web service per team | web/my-web | 8080 |
| instanced-web-multi | One web app and an internal backend per team | web/my-api | 8080 + 8081 |
| instanced-pwn | One TCP service per team | pwn/my-pwn | 1337 |
| shared-web | One common web application | web/shared-app | 8080 |
| shared-pwn | One common TCP service | pwn/shared-app | 1337 |
| shared-udp | One UDP game server | game/my-game | 27015 (or assigned) |
| shared-web-bot | Shared HTTPS app + Chrome handler | web/my-bot | 8080 |

Use the real category in your path; the toolkit infers it. Names and descriptions are independent of the slug. Keep `category/slug` lowercase, use hyphens, combined length ≤40. Do not rename an already-deployed challenge. For blockchain, contact the blockchain maintainer. Firefox, per-team browser bots, raw TCP and per-team UDP remain deferred.

## Files and responsibilities

```text
web/my-web/
  challenge.yaml    # your short author config
  kona.yaml         # generated; commit, do not edit manually
  challenge/        # private build context, Dockerfile + app
  dist/             # optional player handouts only
  solution/         # private reproducible solution
  flag.txt          # optional private flag file, outside build context
  admin-bot.ts      # only for shared-web-bot; public handler source
  sidecar/          # only for instanced-web-multi
```

- Source files must listen on the configured `PORT` (default in Dockerfile) and bind `0.0.0.0`; use nonroot UID/GID 10001. The server receives `FLAG` at runtime. Avoid writing outside `/tmp`; if additional persistent storage or permissions are required, contact infra. Never publish the real flag accidentally.
- Put only deliberately distributed files in `dist/`, explicitly listed in the config. Keep private solutions, real flag files, keys, tokens and private test data outside `dist/`. Inspect nested archives and binary contents; the toolkit only checks for literal flags in small individual files, not all leaks.
- `solution/README.md` must explain how to solve it from a fresh deployment. Add a solve script and dependencies where practical. Include expected outcomes and failure cases.
- For multi-container Web, `sidecar/` builds a second image; its port defaults to 8081. Use `BACKEND_URL` (localhost), not a public endpoint. Only the app is exposed. No Redis, database or external service is automatically provisioned. This template is not yet cluster-verified.

## Optional metadata

```yaml
tags: [easy, web]
points: {initial: 500, minimum: 100}
eligible_for_tiebreaks: true
# Either inline flag OR flag_file: flag.txt
attachments:
  - dist/readme.txt
precompressed:
  - dist/bundle.zip
```

The named paths must be actual regular files. `attachments` are packaged by Konata; `precompressed` archives are uploaded as-is. Create `dist/` yourself if your starter lacks it. For file-backed flags replace `flag:` with `flag_file: flag.txt`; the file is private. Online flags are still included in the generated runtime configuration. Do not use the flag as a deployment credential.

Online options:

```yaml
profile: standard
# small | standard | large
# env: {MODE: 'test'}  # string values only; never credentials
# timeout_minutes: 30  # instance only
# replicas: 1         # shared only, max 3; UDP must be 1
```

Use either a profile or explicit `resources`, not both. `FLAG`, `PORT` and `BACKEND_URL` are toolkit-managed. Ask infra before increasing limits; only the small/standard/large ranges are supported by the simple interface. Specialized workloads (e.g., nsjail, multiple public ports, custom permissions, database volumes, dynamic flag providers, custom Jinja, build exports) use a reviewed native Konata config instead. Do not remove protections to make a challenge work.

## Local testing

```bash
python tools/challenge.py local web/my-web
# or inspect the generated Compose config (no real FLAG injected):
python tools/challenge.py local-config web/my-web
```

Local commands do not access rCTF, GHCR or K3s. The Docker build can pull base images and packages from the internet. Local ports bind to loopback only, runtime flag is `Alphactf{local_test}`. Local Compose approximates runtime restrictions, not Kubernetes network policies or TLS. Use the intended solver as well as a smoke test.

- Web: `curl -f http://127.0.0.1:8080` (multi-container returns the internal backend page).
- Pwn: `nc 127.0.0.1 1337` (production adds TLS at Traefik, not in the app).
- UDP: use `nc -u 127.0.0.1 27015` or your client. Local testing does not require an assigned public port.
- Static: run the solution offline, verify the actual handout and flag.
- Bot: local Web testing works as usual; the Chrome worker/handler integration must be tested on the controlled infrastructure by a maintainer. The source contains a fixed approved host. Do not hardcode a flag or secret; use `ctx.job.flag` only if needed. Never allow arbitrary URLs or log flags. Handler source is publicly accessible when published.

## Production connections (maintainer testing)

| Type | Connection |
|---|---|
| Shared HTTPS | `https://<category>-<slug>.challs.alphabit.club:9092` |
| Shared TCP-SSL | `ncat --ssl <category>-<slug>.challs.alphabit.club 9305` |
| Instanced | Exact rCTF-generated host and public port |
| UDP | Allocated OpenScaler external UDP port (ask infra) |

UDP requires a maintainer allocation in `tools/infra.yaml` before render. Do not guess a port. The existing UDP test might still occupy 27015. Keep `port` equal to the allocated internal port. The public port is rendered into the description automatically.

## Visibility and release

`hidden: true` is default. It hides metadata, **not the shared service's public URL**. Never use a real sensitive flag in an unrestricted pre-release shared deployment. Use harmless staging/test flags until infra sets up network-level release gating. Native `releaseTime` is metadata scheduling; the toolkit allows a quoted `release_time` with timezone and `hidden: false` for static/instanced challenges only. Verify in staging first. Infra owns release decisions.

## Before opening the PR

- [ ] Challenge is solvable, tested with a clean environment, and solution included.
- [ ] Handouts and archives have no unintended secrets; test with a dummy flag locally.
- [ ] Resource limits, ports, protocol and hidden state reviewed.
- [ ] Both `challenge.yaml` and generated `kona.yaml` committed and current.
- [ ] No production credentials, kubeconfigs, private keys or real flags in bot source.

If metadata changes, rerun `render`. Source-only edits do not require regeneration unless changing config or files enumerated in it. If CI complains about stale config, regenerate and commit. For help report the challenge path and redacted logs.

## Choose the exposure independently of the application

For every Web template the default is `https` (HTTP reverse proxy, public port 9092). For a Web application that must process its own HTTP headers or protocol bytes, the same template accepts one optional setting:

```yaml
exposure: tcp-ssl
```

The public port becomes 9305. TLS terminates at Traefik; the application still listens on its usual plaintext port. TLS SNI selects the instance, while HTTP Host or HTTP/2 :authority is interpreted by the backend. The public endpoint requires TLS and correct SNI. For HTTP/2, check ALPN and test the complete client exchange. TLS passthrough, raw plaintext public TCP, original client IP and original TLS handshake are not provided by this mode. The rCTF UI may display a TCP-SSL connection command for instances; use the displayed hostname/port with an HTTPS client for HTTP workloads. Shared Web endpoints are rendered as HTTPS links. For a shared-web-bot using this option, update the handler's target URL to port 9305 as well.

Local tests still use plaintext loopback. Production routing must be validated on the live cluster; a normal TCP service test does not prove every HTTP behavior. Do not modify global Traefik settings. Keep normal Web applications on the default exposure.

If an application needs additional pods, multiple public endpoints, or custom storage, use native Konata after review (see `docs/NATIVE.md`). No additional challenge-type template is needed.
