#!/bin/bash
# Populate dist/ with the player handout tree.
#
#   ./make-handout.sh
#
# Konata packs everything listed in `attachments.files` into a single archive
# for the challenge page (pwn_nvault.tar.gz, wrapped in one directory), so
# dist/ holds the actual tree players receive:
#
#   nvault                 the deployed broker binary, unstripped
#   src/nvault.c           the source of that binary
#   local/                 self-contained replica: docker compose up
#
# The binary and the two generated files come from the deployment sources, so
# the handout cannot drift from what runs in the container:
#
#   dist/nvault      <- export-broker stage of challenge/Dockerfile
#   dist/src/nvault.c   <- challenge/broker/nvault.c
#   dist/local/provision.sh <- challenge/provisioning/provision.sh
#
# Set HANDOUT_SOURCE=0 for a binary-only handout (drops src/).
#
# Never packaged: the flag, the TPM owner authorization, TPM state, the
# solution, or deployment configuration.
set -euo pipefail
cd "$(dirname "$0")"

HERE="$(pwd)"
SOURCE="${HANDOUT_SOURCE:-1}"
DIST="$HERE/dist"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

[ -f "$DIST/local/docker-compose.yml" ] || { echo "dist/local is missing" >&2; exit 1; }

echo "==> exporting the broker binary from challenge/Dockerfile"
docker build --quiet \
    --target export-broker \
    --output "type=local,dest=$STAGE" \
    "$HERE/challenge" >/dev/null
install -m 0755 "$STAGE/nvault" "$DIST/nvault"

mkdir -p "$DIST/local" "$DIST/src"
cp "$HERE/challenge/broker/nvault.c" "$DIST/src/nvault.c"
cp "$HERE/challenge/provisioning/provision.sh" "$DIST/local/provision.sh"
if [ "$SOURCE" != "1" ]; then
    rm -rf "$DIST/src"
fi
chmod 0755 "$DIST/local/entrypoint.sh" "$DIST/local/provision.sh" 2>/dev/null || true

# ---------------------------------------------------------------------------
# refuse to ship secrets
# ---------------------------------------------------------------------------
FLAG="$(grep -oE 'Alphactf\{[^}]*\}' "$HERE/kona.yaml" | head -1 || true)"
if [ -n "$FLAG" ] && grep -rqaF "$FLAG" "$DIST"; then
    echo "refusing to package: the deployed flag appears in dist/" >&2
    exit 1
fi
if grep -rqaE '\b[0-9a-f]{32}\b' "$DIST" 2>/dev/null; then
    echo "refusing to package: found a 32-hex value that could be an owner authorization" >&2
    exit 1
fi

echo "==> dist/ handout tree (HANDOUT_SOURCE=$SOURCE)"
( cd "$DIST" && find . -type f | sort | sed 's|^\./|    |' )
echo "==> sizes: $(du -sh "$DIST" | cut -f1) total, $(stat -c%s "$DIST/nvault") bytes for the binary"
