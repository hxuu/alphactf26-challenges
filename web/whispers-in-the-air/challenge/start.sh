#!/bin/sh
set -e

# The link preview app is the public service; it binds the toolkit-provided PORT.
# The vault listens on loopback only, one ephemeral-range port above it, so it is
# never reachable from outside the pod.
php -S 127.0.0.1:8081 /srv/flagd.php >&2 &

exec php -S "0.0.0.0:${PORT:-8080}" -t /srv/public
