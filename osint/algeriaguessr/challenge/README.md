# AlgeriaGuessr source

Live synchronized Free-For-All Algerian OSINT game.

- `backend/` — Go API, WebSocket actor, PostgreSQL ledger, media pipeline
- `frontend/` — React/Vite player, venue stage, author portal and admin console
- `scripts/fetch-assets.sh` — self-hosted Algeria PMTiles and map glyphs
- `Dockerfile` — app image with the built SPA and map assets
- `DEPLOYMENT.md` — environment and operational contract

The deployment topology, secrets and local test instructions live one level up
in `kona.yaml` and `solution/README.md`.
