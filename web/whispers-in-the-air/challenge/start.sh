#!/bin/sh
set -e

# The link preview app is the public service; it binds the toolkit-provided PORT.
# The vault listens on loopback only, so it is never reachable from outside the
# pod. The pod has a read-only root filesystem and a 256Mi limit, so a child that
# dies must be restarted and a single slow preview must not stall every player.

PORT="${PORT:-8080}"

# The PHP built-in server is single threaded by default; a couple of worker
# processes keep one slow preview from blocking the rest. The count stays small
# because every worker is a resident PHP process inside the memory limit.
(
	# Only the flag vault can satisfy the intended solution, so supervise it.
	while :; do
		PHP_CLI_SERVER_WORKERS=2 php -S 127.0.0.1:8081 -t /srv /srv/flagd.php >&2 || true
		echo 'vault exited, restarting' >&2
		sleep 0.2
	done
) &

exec env PHP_CLI_SERVER_WORKERS=4 php -S "0.0.0.0:${PORT}" -t /srv/public
