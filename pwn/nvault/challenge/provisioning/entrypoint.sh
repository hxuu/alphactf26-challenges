#!/bin/bash
# NVault container entrypoint - an init for three processes.
#
#   1. swtpm: command channel on loopback:2321, control channel on loopback:2323
#   2. tpmgw: locality shim on loopback:2322 (the only control operation allowed)
#   3. broker: player facing, runs as uid nvault
#
# Every TPM socket binds 127.0.0.1.  The container publishes exactly one port,
# $PORT, and nothing else in the pod can be reached from the cluster network.
#
# The entrypoint stays PID 1 on purpose: docker only signals PID 1, and swtpm
# must receive SIGTERM so it can write its NV state to disk.  Exec'ing the
# broker instead would orphan swtpm and silently roll the TPM back on restart.
set -euo pipefail

STATE_ROOT="${NV_STATE_ROOT:-/tmp/nvault}"
TPM_STATE="$STATE_ROOT/tpm"
MARKER="$STATE_ROOT/provisioned"
TPM_PORT="${NV_TPM_PORT:-2321}"
CTRL_PORT="${NV_TPM_CTRL_PORT:-2323}"
GW_PORT="${NV_TPM_GW_PORT:-2322}"
PORT="${PORT:-${NV_PORT:-1337}}"

export TPM2TOOLS_TCTI="${NV_TPM_TCTI:-swtpm:host=127.0.0.1,port=$TPM_PORT}"

log() { echo "[entrypoint] $*"; }

mkdir -p "$TPM_STATE"
chmod 700 "$TPM_STATE"
chmod 711 "$STATE_ROOT"

if [ "${NV_FORCE_PROVISION:-0}" = "1" ]; then
    log "NV_FORCE_PROVISION=1 - wiping TPM state"
    rm -rf "${TPM_STATE:?}"/* "$MARKER"
fi

# ---------------------------------------------------------------------------
# swtpm
# ---------------------------------------------------------------------------
log "starting swtpm (command 127.0.0.1:$TPM_PORT, control 127.0.0.1:$CTRL_PORT)"
swtpm socket \
    --tpm2 \
    --tpmstate "dir=$TPM_STATE" \
    --server "type=tcp,port=$TPM_PORT,bindaddr=127.0.0.1" \
    --ctrl "type=tcp,port=$CTRL_PORT,bindaddr=127.0.0.1" \
    --pid "file=$STATE_ROOT/swtpm.pid" \
    --flags not-need-init,startup-clear \
    --log "file=$STATE_ROOT/swtpm.log,level=1" \
    --daemon

for _ in $(seq 1 100); do
    [ -s "$STATE_ROOT/swtpm.pid" ] && kill -0 "$(cat "$STATE_ROOT/swtpm.pid")" 2>/dev/null && break
    sleep 0.1
done
[ -s "$STATE_ROOT/swtpm.pid" ] || { log "swtpm failed to start"; exit 1; }
SWTPM_PID="$(cat "$STATE_ROOT/swtpm.pid")"
log "swtpm pid $SWTPM_PID"

# The TPM state is secret-equivalent: a persistent object lives in NV in the
# clear, so the sealed flag is inside this file.  Keep it root-only.
chmod 600 "$TPM_STATE"/* 2>/dev/null || true

# ---------------------------------------------------------------------------
# locality shim
# ---------------------------------------------------------------------------
log "starting locality shim on :$GW_PORT -> 127.0.0.1:$CTRL_PORT"
runuser -u nvault -- env \
    NV_GW_PORT="$GW_PORT" \
    NV_GW_BIND=127.0.0.1 \
    NV_GW_UPSTREAM="127.0.0.1:$CTRL_PORT" \
    /usr/local/bin/tpmgw &
GW_PID=$!

SOCAT_PID=""
cleanup() {
    trap - EXIT INT TERM
    log "shutting down"
    if [ -n "$SOCAT_PID" ] && kill -0 "$SOCAT_PID" 2>/dev/null; then
        kill "$SOCAT_PID" 2>/dev/null || true
        wait "$SOCAT_PID" 2>/dev/null || true
    fi
    kill "$GW_PID" 2>/dev/null || true
    wait "$GW_PID" 2>/dev/null || true
    # SIGTERM lets swtpm persist its NV state; escalate only if it hangs.
    kill "$SWTPM_PID" 2>/dev/null || true
    for _ in $(seq 1 50); do
        kill -0 "$SWTPM_PID" 2>/dev/null || break
        sleep 0.1
    done
    kill -9 "$SWTPM_PID" 2>/dev/null || true
    log "stopped"
}
trap cleanup EXIT INT TERM

for _ in $(seq 1 50); do
    (exec 3<>"/dev/tcp/127.0.0.1/$GW_PORT") 2>/dev/null && break
    sleep 0.1
done

# ---------------------------------------------------------------------------
# TPM bring-up: TPM2_Startup is required on every boot, including restarts of
# an already provisioned TPM.
# ---------------------------------------------------------------------------
log "starting up TPM"
STARTED=0
for _ in $(seq 1 150); do
    if tpm2_getcap properties-fixed >/dev/null 2>&1; then STARTED=1; break; fi
    if tpm2_startup -c >/dev/null 2>&1 && tpm2_getcap properties-fixed >/dev/null 2>&1; then
        STARTED=1; break
    fi
    sleep 0.1
done
[ "$STARTED" = 1 ] || { log "TPM did not come up"; exit 1; }

# Is the TPM actually in the provisioned shape, or is this stale/broken state?
tpm_probe_error() {
    local err
    if ! err=$(tpm2_nvread 0x01500020 -C 0x01500020 -s 8 2>&1 >/dev/null); then
        echo "nvread: ${err##*$'\n'}"; return 1
    fi
    if ! err=$(tpm2_readpublic -c 0x81000002 2>&1 >/dev/null); then
        echo "readpublic: ${err##*$'\n'}"; return 1
    fi
    return 0
}

tpm_healthy() { tpm_probe_error >/dev/null 2>&1; }

HEALTHY=0
if [ -f "$MARKER" ]; then
    # The command channel can accept connections fractionally before NV is
    # serviceable, so retry before declaring the state broken.
    HEALTHY=0
    for _ in $(seq 1 50); do
        if tpm_healthy; then HEALTHY=1; break; fi
        sleep 0.1
    done
    if [ "$HEALTHY" = 1 ]; then
        log "TPM state already provisioned - reusing"
    else
        log "provisioned marker present but the TPM is not in the expected state ($(tpm_probe_error)) - reprovisioning"
        rm -rf "${TPM_STATE:?}"/*
    fi
fi

if [ "$HEALTHY" != 1 ]; then
    log "provisioning TPM"
    /usr/local/bin/provision.sh
    date -u +%Y-%m-%dT%H:%M:%SZ > "$MARKER"
    chmod 600 "$MARKER" 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
# challenge listener
#
# socat forks /usr/local/bin/nvault per connection; the binary itself contains
# no socket code.  It runs as nvault, which can read the owner authorization
# but not the TPM state directory.
# ---------------------------------------------------------------------------
log "starting nvault on 0.0.0.0:$PORT (socat fork, the only published port)"
runuser -u nvault -- env \
    NV_TPM_TCTI="swtpm:host=127.0.0.1,port=$TPM_PORT" \
    NV_OWNER_AUTH_FILE="$STATE_ROOT/owner.auth" \
    socat TCP-LISTEN:"$PORT",reuseaddr,fork,nodelay \
          EXEC:/usr/local/bin/nvault,stderr &
SOCAT_PID=$!

wait "$SOCAT_PID"
