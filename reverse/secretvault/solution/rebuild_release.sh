#!/usr/bin/env bash
# Rebuild the official Secretvault envelope and release APK from flag.txt.
# Requires JDK 21 and an Android SDK with platform 35 / build-tools 35.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CHALLENGE="$ROOT/challenge"
FLAG_FILE="$ROOT/flag.txt"
CORRECT_INDEX="${VAULT_CORRECT_INDEX:-67}"
WRONG_INDEX="${VAULT_WRONG_INDEX:-31}"

export JAVA_HOME="${JAVA_HOME:-/opt/android-studio/jbr}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

if [[ ! -f "$FLAG_FILE" ]]; then
    echo "missing $FLAG_FILE" >&2
    exit 1
fi

cd "$CHALLENGE"

VAULT_FLAG="$(cat "$FLAG_FILE")" \
VAULT_CORRECT_INDEX="$CORRECT_INDEX" \
VAULT_WRONG_INDEX="$WRONG_INDEX" \
VAULT_OUT="$CHALLENGE/app/src/main/assets/vault.dat" \
VAULT_META="$ROOT/solution/answer.json" \
./gradlew :vaultcore:run --console=plain

./gradlew :vaultcore:test :app:testDebugUnitTest --console=plain
./gradlew :app:assembleRelease --console=plain

cp "$CHALLENGE/app/build/outputs/apk/release/app-release.apk" "$ROOT/dist/secretvault.apk"
echo
echo "release APK: $ROOT/dist/secretvault.apk"
sha256sum "$ROOT/dist/secretvault.apk"
echo
python3 "$ROOT/solution/verify_release.py"
echo
echo "Update the APK/envelope/record hashes in solution/build_notes.md, then re-render kona.yaml."
