#!/bin/sh
set -eu

mkdir -p /flag
printf '%s' "${FLAG:-Alphactf{local_test}}" > /flag/flag.txt

exec php -d allow_url_fopen=1 -d allow_url_include=1 -S 0.0.0.0:8081 -t /app
