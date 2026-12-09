#!/bin/bash
# NVault provisioning: create the NV indices, seal the flag behind a PolicyNV
# policy, and prove the resulting TPM state is correct before the broker starts.
#
# This script must be the only place that ever sees the flag in plaintext and
# the only place (besides the broker) that sees the TPM owner authorization.
#
# Verified against tpm2-tools 5.4 / swtpm 0.7.1 (Debian bookworm).
set -euo pipefail

PUBLIC_NV="${PUBLIC_NV:-0x01500010}"
POLICY_NV="${POLICY_NV:-0x01500020}"
SEALED_FLAG="${SEALED_FLAG:-0x81000002}"
CACHE_SIZE="${CACHE_SIZE:-0x100}"
NV_ATTRS="${NV_ATTRS:-ownerwrite|ownerread|authread}"

STATE_ROOT="${NV_STATE_ROOT:-/var/lib/nvault}"
OWNER_AUTH_FILE="${NV_OWNER_AUTH_FILE:-$STATE_ROOT/owner.auth}"
export TPM2TOOLS_TCTI="${NV_TPM_TCTI:-swtpm:host=127.0.0.1,port=2321}"

MAGIC_HEX="0102030405060708"
WORK="$(mktemp -d /tmp/nvault-prov.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT

log()  { echo "[provision] $*"; }
die()  { echo "[provision] FATAL: $*" >&2; exit 1; }
flush(){ tpm2_flushcontext -l >/dev/null 2>&1 || true; tpm2_flushcontext -t >/dev/null 2>&1 || true; }
hex()  { od -An -tx1 "$1" | tr -d ' \n'; }

# ---------------------------------------------------------------------------
# 0. wait for the TPM socket
# ---------------------------------------------------------------------------
log "waiting for TPM at $TPM2TOOLS_TCTI"
READY=0
for _ in $(seq 1 150); do
    # Before TPM2_Startup every command answers TPM_RC_INITIALIZE (0x100), so a
    # plain GetCapability probe is not a liveness check.  Try to start the TPM
    # and confirm it answers afterwards.
    if tpm2_getcap properties-fixed >/dev/null 2>&1; then READY=1; break; fi
    if tpm2_startup -c >/dev/null 2>&1 && tpm2_getcap properties-fixed >/dev/null 2>&1; then
        READY=1; break
    fi
    sleep 0.1
done
[ "$READY" = 1 ] || die "TPM did not come up at $TPM2TOOLS_TCTI"

# ---------------------------------------------------------------------------
# 1. secrets
# ---------------------------------------------------------------------------
OWNER="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
PLATFORM="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
LOCKOUT="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
[ ${#OWNER} -eq 32 ] || die "owner auth generation failed"

FLAG_VAL=""
if [ -n "${FLAG_FILE:-}" ] && [ -f "${FLAG_FILE}" ]; then
    FLAG_VAL="$(cat "$FLAG_FILE")"
elif [ -n "${FLAG:-}" ]; then
    FLAG_VAL="$FLAG"
else
    die "no flag supplied (set FLAG or FLAG_FILE)"
fi
[ -n "$FLAG_VAL" ] || die "flag is empty"

umask 077
printf '%s\n' "$FLAG_VAL" > "$WORK/secret.bin"
unset FLAG FLAG_VAL

printf '\x01\x02\x03\x04\x05\x06\x07\x08' > "$WORK/magic.bin"
head -c "$((CACHE_SIZE))" /dev/zero > "$WORK/zeros.bin"
[ "$(wc -c < "$WORK/zeros.bin")" -eq "$((CACHE_SIZE))" ] || die "zero buffer is wrong size"

# Public, deliberately boring content for the world-readable index.
printf 'nvault/public-nv/v1 :: reference block. This index is world readable and holds no secrets.\n' \
    > "$WORK/public.bin"
truncate -s "$((CACHE_SIZE))" "$WORK/public.bin"

# ---------------------------------------------------------------------------
# 2. TPM startup and administrative authorization
# ---------------------------------------------------------------------------
log "initialising TPM"
tpm2_startup -c >/dev/null 2>&1 || true   # TPM_RC_INITIALIZE if already started
tpm2_changeauth -c owner   "$OWNER"
tpm2_changeauth -c platform "$PLATFORM"
tpm2_changeauth -c lockout  "$LOCKOUT"
unset PLATFORM LOCKOUT

install -d -m 0755 "$STATE_ROOT"
( umask 077; printf '%s\n' "$OWNER" > "$WORK/owner.auth" )
install -m 0640 "$WORK/owner.auth" "$OWNER_AUTH_FILE"
chown "root:nvault" "$OWNER_AUTH_FILE" || die "cannot hand owner auth to group nvault"
rm -f "$WORK/owner.auth"

# ---------------------------------------------------------------------------
# 3. NV indices
# ---------------------------------------------------------------------------
log "defining NV indices"
tpm2_nvdefine "$PUBLIC_NV" -C o -P "$OWNER" -s "$CACHE_SIZE" -a "$NV_ATTRS" >/dev/null
tpm2_nvdefine "$POLICY_NV" -C o -P "$OWNER" -s "$CACHE_SIZE" -a "$NV_ATTRS" >/dev/null

# Both indices must be written once: an unwritten index returns
# TPM_RC_NV_UNINITIALIZED and cannot be used by PolicyNV.
tpm2_nvwrite "$PUBLIC_NV" -C o -P "$OWNER" -i "$WORK/public.bin" >/dev/null
tpm2_nvwrite "$POLICY_NV" -C o -P "$OWNER" -i "$WORK/zeros.bin" >/dev/null

# ---------------------------------------------------------------------------
# 4. storage parent
# ---------------------------------------------------------------------------
log "creating storage parent"
tpm2_createprimary -C o -P "$OWNER" -c "$WORK/primary.ctx" -g sha256 >/dev/null

# ---------------------------------------------------------------------------
# 5. policy digest for: POLICY_NV[0..8) == 0102030405060708
#
# There is no trial-session flag in tpm2-tools 5.4, so the digest is taken from
# a real policy session while the index temporarily holds the magic.  The
# digest is identical to the one a trial session would produce.
# ---------------------------------------------------------------------------
log "computing PolicyNV digest"
tpm2_nvwrite "$POLICY_NV" -C o -P "$OWNER" -i "$WORK/magic.bin" >/dev/null
flush
tpm2_startauthsession --policy-session -S "$WORK/dg.ctx" >/dev/null
tpm2_policynv -S "$WORK/dg.ctx" -C "$POLICY_NV" -i "$WORK/magic.bin" \
              --offset 0 "$POLICY_NV" 0x0 >/dev/null \
    || die "PolicyNV failed while the index held the magic (check NV attributes)"
tpm2_getpolicydigest -S "$WORK/dg.ctx" -o "$WORK/policy.dat" >/dev/null
flush

DIGEST="$(hex "$WORK/policy.dat")"
[ ${#DIGEST} -eq 64 ] || die "policy digest is not 32 bytes: $DIGEST"
# Sealing against an all-zero digest produces an object with NO policy, which
# would let anyone unseal it.  Refuse to continue.
case "$DIGEST" in
    *[!0]*) : ;;
    *) die "policy digest is all zeroes - refusing to seal a policy-free object" ;;
esac
log "policy digest $DIGEST"

# restore the intended initial state
tpm2_nvwrite "$POLICY_NV" -C o -P "$OWNER" -i "$WORK/zeros.bin" >/dev/null

# ---------------------------------------------------------------------------
# 6. seal the flag
# ---------------------------------------------------------------------------
log "sealing flag object"
tpm2_create -C "$WORK/primary.ctx" -P "" \
            -u "$WORK/seal.pub" -r "$WORK/seal.priv" \
            -i "$WORK/secret.bin" -L "$WORK/policy.dat" >/dev/null
tpm2_load -C "$WORK/primary.ctx" -P "" \
          -u "$WORK/seal.pub" -r "$WORK/seal.priv" -c "$WORK/seal.ctx" >/dev/null
flush
tpm2_evictcontrol -C o -P "$OWNER" -c "$WORK/seal.ctx" "$SEALED_FLAG" >/dev/null
tpm2_flushcontext -t >/dev/null 2>&1 || true
flush

# ---------------------------------------------------------------------------
# 7. self checks - fail the deployment instead of shipping a broken challenge
# ---------------------------------------------------------------------------
log "verifying initial state"

INITIAL="$(tpm2_nvread "$POLICY_NV" -C "$POLICY_NV" -s 8 | od -An -tx1 | tr -d ' \n')"
[ "$INITIAL" = "0000000000000000" ] || die "POLICY_NV does not start zeroed ($INITIAL)"

if tpm2_nvwrite "$POLICY_NV" -C "$POLICY_NV" -i "$WORK/magic.bin" >/dev/null 2>&1; then
    die "POLICY_NV is writable with the index auth - it must be owner-only"
fi
log "  unauthorised write denied"

if tpm2_unseal -c "$SEALED_FLAG" >/dev/null 2>&1; then
    die "flag object unseals without a policy session"
fi
log "  direct unseal denied"

flush
tpm2_startauthsession --policy-session -S "$WORK/chk.ctx" >/dev/null
if tpm2_policynv -S "$WORK/chk.ctx" -C "$POLICY_NV" -i "$WORK/magic.bin" \
                --offset 0 "$POLICY_NV" 0x0 >/dev/null 2>&1; then
    die "PolicyNV succeeded against a zeroed index"
fi
if tpm2_unseal -c "$SEALED_FLAG" -p "session:$WORK/chk.ctx" >/dev/null 2>&1; then
    die "unseal succeeded with an unsatisfied policy"
fi
log "  unsatisfied policy denied"
flush

# positive control: with the magic in place the flag must come back exactly
tpm2_nvwrite "$POLICY_NV" -C o -P "$OWNER" -i "$WORK/magic.bin" >/dev/null
flush
tpm2_startauthsession --policy-session -S "$WORK/pos.ctx" >/dev/null
tpm2_policynv -S "$WORK/pos.ctx" -C "$POLICY_NV" -i "$WORK/magic.bin" \
              --offset 0 "$POLICY_NV" 0x0 >/dev/null \
    || die "PolicyNV failed on a satisfied index"
GOT="$(tpm2_unseal -c "$SEALED_FLAG" -p "session:$WORK/pos.ctx" 2>/dev/null || true)"
EXPECT="$(printf '%s' "$(cat "$WORK/secret.bin")")"
[ "$GOT" = "$EXPECT" ] || die "positive control unseal mismatch (got '$GOT')"
log "  satisfied policy unseals the exact flag"

# ---------------------------------------------------------------------------
# 8. back to the initial state, wipe plaintext
# ---------------------------------------------------------------------------
tpm2_nvwrite "$POLICY_NV" -C o -P "$OWNER" -i "$WORK/zeros.bin" >/dev/null
flush
FINAL="$(tpm2_nvread "$POLICY_NV" -C "$POLICY_NV" -s 8 | od -An -tx1 | tr -d ' \n')"
[ "$FINAL" = "0000000000000000" ] || die "POLICY_NV not reset to zeroes ($FINAL)"

shred -u "$WORK/secret.bin" 2>/dev/null || rm -f "$WORK/secret.bin"
rm -f "$WORK"/*.ctx "$WORK"/*.pub "$WORK"/*.priv "$WORK"/policy.dat \
      "$WORK"/magic.bin "$WORK"/zeros.bin "$WORK"/public.bin
rm -rf "$WORK"
trap - EXIT

log "done: PUBLIC_NV=$PUBLIC_NV POLICY_NV=$POLICY_NV SEALED_FLAG=$SEALED_FLAG"
log "POLICY_NV is zeroed; the policy is unsatisfied until the broker writes it."
