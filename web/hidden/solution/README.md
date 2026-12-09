# Hidden — solution

## Topology

The deployed instance is one pod per team with two containers, both on the
pod's loopback network:

| Pod | Container | Listens | Role |
| --- | --- | --- | --- |
| `notes-nginx-app` | `app` | `8080` | nginx front end + Flask notes app on `127.0.0.1:5000` |
| `php-app` | `php` | `8081` | PHP built-in server, `allow_url_include=On` |

The note store is an `emptyDir` mounted at `/app/notes`. The flag is written at
startup by the PHP container's entrypoint from the `FLAG` environment variable
to `/flag/flag.txt`. The flag never exists in an image.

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
   - the PHP upstream `http://php-app:8081`.
3. **Discover the notes host.** The same LFI reads `/etc/hosts`. The instance
   operator writes host aliases for every pod, so the PHP container can reach
   the notes pod as `notes-nginx-app`.
4. **Bypass the vhost allowlist.** Request the public endpoint with
   `Host: php.localhost` and `X-Forwarded-For: 127.0.0.1`. nginx trusts the
   forwarded header and rewrites `$remote_addr` to `127.0.0.1`, which satisfies
   `allow 127.0.0.1;`.
5. **LFI becomes RFI.** `index.php` applies a blacklist only to the `page`
   parameter and then calls `include $page`. With `allow_url_include=On`,
   include `http://notes-nginx-app:8080/note?note_id=<uuid>&format=raw`. PHP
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
ports. The deployed endpoint is `https://<instance-host>:9305`; `solve.py`
accepts it directly and disables certificate verification because the platform
TLS certificate is issued for the public challenge hostname.

## Notes for reviewers

- `php-app` is a separate pod so the `/etc/hosts` reconnaissance step and the
  original RFI hostname survive. The operator's intra-namespace network policy
  allows pod-to-pod traffic; `egress: false` only blocks external egress.
- The flag is injected from the pod annotation `rctf.osec.io/flag` into the PHP
  container. `kona.yaml` keeps the real value in the private repository, outside
  both build contexts.
- The PHP container runs the built-in server instead of Apache to keep the
  image small and run as UID 10001. The application code and the include
  behaviour are unchanged.
