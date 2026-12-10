#!/usr/bin/python3 -I
"""mirror: AlphaCorp internal package installer.

Usage: mirror list
       mirror install <name>
"""
import base64
import hashlib
import io
import lzma
import os
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

REPO = "/srv/mirror/repo"
CACHE = "/var/cache/mirror/pkg"
PUBKEY = "/etc/mirror/trusted.pub"
STAGING = "/var/lib/mirror/staging"
METADATA = {".PKGINFO", ".MANIFEST", ".INSTALL"}
MEMBER_TYPES = (tarfile.REGTYPE, tarfile.AREGTYPE, tarfile.DIRTYPE)
PAX_KEYS = {"mtime", "atime", "ctime", "uid", "gid", "uname", "gname"}


class MirrorError(Exception):
    pass


def load_db():
    key = Ed25519PublicKey.from_public_bytes(base64.b64decode(Path(PUBKEY).read_bytes()))
    db = Path(REPO, "core.db").read_bytes()
    try:
        key.verify(base64.b64decode(Path(REPO, "core.db.sig").read_bytes()), db)
    except InvalidSignature:
        raise MirrorError("core.db: bad signature")
    entries = {}
    for block in db.decode().strip().split("\n\n"):
        lines = block.split("\n")
        entry = {lines[i].strip("%"): lines[i + 1] for i in range(0, len(lines), 2)}
        entries[entry["NAME"]] = entry
    return entries


def fetch(entry):
    filename = entry["FILENAME"]
    if not re.fullmatch(r"[a-z0-9.-]+\.pkg\.tar\.xz", filename) or ".." in filename:
        raise MirrorError(f"bad filename in db: {filename}")
    cached = os.path.join(CACHE, filename)
    try:
        fd = os.open(cached, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
    except FileExistsError:
        return cached  # builders may pre-seed the cache to save bandwidth
    with os.fdopen(fd, "wb") as out, open(os.path.join(REPO, filename), "rb") as src:
        shutil.copyfileobj(src, out)
    return cached


def snapshot(path):
    # work on a private copy so the cache file can't change under us
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as src:
        if not stat.S_ISREG(os.fstat(src.fileno()).st_mode):
            raise MirrorError(f"{path}: not a regular file")
        with tempfile.NamedTemporaryFile(dir=STAGING, suffix=".pkg.tar.xz", delete=False) as tmp:
            shutil.copyfileobj(src, tmp)
    return tmp.name


def check_headers(data, m):
    # plain ustar/gnu/pax headers only: octal numbers, no GNU long names or extension fields
    pos = m.offset
    while pos < m.offset_data:
        h = data[pos:pos + 512]
        if (h[156:157] in (b"L", b"K") or not re.fullmatch(rb"[0-7 \0]*", h[100:156])
                or (h[257:265] == b"ustar  \0" and any(h[345:500]))):
            raise MirrorError(f"unsupported tar header on member: {m.name}")
        size = int(h[124:136].strip(b" \0") or b"0", 8)
        pos += 512 + (-(-size // 512) * 512 if h[156:157] in (b"x", b"X") else 0)


def verify(tmp, entry):
    try:
        xz = lzma.LZMADecompressor(lzma.FORMAT_XZ)
        data = xz.decompress(Path(tmp).read_bytes())
        complete = xz.eof and not xz.unused_data
    except lzma.LZMAError:
        complete = False
    if not complete:
        raise MirrorError("malformed package archive: expected exactly one xz stream")
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as t:
        members = t.getmembers()
        if data[t.offset:].strip(b"\0"):
            raise MirrorError("malformed package archive: data after the end of the tar archive")
        for m in members:
            if not re.fullmatch(r"[A-Za-z0-9._+-][A-Za-z0-9._+/-]*", m.name) or ".." in m.name.split("/"):
                raise MirrorError(f"unsafe path in package: {m.name}")
            if m.type not in MEMBER_TYPES or m.sparse is not None or m.linkname or (m.isdir() and m.size):
                raise MirrorError(f"unsupported member type: {m.name}")
            check_headers(data, m)
            if t.pax_headers or set(m.pax_headers) - PAX_KEYS:
                raise MirrorError(f"unsupported pax header on member: {m.name}")

        def read(path):
            m = next((m for m in members if m.name == path), None)
            if m is None or not m.isfile():
                raise MirrorError(f"missing from package: {path}")
            return t.extractfile(m).read()

        # db signs the manifest hash so mirrors can recompress packages
        manifest = read(".MANIFEST")
        if hashlib.sha256(manifest).hexdigest() != entry["MANIFEST"]:
            raise MirrorError(".MANIFEST does not match the signed db")
        listed = {}
        for line in manifest.decode().splitlines():
            digest, path = line.split("  ", 1)
            listed[path] = digest
        for path, digest in listed.items():
            if hashlib.sha256(read(path)).hexdigest() != digest:
                raise MirrorError(f"checksum mismatch: {path}")
        for m in members:
            if m.name not in listed and m.name != ".MANIFEST" and not m.isdir():
                raise MirrorError(f"file not in manifest: {m.name}")
        # repack what we parsed, so the extractor never sees bytes we did not read
        out = io.BytesIO()
        with tarfile.open(fileobj=out, mode="w", format=tarfile.USTAR_FORMAT) as w:
            for m in members:
                w.addfile(m, t.extractfile(m) if m.isfile() else None)
    Path(tmp).write_bytes(out.getvalue())
    return sorted(set(listed) - METADATA)


def install(tmp, payload):
    work = tempfile.mkdtemp(dir=STAGING)
    try:
        subprocess.run(["/usr/bin/bsdtar", "-xf", tmp, "-C", work,
                        "--no-same-owner", "--no-same-permissions"], check=True)
        for rel in payload:
            src, dst = os.path.join(work, rel), os.path.join("/", rel)
            if not stat.S_ISREG(os.lstat(src).st_mode):
                raise MirrorError(f"{rel}: not a regular file after extraction")
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy(src, dst)
            print(f"  /{rel}")
        if os.path.isfile(os.path.join(work, ".INSTALL")):
            subprocess.run(["/bin/sh", "-c", ". ./.INSTALL && post_install"], cwd=work,
                           env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin"}, check=True)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main():
    os.umask(0o022)
    sys.stdout.reconfigure(line_buffering=True)
    args = sys.argv[1:]
    if args == ["list"]:
        for entry in load_db().values():
            print(f"{entry['NAME']} {entry['VERSION']}")
        return
    if len(args) != 2 or args[0] != "install" or not re.fullmatch(r"[a-z0-9-]+", args[1]):
        raise MirrorError("usage: mirror list | mirror install <name>")
    entry = load_db().get(args[1])
    if entry is None:
        raise MirrorError(f"unknown package: {args[1]}")
    tmp = snapshot(fetch(entry))
    try:
        install(tmp, verify(tmp, entry))
    finally:
        os.unlink(tmp)
    print(f"mirror: installed {entry['NAME']} {entry['VERSION']}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"mirror: error: {e}", file=sys.stderr)
        sys.exit(1)
