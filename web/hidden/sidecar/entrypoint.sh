#!/bin/sh
set -eu

mkdir -p /flag
printf '%s' "${FLAG:-Alphactf{local_test}}" > /flag/flag_09876544567890

exec php -d allow_url_fopen=1 -d allow_url_include=1 -S 0.0.0.0:80 -t /app
