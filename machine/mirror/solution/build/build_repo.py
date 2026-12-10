#!/usr/bin/env python3
"""Author-only: build the signed package repo for the mirror challenge.

Reads build/packages/<name>/{pkginfo,install,root/}, writes
challenge/repo/{*.pkg.tar.xz,core.db,core.db.sig} and challenge/trusted.pub.
The private key stays in build/keys/ and never leaves this machine.
"""
import base64
import hashlib
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

ROOT = Path(__file__).resolve().parent.parent
KEYS = ROOT / "build" / "keys"
PACKAGES = ROOT / "build" / "packages"
REPO = ROOT / "challenge" / "repo"
PUBKEY = ROOT / "challenge" / "trusted.pub"
MTIME = 1733011200  # fixed timestamp (2024-12-01) so builds are reproducible


def load_key():
    path = KEYS / "signing.key"
    if not path.exists():
        KEYS.mkdir(parents=True, exist_ok=True)
        raw = Ed25519PrivateKey.generate().private_bytes_raw()
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(base64.b64encode(raw) + b"\n")
        print(f"generated new signing key in {path}")
    return Ed25519PrivateKey.from_private_bytes(base64.b64decode(path.read_bytes()))


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_package(src, stage):
    info = dict(line.split(" = ", 1) for line in (src / "pkginfo").read_text().splitlines() if line)
    info["builddate"] = str(MTIME)
    shutil.copytree(src / "root", stage)
    (stage / ".PKGINFO").write_text("".join(f"{k} = {v}\n" for k, v in info.items()))
    if (src / "install").exists():
        shutil.copy(src / "install", stage / ".INSTALL")

    # normalize permissions and timestamps so the same input gives the same bytes
    paths = sorted(p.relative_to(stage).as_posix() for p in stage.rglob("*"))
    for rel in paths:
        p = stage / rel
        if p.is_dir():
            p.chmod(0o755)
        elif not os.access(p, os.X_OK) or rel == ".INSTALL":
            p.chmod(0o644)
        else:
            p.chmod(0o755)

    files = [rel for rel in paths if (stage / rel).is_file()]
    manifest = "".join(f"{sha256(stage / rel)}  {rel}\n" for rel in files)
    (stage / ".MANIFEST").write_text(manifest)
    (stage / ".MANIFEST").chmod(0o644)
    for rel in paths + [".MANIFEST"]:
        os.utime(stage / rel, (MTIME, MTIME))

    # metadata first, then the payload in sorted order
    meta = [m for m in (".PKGINFO", ".MANIFEST", ".INSTALL") if (stage / m).exists()]
    order = meta + [rel for rel in paths if rel not in meta]
    name = f"{info['pkgname']}-{info['pkgver']}.pkg.tar.xz"
    tar = stage.parent / "pkg.tar"
    subprocess.run(
        ["bsdtar", "--format=ustar", "--no-recursion", "--uid", "0", "--gid", "0",
         "--uname", "root", "--gname", "root", "-cf", str(tar), "-C", str(stage), *order],
        check=True,
    )
    with open(REPO / name, "wb") as out:
        subprocess.run(["xz", "-9", "-T1", "--stdout", str(tar)], stdout=out, check=True)
    tar.unlink()
    return info, name, hashlib.sha256(manifest.encode()).hexdigest()


def main():
    key = load_key()
    if REPO.exists():
        shutil.rmtree(REPO)
    REPO.mkdir(parents=True)

    blocks = []
    for src in sorted(p for p in PACKAGES.iterdir() if p.is_dir()):
        with tempfile.TemporaryDirectory() as tmp:
            info, filename, manifest_hash = build_package(src, Path(tmp) / "stage")
        blocks.append(
            f"%NAME%\n{info['pkgname']}\n%VERSION%\n{info['pkgver']}\n"
            f"%FILENAME%\n{filename}\n%MANIFEST%\n{manifest_hash}\n"
        )
        print(f"built {filename}  manifest={manifest_hash}")

    db = "\n".join(blocks).encode()
    (REPO / "core.db").write_bytes(db)
    (REPO / "core.db.sig").write_bytes(base64.b64encode(key.sign(db)) + b"\n")
    PUBKEY.write_bytes(base64.b64encode(key.public_key().public_bytes_raw()) + b"\n")
    print(f"signed core.db ({len(blocks)} packages), wrote {PUBKEY.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
