# mekri's revenge - solve

**Flag:** `Alphactf{lifting_cords_to_the_limit}`
**Difficulty:** Medium
**Category:** Crypto

Handout: `dist/chall.py` and `dist/output.txt`. Same idea as Recurrence, but the
state is a projective point: each step is

```
(X, Y, Z) -> (2X + Y + Z, 3Y + Z, -2X + 2Y + 3Z)
(x, y) = (X/Z, Y/Z)
```

so only `(x_n, y_n)` is published and the scale `Z` is hidden. The lift has
characteristic polynomial `(x - 3)^2 (x - 2)` with a 2x2 Jordan block at `3`.

## Solve

In the Jordan basis `e1, e2, e3` of the lift (`T e1 = 3 e1`, `T e2 = 3 e2 + e1`,
`T e3 = 2 e3`):

```
u_k = 3^k u0 + k 3^(k-1) w0        w_k = 3^k w0
u_k / w_k = u0/w0 + k/3
```

The ratio is unchanged by the unknown scaling, so

```
n = 3 * (u_n/w_n - u_0/w0) mod p
```

evaluated on `(x0, y0, 1)` and `(xn, yn, 1)`. `n` is 287 bits. `p - 1` has a
256-bit prime factor, so a discrete log in `F_p^*` is not an option.

```bash
sage solution/solve.sage       # -> Alphactf{lifting_cords_to_the_limit}
```

The solver reads `dist/chall.py` and `dist/output.txt`, builds the lift from the
three statements, does the Jordan decomposition, recovers `n`, and checks that
the normalized lift of `(x0, y0, 1)` gives `(xn, yn)`.

## Notes

* `Z_n != 0` was checked when the transcript was generated; intermediate `Z_i`
  may vanish, which is why the solver works with the lift and not the
  projective map.
