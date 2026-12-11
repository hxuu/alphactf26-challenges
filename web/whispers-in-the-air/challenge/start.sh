#!/bin/sh
set -e

# The link preview app is the public service; it binds the toolkit-provided PORT.
# The vault listens on loopback only, so it is never reachable from outside the
# pod. The pod has a read-only root filesystem and a 256Mi limit, so a child that
# dies must be restarted and a single slow preview must not stall every player.

PORT="${PORT:-8080}"

serve_vault() {
	PHP_CLI_SERVER_WORKERS=2 php -S "127.0.0.1:$1" -t /srv /srv/flagd.php >&2 || true
}

# The intended target is port 80, so the payload needs no explicit port. A node
# whose kernel refuses unprivileged low ports would leave the challenge
# unsolvable, so 8081 stays up next to it and the solution accepts either.
if php -r 'exit(@stream_socket_server("tcp://127.0.0.1:80") ? 0 : 1);'; then
	(
		while :; do
			serve_vault 80
			echo 'vault on :80 exited, restarting' >&2
			sleep 0.2
		done
	) &
else
	echo 'port 80 not bindable here, serving the vault on :8081 only' >&2
fi

(
	while :; do
		serve_vault 8081
		echo 'vault on :8081 exited, restarting' >&2
		sleep 0.2
	done
) &

exec env PHP_CLI_SERVER_WORKERS=4 php -S "0.0.0.0:${PORT}" -t /srv/public
