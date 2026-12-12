# gtlk maynsach - solve

**Flag:** `Alphactf{7sebt_kh14s?_g1t_m4_yns4ch}`

```bash
unzip gtlk_maynsach.zip && cd notes-app
echo "ref: refs/heads/main" > .git/HEAD                       # HEAD is missing, recreate it
ls .git/refs/replace                                          # a commit is hidden with git replace
git --no-replace-objects log --oneline                        # shows the real commit "locked the vault..."
git --no-replace-objects show <hash>:notes.txt                # part 1: Alphactf{7sebt_kh14s?
git --no-replace-objects show <hash>:vault.zip > vault.zip    # password-protected zip
git index-pack .git/objects/pack/pack-<no-idx>.pack           # index the pack that has no .idx
git fsck --lost-found                                         # dangling tree + dangling blob
git cat-file -p <blob>                                        # hint: password is the tree id
unzip -P <tree-hash> vault.zip && cat flag.txt                # part 2: _g1t_m4
git ls-tree <tree-hash>                                       # part 3 is the file name: _yns4ch}
```
