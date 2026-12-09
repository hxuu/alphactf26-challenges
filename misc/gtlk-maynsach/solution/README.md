# gtlk maynsach - solve

**Flag:** `Alphactf{7sebt_kh14s?_g1t_m4_yns4ch}`
**Difficulty:** Medium-Hard
**Category:** Misc

The repo is broken (no `HEAD`, no reflog), a commit is hidden by `git replace`, and a pack has no index. The flag is split in three parts.

```bash
unzip gtlk_maynsach.zip && cd notes-app
git log                                    # fatal: not a git repository
echo "ref: refs/heads/main" > .git/HEAD    # HEAD was missing, recreate it

ls .git/refs/replace                       # git replace is hiding a commit
git --no-replace-objects log --stat        # real commit: "locked the vault..."
git --no-replace-objects show <hash>:notes.txt                # Alphactf{7sebt_kh14s?
git --no-replace-objects show <hash>:vault.zip > vault.zip    # needs a password

ls .git/objects/pack                       # one .pack has no .idx
git index-pack .git/objects/pack/pack-<hidden>.pack
git fsck --lost-found                      # dangling tree + dangling blob
git cat-file -p <blob>                     # "vault password: the id of the tree I left behind"

unzip -P <tree-hash> vault.zip             # flag.txt: _g1t_m4
git ls-tree <tree-hash>                    # file name: _yns4ch}
```

Concatenate: `Alphactf{7sebt_kh14s?` + `_g1t_m4` + `_yns4ch}`.

The handout `dist/gtlk_maynsach.zip` was built with the author's private `build.sh` (kept out of the repo). Checked from a fresh unzip of the handout: before `git index-pack`, `git fsck` shows no dangling objects.
