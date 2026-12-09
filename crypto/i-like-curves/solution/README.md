# I like curves - solve

**Flag:** `Alphactf{what?_what_curves_did_you_think_i_was_talking_about?}`
**Difficulty:** Medium
**Category:** Crypto

**Handout:** `dist/output.txt` (the transcript) and `dist/chall.py` (the generator,
which also spells out the group law). No service, no network.

## The object

`output.txt` publishes `p`, a monic degree-5 polynomial `f`, a generator `G`, both
public keys `A`, `B`, plus `iv` and `ct`. Every element is a pair of polynomials
`(u, v)` with

```
u monic, deg u = 2,  deg v < 2,  v^2 = f (mod u)
```

That is a reduced divisor in Mumford representation on the genus-2 hyperelliptic
curve `C : y^2 = f(x)`, so the group is `J(C)(F_p)` with Cantor's addition law
(the `jacobian_add` of `chall.py`). `#J(C)(F_p) ~ p^2`, i.e. 77 bits, and it is
not `F_p^*` and not an elliptic curve.

## Steps

1. Read the order straight off the handout: `chall.py` publishes
   `N = 76375909206222249662688 = 2^5 * 3 * 13^2 * 16433 * 11817571 * 24241159`.
   Without it: `HyperellipticCurve(f).jacobian().order()` in SageMath takes about
   4 minutes at this size (PARI `hyperellcharpoly`, `O(sqrt p)`; needs
   `pari.allocatemem(4*10^9)`).
2. Compute the exact order of `G`: `ord(G) = N / 16 = 4773494325388890603918`,
   `= 2 * 3 * 13^2 * 16433 * 11817571 * 24241159`.
3. Pohlig-Hellman over those prime powers, one BSGS per prime with the challenge's
   own `jacobian_add` (largest prime 24241159, so `isqrt(q) ~ 5000` baby steps),
   then CRT. Result: `n_a` with `n_a * G == A`.
4. `shared = n_a * B`, `key = sha1(str(shared)).digest()[:16]`, AES-128-CBC
   decrypt with the printed `iv`, strip PKCS#7 padding.

`str(shared)` is SageMath's string of the `(u, v)` tuple, e.g. the published `A`:
`'(x^2 + 34954362342*x + 132357987212, 41542673512*x + 131613285110)'`.

## Reproduce

```bash
# sagemath with pycryptodome (see the author's Dockerfile)
docker run --rm -u 0 -v "$PWD/solution":/work -w /work ctfsage:latest sage /work/solve.sage
# -> [+] flag: Alphactf{what?_what_curves_did_you_think_i_was_talking_about?}   (0.20s)
```

`solution/solve.sage` has the transcript baked in and runs in 0.2 s of Sage time
(about 5 s wall including startup). It recomputes the order only if
`RECOMPUTE_N = True` is set (4 min). `solution/gen_params.sage` is the miner that
produced `p`, `f` and `G`; it cross-checks the mined Cantor addition against
SageMath's native Jacobian.

## Shortcut a Sage user will find

Once the curve is identified, the whole DLP is one call, because the order is
public:

```python
J = HyperellipticCurve(f).jacobian()
n_a = discrete_log(J(A), J(G), ord=N, operation='+')   # 0.4 s
```

`J(A).discrete_log(...)` does not exist, and `discrete_log` without `ord` raises
`NotImplementedError`. `ord=` must be a multiple of `ord(G)`, not just of
`ord(A)` (`J(A).order()` gives `ord(G)/2` and can yield a wrong shared secret).

## Checks run

- `python tools/challenge.py check crypto/i-like-curves --konata` passes.
- `python tools/challenge.py check --konata` passes repository-wide.
- Handout reviewed: `dist/` contains no flag, no solution, no mining code; the
  placeholder `crypto{...}` in `dist/chall.py` is the dummy flag.
- Solve verified against the shipped `dist/output.txt`, not against a locally
  regenerated transcript.
- `dist/chall.py` is Sage source: Sage does not preparse `.py` files, so it is run
  as `sage chall.sage` (rename) or simply read. `sage chall.py` stops at
  `R.<x> = GF(p)[]`.
