#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"

mkdir -p "$root/dist"
g++ -std=c++17 -O2 -s -static -fno-exceptions -fno-rtti \
  -o "$root/dist/crazy_encryptor" "$here/main.cpp"

flag="$(cat "$root/flag.txt")"
"$root/dist/crazy_encryptor" "$flag" > "$root/dist/enc_flag.txt"

echo "Built $root/dist/crazy_encryptor"
echo "Wrote $root/dist/enc_flag.txt"
