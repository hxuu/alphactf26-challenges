# Cite 6 Resto — solution

## Topology

The instance is one pod per team. All containers share the pod network and
talk over `127.0.0.1`:

| Container | Listens | Role |
| --- | --- | --- |
| `app` | `8000` | reservation Flask app and the dashboard bot poller |
| `nginx` | `8080` | HTTP/1.1 front end, cache, `/internal/` block |
| `edge` | `8081` | HTTP/2 to HTTP/1.1 edge proxy (public TCP-SSL) |
| `staff` | `8002` | staff portal, legacy status page, bot login (public HTTPS) |

rCTF exposes the edge as `tcp-ssl` (Traefik terminates TLS, the pod sees h2)
and the staff portal as `https` on the normal websecure port. The two public
hostnames are the per-instance endpoints shown by rCTF.

`FLAG` is read from the pod annotation `rctf.osec.io/flag` into the staff
container. It is not in any image, build context, handout or log line.

## Stage 1 — steal the dashboard bot session

The reservation portal is HTTP/2. The edge proxy is deliberately built with
`FIX_DESYNC=0`: it forwards the client's `content-length` header but still
writes whatever body arrived in DATA frames. The edge keeps one shared
upstream connection to nginx, serialized by a mutex.

1. The attacker sends a request with `content-length: 0` and a body containing
   the start of a second HTTP/1.1 request:

   ```text
   GET /fr/api/me HTTP/1.1
   X-Toss:
   ```

   The space after `X-Toss:` is part of the smuggled prefix. nginx consumes
   the first request, sees no body, and keeps the trailing bytes as a
   pipelined request prefix.

2. The dashboard bot polls `/dashboard` every five seconds through the same
   edge and upstream connection. Its bytes complete the smuggled request, so
   nginx serves `/fr/api/me` with the bot's `session` cookie.
3. nginx caches `/fr/` responses for 60 seconds under
   `$scheme$proxy_host$request_uri`. The attacker then requests
   `/fr/api/me` and reads the cached JSON:

   ```json
   {"role":"admin","token":"<bot token>","user":"resto-bot"}
   ```

That `token` is the stage-1 bot token and also the stage-2 support token. The
solver retries the queue-and-wait cycle if the bot poll happened between the
two requests.

## Stage 2 — support ticket, XSS, cookie toss, vault

1. `GET /portal` issues the attacker a guest `sid` cookie. `POST /portal` with
   the stage-1 token shows the support console.
2. `POST /tickets` creates a ticket whose `url` is a same-origin path:

   ```text
   /status/?msg=<script>document.cookie='sid=<attacker sid>;path=/'</script>
   ```

   Relative ticket URLs are allowed; absolute URLs must match
   `ALLOWED_URL_SUFFIXES`.
3. The player submits the ticket ID to the rCTF admin bot from the challenge
   page. The bot opens `https://<staff-host>/tickets/<id>`; the staff app
   redirects to the stored status URL.
4. The status page renders `msg` with `|safe`, so the script runs on the staff
   origin and overwrites the bot's cookie with the attacker's `sid`.
5. The bot then calls `POST /bot/login` with the team flag. The endpoint adopts
   the `sid` already in the browser and upgrades that session to
   `admin`. The session ID is not rotated, so the attacker's original cookie
   becomes the admin session.
6. The attacker requests `/vault` with the same cookie and receives the flag.

The staff cookie is intentionally `httponly=False` and host-only
(`COOKIE_DOMAIN` is unset, which the staff app treats as empty), so the status
page can read and rewrite it. No cookie is ever set for
`.challs.alphabit.club`.

## The admin bot

The original author shipped a Playwright worker inside the pod. This deployment
uses the platform rCTF admin bot instead; the handler is the `adminBot.code`
block in `kona.yaml`. It takes a single input, `ticket`, validated as digits,
finds the `Staff Portal` endpoint from `ctx.job.instancerInstances`, visits the
ticket redirect, and posts `ctx.job.flags[0].flag` to `/bot/login`.

The flag is used only as the bot's login secret. The handler never logs it and
never places it in a URL. `/bot/login` compares it with
`hmac.compare_digest` and returns only `{"ok":true,"role":"admin"}`.

## Local reproduction

```sh
cd solution
docker compose up -d --build
python3 solve.py --portal http://127.0.0.1:8081 \
    --staff http://127.0.0.1:8002 --local-flag 'Alphactf{local_test}'
docker compose down -v
```

Expected final line:

```text
[+] flag: Alphactf{local_test}
```

The local compose puts every service in the host network namespace, which
matches the single-pod `127.0.0.1` topology. The local flag path skips the
rCTF bot and calls `/bot/login` directly with the test flag. To exercise the
reflected XSS in a real browser, run the optional Playwright check (the image
is test-only, not part of the deployment):

```sh
docker run --rm --network host \
  -v "$PWD/browser_check.py:/browser_check.py:ro" --entrypoint python \
  mcr.microsoft.com/playwright/python:v1.52.0-noble /browser_check.py
```

## Deployed reproduction

Start the instance from rCTF, then run:

```sh
python3 solve.py \
  --portal https://<reservation-portal>:9305 \
  --staff https://<staff-portal>:9092 \
  --rctf https://ctf.alphabit.club --token "$RCTF_TOKEN" \
  --challenge web_cite-6-resto
```

The solver submits the admin bot job through the rCTF integrations API and
polls until the job finishes. With the rCTF panel the equivalent manual step is:
open the challenge, enter the ticket ID in the admin bot input, submit, and wait
for the job log.

## Notes for reviewers

- `FIX_DESYNC=0` is the vulnerability, not a misconfiguration. Flipping it to
  `1` patches stage 1.
- The stage-1 dashboard bot is a process in the `app` container, not a browser
  worker. It is the victim whose cached session is stolen; the rCTF admin bot
  only handles stage 2.
- The staff portal and the status page share an origin so the cookie toss works
  without setting a cookie on the platform's parent domain. The ticket URL is
  stored as a relative path. This same-origin adaptation replaces the author's
  cross-subdomain `.cite6.internal` cookie toss, which the platform cookie rule
  prohibits.
- Traefik terminates the public TLS connection and forwards plaintext bytes.
  Its default TLS ALPN list is `h2, http/1.1, acme-tls/1`, so an HTTP/2 client
  negotiates `h2` at the edge and the pod receives the h2 stream. Verify ALPN
  on the first live deploy; the local checks do not emulate Traefik TLS.
- The `sid` is not rotated and `httponly=False` is intentional. Do not change
  them without changing the solution.
- The `adminBot` handler uses the team flag from the job metadata. If the
  challenge ever moves to dynamic per-team flags, the annotation and the job
  flag stay in sync through rCTF's flag provider.
