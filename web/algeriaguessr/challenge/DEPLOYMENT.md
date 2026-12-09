# Runtime contract

The app is a single Go binary plus built static assets.

## Services

- `app` listens on `PORT` (8080) and serves the SPA, REST API, WebSocket,
  `/tiles/algeria.pmtiles`, and map glyphs.
- PostgreSQL 16+ is external to the app. The deployment uses the custom
  non-root image in `../db`.
- Uploaded media is stored under `DATA_DIR` (`/data`). The database and media
  directory are persistent volumes.

## Required environment

| Variable | Purpose |
|---|---|
| `PLATFORM_MODE` | `rctf2` in production, `local` for development |
| `PUBLIC_ORIGIN` | Exact browser origin, including `:9092` |
| `ALLOWED_ORIGINS` | Exact WebSocket origin |
| `TRUST_PROXY_HOPS` | `1` behind Traefik |
| `DATABASE_URL` | PostgreSQL DSN |
| `DATA_DIR` | Persistent media directory |
| `FRONTEND_DIR` | Built SPA directory |
| `TILES_PATH` | Algeria PMTiles path |
| `GLYPHS_DIR` | Map glyph directory |
| `FLAG` | Static challenge flag |
| `ADMIN_TOKEN` | Organizer console login |
| `AUTHOR_UPLOAD_TOKEN` | `/contribute` login |
| `STAGE_DISPLAY_TOKEN` | `/stage` login |
| `IMAGE_SIGNING_SECRET` | Signed media URLs |
| `SESSION_SECRET` | Signed HttpOnly session cookies |
| `RCTF_BASE_URL` | rCTF origin |
| `RCTF_VERIFY_PATH` | `/api/v2/auth/verify` |
| `RCTF_PROFILE_PATH` | `/api/v2/users/me` |

The rCTF adapter exchanges a team token for an auth token and reads the team
identity from the profile endpoint. No hostname or credential is compiled into
the app.

## Flag

`GET /api/flag` is team-scoped. It returns `403 flag_locked` until the team has
a settled `session_score` ledger row, then returns the configured flag. The
session summary shows the flag in a copyable card. The flag is on the Private
`kona.yaml` secret and in `challenges[0].flags.rctf`; keep them identical.

## Volumes

- `/data` — raw, served and thumbnail images.
- PostgreSQL data — the `algeriaguessr-db` PVC in `kona.yaml`.

Back up both before the event and between sessions. Losing the database loses
the points ledger and session state; losing media loses authored photos.
