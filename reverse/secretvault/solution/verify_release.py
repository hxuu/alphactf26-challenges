#!/usr/bin/env python3
"""Static verification for the Secretvault release APK.

Run from the challenge directory:
    python3 solution/verify_release.py

Checks the envelope hash, absent plaintext flag, preserved class/method names,
and a few accidental-shortcut conditions. Use JADX for the full method-signature
review and the Frida script for the live acceptance test.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APK = ROOT / "dist" / "secretvault.apk"
ANSWER = ROOT / "solution" / "answer.json"
FLAG = ROOT / "flag.txt"


def fail(message: str) -> None:
    print(f"FAIL: {message}")
    raise SystemExit(1)


def main() -> None:
    for path in (APK, ANSWER, FLAG):
        if not path.is_file():
            fail(f"missing {path}")

    answer = json.loads(ANSWER.read_text())
    flag = FLAG.read_text().strip()
    apk_bytes = APK.read_bytes()

    print(f"APK: {APK} ({len(apk_bytes)} bytes)")
    print(f"APK SHA-256: {hashlib.sha256(apk_bytes).hexdigest()}")

    with zipfile.ZipFile(APK) as archive:
        names = set(archive.namelist())
        if "assets/vault.dat" not in names:
            fail("assets/vault.dat is missing from the APK")
        envelope = archive.read("assets/vault.dat")
        if len(envelope) != answer["envelopeBytes"]:
            fail(f"envelope size {len(envelope)} != {answer['envelopeBytes']}")
        digest = hashlib.sha256(envelope).hexdigest()
        if digest != answer["envelopeSha256"]:
            fail(f"envelope hash {digest} != {answer['envelopeSha256']}")

        for member in archive.infolist():
            if member.file_size > 32 * 1024 * 1024:
                continue
            data = archive.read(member)
            if flag.encode() in data:
                fail(f"plaintext flag found in {member.filename}")

        dex = archive.read("classes.dex")
        dex_text = dex.decode("latin-1", errors="ignore")
        for index in range(1, 101):
            name = f"d{index:03d}"
            if name not in dex_text:
                fail(f"decoder name {name} is missing from classes.dex")
        for required in ("DecoderBank", "VaultRepository", "readEnvelope", "VLT1"):
            if required not in dex_text:
                fail(f"required symbol {required} is missing from classes.dex")
        for pattern, label in (
            (r"GenerateKt", "generator class"),
            (r"getFlag(?!s)", "getFlag debug method"),
            (r"isCorrectCandidate", "candidate-validity debug method"),
        ):
            if re.search(pattern, dex_text):
                fail(f"unexpected {label} is present in classes.dex")

    print("PASS: envelope hash, absent flag, and required/forbidden symbols")

    jadx = shutil.which("jadx")
    if jadx is None:
        print("SKIP: jadx not installed; run it manually for method-signature review")
        return

    with tempfile.TemporaryDirectory(prefix="secretvault-jadx-") as temp:
        result = subprocess.run(
            [jadx, "-d", temp, "--show-bad-code", str(APK)],
            capture_output=True,
            text=True,
        )
        if result.returncode not in (0, 3):
            print(result.stdout[-2000:])
            print(result.stderr[-2000:])
            fail("jadx failed")
        source = Path(temp) / "sources" / "club" / "alphactf" / "vault" / "crypto" / "DecoderBank.java"
        if not source.is_file():
            fail("jadx did not produce DecoderBank.java")
        text = source.read_text()
        methods = re.findall(r"public static final byte\[\] (d\d{3})\(byte\[\]", text)
        if len(methods) != 100 or len(set(methods)) != 100:
            fail(f"expected 100 distinct static decoders, found {len(set(methods))}")
        if methods != [f"d{index:03d}" for index in range(1, 101)]:
            fail("decoder names are not contiguous d001..d100")
        print("PASS: jadx sees 100 public static byte[] d001..d100")


if __name__ == "__main__":
    main()
