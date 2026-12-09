# messabihi's challenge - solve

**Flag:** `Alphactf{whos_jacob_anyways}`
**Difficulty:** Medium
**Category:** Crypto

Handout: `dist/chall.py` (the step and the start state) and `dist/output.txt`
(the state after `n` steps). `n = int.from_bytes(flag, "big")`, so `n < p`.

## Solve

The step is a linear map of `(x, y, z)`, written as three plain statements. Its
characteristic polynomial factors as `(x - 7)^2 (x - 3)` and the eigenvalue `7`
has a 2x2 Jordan block (the partner eigenvector is missing), so in the basis
`e1, e2, e3` with `T e1 = 7 e1`, `T e2 = 7 e2 + e1`, `T e3 = 3 e3`:

```
u_k = 7^k u0 + k 7^(k-1) w0        w_k = 7^k w0
u_k / w_k = u0/w0 + k/7     =>     n = 7 * (u_n/w_n - u_0/w0) mod p
```

So no discrete log is needed: `T^n` carries `n` linearly through the defect.
`p - 1` has a 256-bit prime factor, so Pohlig-Hellman over `F_p^*` is useless
anyway. `n` is 223 bits, so the published loop is the definition of the process,
not something you run.

```bash
sage solution/solve.sage       # -> Alphactf{whos_jacob_anyways}
```

The solver reads `dist/chall.py` and `dist/output.txt`, rebuilds the transition
from the three statements, computes the Jordan basis over `F_p`, recovers `n`,
and checks `T^n v0` against the published state.

## Notes

* `solution/solve.sage` depends on SageMath (matrix algebra over `F_p`).
* Regenerating the challenge (new prime, new transcript):
  `sage solutions/gen.sage 1` from the authoring tree; the step, the start state
  and `p` stay the same shape, only `p` and the final state change.
