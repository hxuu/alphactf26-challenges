#!/usr/bin/env bash
# Fetch self-hosted map assets into DATA_DIR. These files are never committed.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
TILES_DIR="$DATA_DIR/tiles"
GLYPHS_DIR="$DATA_DIR/glyphs"

PMTILES_DAY="${PMTILES_DAY:-20261207}"
PMTILES_MAXZOOM="${PMTILES_MAXZOOM:-12}"
PMTILES_BBOX="${PMTILES_BBOX:--9.5,18.0,12.5,38.5}"
GO_PMTILES_VERSION="${GO_PMTILES_VERSION:-1.31.2}"

mkdir -p "$TILES_DIR" "$GLYPHS_DIR"

if [[ ! -s "$TILES_DIR/algeria.pmtiles" ]]; then
  echo "==> fetching Algeria PMTiles (z0-${PMTILES_MAXZOOM})"
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  curl -fsSL -o "$TMP/pmtiles.tar.gz" \
    "https://github.com/protomaps/go-pmtiles/releases/download/v${GO_PMTILES_VERSION}/go-pmtiles_${GO_PMTILES_VERSION}_Linux_x86_64.tar.gz"
  tar -xzf "$TMP/pmtiles.tar.gz" -C "$TMP"
  "$TMP/pmtiles" extract "https://build.protomaps.com/${PMTILES_DAY}.pmtiles" \
    "$TILES_DIR/algeria.pmtiles" --bbox="$PMTILES_BBOX" --maxzoom="$PMTILES_MAXZOOM"
else
  echo "==> Algeria PMTiles already present"
fi

echo "==> fetching self-hosted glyphs"
FONTS=("Noto Sans Regular" "Noto Sans Medium")
RANGES=(0-255 256-511 512-767 768-1023 1024-1279 1280-1535 1536-1791 1792-2047
        6144-6399 6400-6655 64256-64511 64512-64767)
for font in "${FONTS[@]}"; do
  mkdir -p "$GLYPHS_DIR/$font"
  encoded="${font// /%20}"
  for range in "${RANGES[@]}"; do
    dest="$GLYPHS_DIR/$font/$range.pbf"
    if [[ -s "$dest" ]]; then continue; fi
    if ! curl -fsSL -o "$dest" "https://protomaps.github.io/basemaps-assets/fonts/${encoded}/${range}.pbf"; then
      rm -f "$dest"
    fi
  done
done

echo "==> done"
du -sh "$TILES_DIR/algeria.pmtiles" "$GLYPHS_DIR"
