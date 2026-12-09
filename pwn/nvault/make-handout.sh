#!/bin/bash
# Build dist/nvault-handout.tar.gz from the handout sources plus the exact
# binary the deployment runs.
#
#   ./make-handout.sh
#
# The binary comes from the `export-broker` stage of challenge/Dockerfile, so
# the handout copy and the deployed copy are the same build.  Source release of
# challenge/broker/nvault.c is intentional (medium difficulty); set
# HANDOUT_SOURCE=0 for a binary-only handout.
#
# Never packaged: the flag, the TPM owner authorization, TPM state, the
# solution, provisioning secrets, or deployment configuration.
set -euo pipefail
cd "$(dirname "$0")"

HERE="$(pwd)"
SOURCE="${HANDOUT_SOURCE:-1}"
OUT="$HERE/dist/nvault-handout.tar.gz"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
HAND="$STAGE/nvault-handout"
mkdir -p "$HAND/local" "$HERE/dist"

echo "==> exporting the broker binary from challenge/Dockerfile"
EXPORT="$(mktemp -d)"
trap 'rm -rf "$STAGE" "$EXPORT"' EXIT
docker build --quiet \
    --target export-broker \
    --output "type=local,dest=$EXPORT" \
    "$HERE/challenge" >/dev/null
install -m 0755 "$EXPORT/nvault" "$HAND/nvault"

cp "$HERE/handout/README.md"  "$HAND/README.md"
cp "$HERE/handout/nvault.py"  "$HAND/nvault.py"
cp "$HERE/handout/local/Dockerfile" "$HERE/handout/local/docker-compose.yml" \
   "$HERE/handout/local/entrypoint.sh" "$HERE/handout/local/README.md" \
   "$HAND/local/"
cp "$HERE/challenge/provisioning/provision.sh" "$HAND/local/provision.sh"  # single source of truth
if [ "$SOURCE" = "1" ]; then
    mkdir -p "$HAND/src"
    cp "$HERE/challenge/broker/nvault.c" "$HAND/src/nvault.c"
fi

# ---------------------------------------------------------------------------
# refuse to ship secrets
# ---------------------------------------------------------------------------
FLAG="$(grep -oE 'Alphactf\{[^}]*\}' "$HERE/kona.yaml" | head -1 || true)"
if [ -n "$FLAG" ] && grep -rqaF "$FLAG" "$HAND"; then
    echo "refusing to package: the deployed flag appears in the handout" >&2
    exit 1
fi
if grep -rqaE '\b[0-9a-f]{32}\b' "$HAND" 2>/dev/null; then
    echo "refusing to package: found a 32-hex value that could be an owner authorization" >&2
    exit 1
fi
rm -f "$OUT"
tar czf "$OUT" -C "$STAGE" nvault-handout
echo "==> wrote ${OUT#$HERE/} (HANDOUT_SOURCE=$SOURCE, $(stat -c%s "$OUT") bytes)"
tar tzf "$OUT" | sed 's/^/    /'
