# mirror package format

Internal reference for AlphaCorp Release Engineering. Applies to `mirror` 1.x.

## Overview

Packages are built in CI, signed offline and published to the internal repository at
`/srv/mirror/repo`. Hosts install them with `mirror install <name>`. Build agents in the
`builder` group may pre-seed `/var/cache/mirror/pkg` with package files they already have,
which saves bandwidth on large rollouts. A cached file is used only if it passes the same
verification as a freshly fetched one.

## Trust chain

```
/etc/mirror/trusted.pub   ed25519 public key (release key)
    verifies core.db.sig over core.db
core.db                   signed index: name, version, filename, manifest hash
    %MANIFEST% = sha256 of the package's .MANIFEST
.MANIFEST                 inside the package: sha256 of every other file
.PKGINFO, .INSTALL, payload
```

### Why the index signs the manifest, not the archive

Mirrors are allowed to recompress packages (for example to a different xz preset) without
access to the release key. The archive bytes therefore change between mirrors, while the
content does not. Signing the hash of `.MANIFEST` covers every file in the package, since the
manifest lists the hash of each one, and stays valid across recompression.

## Package archive

File name: `<name>-<version>.pkg.tar.xz`. A tar archive (ustar or pax), compressed into a
single xz stream. All member paths are relative. Only regular files and directories are
allowed.

| Member      | Required | Contents                                                     |
|-------------|----------|--------------------------------------------------------------|
| `.PKGINFO`  | yes      | `key = value` lines: pkgname, pkgver, pkgdesc, builddate, packager |
| `.MANIFEST` | yes      | one line per file, see below                                 |
| `.INSTALL`  | no       | POSIX sh script defining `post_install()`                    |
| payload     | no       | files under `usr/`, `etc/` or `opt/`                         |

### .MANIFEST

One line for every file in the package except `.MANIFEST` itself, sorted by path:

```
<sha256 hex>  <path>
```

(two spaces between hash and path). Directories are not listed.

### .INSTALL

Sourced by `/bin/sh` after the payload is installed, then `post_install` is called. It runs
as root, from the package's staging directory, with a minimal `PATH`. Keep it short:
creating state directories, refreshing caches, and similar tasks.

## Index: core.db

Plain text, one block per package, blocks separated by a blank line:

```
%NAME%
alpha-motd
%VERSION%
1.2.0
%FILENAME%
alpha-motd-1.2.0.pkg.tar.xz
%MANIFEST%
<sha256 of the package's .MANIFEST>
```

`core.db.sig` is the base64-encoded raw ed25519 signature over the exact bytes of `core.db`.
`trusted.pub` is the base64-encoded raw 32-byte ed25519 public key.

## Install procedure

1. Verify `core.db` against `trusted.pub`. Abort on failure.
2. Look up the package. Use the cached file if present, otherwise copy it from the repo.
3. Take a private copy of the package file. All later steps read only that copy.
4. Verify the copy:
   - the file is exactly one complete xz stream, and the tar inside ends cleanly (only
     zero padding after the last member)
   - every member path is relative, contains no `..`, and is a regular file or directory
   - the sha256 of `.MANIFEST` equals `%MANIFEST%` from the signed index
   - every file listed in `.MANIFEST` is present and has the listed hash
   - no file is present that the manifest does not list
5. Extract into a root-only staging directory, copy the payload into `/`, run
   `post_install` if `.INSTALL` is present, and remove the staging directory.

## Building packages

Release Engineering builds packages with `build_repo.py` on the offline signing host. The
release key never leaves that host.
