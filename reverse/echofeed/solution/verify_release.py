#!/usr/bin/env python3
"""Static verification for the EchoFeed release APK."""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APK = ROOT / "dist" / "echofeed.apk"
ANSWER = ROOT / "solution" / "answer.json"

REQUIRED_DEX = [
    "LegacyMigrationApi",
    "LegacyMigrationRecordDto",
    "LegacyMigrationBridge",
    "LegacyMigrationRepository",
    "LegacyMigrationContract",
    "deriveEnvelopeKey",
    "makeRecoveryProof",
    "/api/legacy/v1/migration/directory",
    "legacy_migration_records",
    "envelope_b64",
    "EMB1",
]

NATIVE_CLUES = [
    b"EchoFeed/legacy-migration/v1",
    b"recovery-envelope",
    b"echofeed:legacy-envelope:v1",
    b"echofeed-recovery-v1",
    b"EMB1",
]

JNI_SYMBOLS = [
    b"Java_com_echofeed_legacy_migration_LegacyMigrationBridge_deriveEnvelopeKey",
    b"Java_com_echofeed_legacy_migration_LegacyMigrationBridge_makeRecoveryProof",
]


def fail(message: str) -> None:
    print(f"FAIL: {message}")
    raise SystemExit(1)


def main() -> None:
    for path in (APK, ANSWER):
        if not path.is_file():
            fail(f"missing {path}")
    answer = json.loads(ANSWER.read_text())
    apk_bytes = APK.read_bytes()
    apk_hash = hashlib.sha256(apk_bytes).hexdigest()
    print(f"APK: {APK} ({len(apk_bytes)} bytes)")
    print(f"APK SHA-256: {apk_hash}")
    if apk_hash != answer["apkSha256"]:
        fail("APK hash does not match solution/answer.json")

    flag = answer["flag"].encode()
    root = bytes.fromhex(answer["legacyRootSecret"])

    with zipfile.ZipFile(APK) as archive:
        names = archive.namelist()
        dex_names = [name for name in names if re.fullmatch(r"classes\d*\.dex", name)]
        if not dex_names:
            fail("no classes*.dex in APK")
        dex_text = "".join(
            archive.read(name).decode("latin-1", errors="ignore") for name in dex_names
        )
        for required in REQUIRED_DEX:
            if required not in dex_text:
                fail(f"required DEX clue missing: {required}")

        for member in archive.infolist():
            if member.file_size > 64 * 1024 * 1024:
                continue
            if flag in archive.read(member):
                fail(f"plaintext flag found in {member.filename}")

        for abi in ("arm64-v8a", "x86_64"):
            library_name = f"lib/{abi}/libechofeed_legacy.so"
            if library_name not in names:
                fail(f"missing native library {library_name}")
            library = archive.read(library_name)
            if root not in library:
                fail(f"root secret missing from {library_name}")
            for clue in NATIVE_CLUES:
                if clue not in library:
                    fail(f"native clue {clue!r} missing from {library_name}")
            for symbol in JNI_SYMBOLS:
                if symbol not in library:
                    fail(f"JNI symbol {symbol!r} missing from {library_name}")

    print("PASS: dormant DEX clues, native root secret/JNI symbols, absent plaintext flag")

    sdk = os.environ.get("ANDROID_HOME", str(Path.home() / "Android" / "Sdk"))
    apksigner = Path(sdk) / "build-tools" / "35.0.0" / "apksigner"
    if apksigner.is_file():
        result = subprocess.run([str(apksigner), "verify", str(APK)], capture_output=True, text=True)
        if result.returncode != 0:
            print(result.stdout)
            print(result.stderr)
            fail("apksigner verification failed")
        print("PASS: APK signature verifies")
    else:
        print("SKIP: apksigner not found; signature not checked")


if __name__ == "__main__":
    main()
