# maynsach - solve

**Flag:** `Alphactf{git_m4_y3n5ach_w4l0u}`
**Difficulty:** Easy
**Category:** Misc

The flag is split in three parts. None of them ever touched `main`. The keys in the visible history on `main` are decoys.

```bash
unzip mayansach.zip && cd notes-app
cat SECURITY.md          # keys committed to main are revoked -> look elsewhere

git reflog               # deleted branch: "wip: admin panel config"
git show <hash>          # ADMIN_TOKEN = "Alphactf{git_m4"

git stash show -p        # DEBUG_KEY = "_y3n5ach"

git fsck --lost-found    # dangling blob <hash>
git cat-file -p <hash>   # backup of old secret: _w4l0u}
```

Concatenate: `Alphactf{git_m4` + `_y3n5ach` + `_w4l0u}`.

The handout `dist/mayansach.zip` was built with the author's private `build.sh` (kept out of the repo). Checked from a fresh unzip of the handout.
