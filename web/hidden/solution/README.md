# Hidden — solution

## Topology

The deployed instance is two pods per team. The `notes-nginx-app` pod holds the
public edge and the nginx/Flask container; the `php-app` pod holds the PHP
backend. Containers in a pod share its network namespace, so they reach each
other over `127.0.0.1`.

| Pod | Container | Listens | Role |
| --- | --- | --- | --- |
| `notes-nginx-app` | `edge` | `8080` | h2c/HTTP1.1 edge proxy (public TCP-SSL) |
| `notes-nginx-app` | `app` | `80` | nginx front end; Flask notes app on `127.0.0.1:5000` |
| `php-app` | `php` | `80` | PHP built-in server, `allow_url_include=On` |

The `notes-nginx-app` default vhost is the Flask notes app. A player who opens
the instance lands there; the PHP app is reachable only with an explicit
`Host: php.localhost` request that also satisfies the forwarded-address check.
Traefik negotiates ALPN, so the edge accepts HTTP/2 cleartext (h2c) as well as
plain HTTP/1.1 and forwards the original `Host` and `X-Forwarded-For` headers
to nginx.

The note store is an `emptyDir` mounted at `/app/notes`. The flag is written at
startup by the PHP container's entrypoint from the `FLAG` environment variable
to `/flag/flag_09876544567890`. The flag never exists in an image. No
attachment is published for this challenge.

rCTF exposes the `notes-nginx-app` pod as `tcp-ssl`: Traefik terminates TLS
with SNI `hidden.<domain>` and forwards the decrypted HTTP byte stream to port
`8080`. Players send ordinary HTTP requests inside that TLS connection.

## Chain

1. **Plant a PHP payload as a note.** `POST /create` stores arbitrary content.
   `GET /note?note_id=<uuid>&format=raw` returns it as `text/plain`, so PHP will
   not escape it.
2. **LFI in the notes app.** `note_id` is joined to `notes/` with
   `os.path.join`, which accepts an absolute path. Read
   `/etc/nginx/nginx.conf` and find:
   - the internal `php.localhost` vhost,
   - `set_real_ip_from 0.0.0.0/0; real_ip_header X-Forwarded-For;`,
   - the PHP upstream `http://php-app:80`.
3. **Discover the notes host.** The same LFI reads `/etc/hosts`. The instance
   operator writes host aliases for every pod, so the PHP container can reach
   the notes pod as `notes-nginx-app`.
4. **Bypass the vhost allowlist.** Request the public endpoint with
   `Host: php.localhost` and `X-Forwarded-For: 127.0.0.1`. nginx trusts the
   forwarded header and rewrites `$remote_addr` to `127.0.0.1`, which satisfies
   `allow 127.0.0.1;`.
5. **LFI becomes RFI.** `index.php` applies a blacklist only to the `page`
   parameter and then calls `include $page`. With `allow_url_include=On`,
   include `http://notes-nginx-app/note?note_id=<uuid>&format=raw`. PHP
   fetches the raw note, executes the payload, and prints the flag.

The blacklist blocks `.txt`, `php`, `file`, `filter`, `..`, `%`, and similar
tokens, so the intended route is the raw note URL, not the flag file directly.

## Local reproduction

```sh
cd solution
docker compose up -d --build
python3 solve.py http://127.0.0.1:18080
docker compose down -v
```

The local compose publishes the notes front end on loopback port `18080` to
avoid clashing with other local services.

The local compose uses `Alphactf{local_test}`, so the final line is:

```text
[+] flag: Alphactf{local_test}
```

The deployed instance returns the registered flag from `kona.yaml`, injected by
the platform at runtime. The flag is not copied into the solution artifacts.

The local compose reproduces the two-pod topology with the same hostnames and
ports. The deployed endpoint is `https://<instance-host>:9305`, the `tcp_port`
from the root `kona.yaml`. Keep the port in the URL: `https://<host>` alone
would try 443. `solve.py` accepts the full URL and disables certificate
verification because the platform TLS certificate is issued for the public
challenge hostname.

## Notes for reviewers

- `notes-nginx-app` has an `edge` container because Traefik's TCP-SSL router
  terminates TLS with ALPN and can hand the backend HTTP/2 cleartext. nginx
  only speaks HTTP/1.1, so the edge exposes h2c and HTTP/1.1 on port `8080` and
  forwards to nginx on the pod IP at `80`. It preserves the player's `Host`
  and `X-Forwarded-For` verbatim. The non-loopback hop keeps the php.localhost
  allowlist dependent on the spoofed `X-Forwarded-For`, so the vhost bypass and
  rate limiting behave as before.
- `php-app` is a separate pod so the `/etc/hosts` reconnaissance step and the
  original RFI hostname survive. The operator's intra-namespace network policy
  allows pod-to-pod traffic; `egress: false` only blocks external egress.
- Both nginx and the PHP server listen on `80`, matching the author's compose.
  The containers still run as UID 10001: the pod network namespace sets
  `net.ipv4.ip_unprivileged_port_start=0`, so binding 80 needs no capability
  and `capabilities.drop: [ALL]` stays intact. The `notes-nginx-app` Service
  publishes `80` (nginx) and `8080` (edge); the public route still targets
  8080.
- The flag is injected from the pod annotation `rctf.osec.io/flag` into the PHP
  container and written to `/flag/flag_09876544567890`. `kona.yaml` keeps the
  real value in the private repository, outside both build contexts.
- The PHP container runs the built-in server instead of Apache to keep the
  image small and run as UID 10001. The application code and the include
  behaviour are unchanged.
