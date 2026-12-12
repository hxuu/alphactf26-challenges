# maynsach - solve

**Flag:** `Alphactf{git_m4_y3n5ach_w4l0u}`

```bash
unzip mayansach.zip && cd notes-app
git reflog               # shows the deleted branch commit "wip: admin panel config"
git show <hash>          # part 1: ADMIN_TOKEN = "Alphactf{git_m4"
git stash show -p        # part 2: DEBUG_KEY = "_y3n5ach"
git fsck --lost-found    # finds a dangling blob
git cat-file -p <blob>   # part 3: _w4l0u}
```
