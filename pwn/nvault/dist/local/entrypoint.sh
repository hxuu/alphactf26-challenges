#!/bin/bash
# Local replica entrypoint: one swtpm, one provisioning pass, one socat.
#
# The TPM listens on loopback inside this container.  The binary's TCTI asks for
# port 2321, and libtss2-tcti-swtpm derives the control port as 2322, so those
# two are adjacent on purpose.  Nothing is published except the menu on 31337.
set -euo pipefail

STATE_ROOT="${NV_STATE_ROOT:-/var/lib/nvault}"
TPM_STATE="$STATE_ROOT/tpm"
TPM_PORT="${NV_TPM_PORT:-2321}"
CTRL_PORT="${NV_TPM_CTRL_PORT:-2322}"
PORT="${NV_PORT:-31337}"

log() { echo "[local] $*"; }

mkdir -p "$TPM_STATE"
chmod 700 "$TPM_STATE"
chmod 711 "$STATE_ROOT"

log "starting swtpm (command 127.0.0.1:$TPM_PORT, control 127.0.0.1:$CTRL_PORT)"
swtpm socket \
    --tpm2 \
    --tpmstate "dir=$TPM_STATE" \
    --server "type=tcp,port=$TPM_PORT,bindaddr=127.0.0.1" \
    --ctrl "type=tcp,port=$CTRL_PORT,bindaddr=127.0.0.1" \
    --pid "file=$STATE_ROOT/swtpm.pid" \
    --flags not-need-init,startup-clear \
    --daemon

for _ in $(seq 1 100); do
    [ -s "$STATE_ROOT/swtpm.pid" ] && kill -0 "$(cat "$STATE_ROOT/swtpm.pid")" 2>/dev/null && break
    sleep 0.1
done
SWTPM_PID="$(cat "$STATE_ROOT/swtpm.pid")"

cleanup() {
    trap - EXIT INT TERM
    kill "${SOCAT_PID:-}" 2>/dev/null || true
    kill "$SWTPM_PID" 2>/dev/null || true
    for _ in $(seq 1 50); do
        kill -0 "$SWTPM_PID" 2>/dev/null || break
        sleep 0.1
    done
    kill -9 "$SWTPM_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

export TPM2TOOLS_TCTI="swtpm:host=127.0.0.1,port=$TPM_PORT"
for _ in $(seq 1 150); do
    tpm2_getcap properties-fixed >/dev/null 2>&1 && break
    tpm2_startup -c >/dev/null 2>&1 || true
    sleep 0.1
done

if [ ! -f "$STATE_ROOT/provisioned" ]; then
    log "provisioning the local TPM"
    /usr/local/bin/provision.sh
    date -u +%Y-%m-%dT%H:%M:%SZ > "$STATE_ROOT/provisioned"
fi
chmod 600 "$TPM_STATE"/* 2>/dev/null || true

log "serving the menu on 0.0.0.0:$PORT"
runuser -u nvault -- env \
    NV_TPM_TCTI="swtpm:host=127.0.0.1,port=$TPM_PORT" \
    NV_OWNER_AUTH_FILE="$STATE_ROOT/owner.auth" \
    socat TCP-LISTEN:"$PORT",reuseaddr,fork,nodelay EXEC:/usr/local/bin/nvault,stderr &
SOCAT_PID=$!

wait "$SOCAT_PID"
