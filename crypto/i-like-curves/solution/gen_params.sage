# gen_params.sage -- mine and verify the parameters of the challenge
#
#   C : y^2 = f(x) over F_p,  f monic of degree 5,  gcd(f, f') = 1
#   J = Jac(C), N = #J(C)(F_p) ~ p^2
#   G in J(C)(F_p) given by its reduced Mumford representation (u, v)
#
# Constraints enforced
#   * 2^38 < p < 2^40                        (N = #J ~ p^2 = 76..80 bits)
#   * 10^6 < qmax < 10^9, qmax = largest prime factor of N
#   * ord(G) itself has a prime factor > 10^6 (so Pohlig-Hellman really has to
#     run a BSGS over a >10^6 subgroup; G is not a "smooth cheat" generator)
#   * deg u = 2, u monic, deg v < 2, v^2 = f (mod u)
#   * Cantor's addition is cross-checked against SageMath's native Jacobian
#
# Cost: one candidate costs a PARI `hyperellcharpoly` run (Sage's
# HyperellipticCurve.jacobian().order()), i.e. about 4-5 minutes for a 39-bit p
# on SageMath 10.10. Roughly one random curve in ten satisfies the qmax window,
# so mining takes ~10 candidates. Run several copies in parallel:
#
#     for s in 1 2 3 4 5 6 7 8; do sage gen_params.sage $s > out_$s.txt & done
#
# Usage:  sage gen_params.sage [seed]
# Output: a parameter block (also written to params_<seed>.txt)

import sys
from time import time

SEED = int(sys.argv[1]) if len(sys.argv) > 1 else 0
set_random_seed(SEED)

LB_P = 2^38 + 1                 # 2^38 < p
UB_P = 2^38 + 2^32              # < p < 2^40, kept at the bottom of the range
QMIN = 10^6                     # smoothness window for #J
QMAX = 10^9

pari.allocatemem(4 * 10^9, silent=True)


def jacobian_add(D1, D2, f):
    """Cantor's algorithm, genus 2, reduced divisors of weight <= 2"""
    u1, v1 = D1
    u2, v2 = D2
    d1, e1, e2 = xgcd(u1, u2)
    d, c1, c2 = xgcd(d1, v1 + v2)
    s1, s2, s3 = c1 * e1, c1 * e2, c2
    u = (u1 * u2) // d^2
    v = ((s1 * u1 * v2 + s2 * u2 * v1 + s3 * (v1 * v2 + f)) // d) % u
    while u.degree() > 2:
        u = ((f - v^2) // u).monic()
        v = (-v) % u
    return (u, v)


def jacobian_neg(D):
    return (D[0], (-D[1]) % D[0])


def scalar_mul(D, n, f, IDENTITY):
    if n < 0:
        D, n = jacobian_neg(D), -n
    Q, P = IDENTITY, D
    while n > 0:
        if n & 1:
            Q = jacobian_add(Q, P, f)
        P = jacobian_add(P, P, f)
        n >>= 1
    return Q


attempt = 0
t_start = time()
while True:
    attempt += 1
    p = random_prime(UB_P, lbound=LB_P)
    R = GF(p)['x']
    x = R.gen()
    f = R([randint(1, p - 1) for _ in range(5)] + [1])      # monic, degree 5
    if gcd(f, f.derivative()) != 1:
        print(f"[{SEED}] try {attempt}: singular f, retry", flush=True)
        continue

    t0 = time()
    order = Integer(HyperellipticCurve(f).jacobian().order())
    t_order = time() - t0
    fac = factor(order)
    qmax = max(q for q, _ in fac)

    if not (QMIN < qmax < QMAX):
        print(f"[{SEED}] try {attempt}: p={p} N={order} qmax={qmax} "
              f"({t_order:.0f}s) -- rejected", flush=True)
        continue

    # --- build G from two distinct affine points on the curve --------------
    pts = []
    while len(pts) < 2:
        rx = GF(p).random_element()
        ry2 = f(rx)
        if ry2 != 0 and ry2.is_square():
            ry = ry2.sqrt()
            if all(px != rx for px, _ in pts):
                pts.append((rx, ry))

    (x1, y1), (x2, y2) = pts
    u = (x - x1) * (x - x2)
    v = y1 + ((y2 - y1) / (x2 - x1)) * (x - x1)
    assert u.is_monic() and u.degree() == 2 and v.degree() < 2
    assert (v^2 - f) % u == 0
    G = (u, v)
    IDENTITY = (R(1), R(0))

    # --- exact order of G ---------------------------------------------------
    order_G = order
    for q, _ in fac:
        while order_G % q == 0 and scalar_mul(G, order_G // q, f, IDENTITY) == IDENTITY:
            order_G //= q
    fac_G = factor(order_G)
    qmax_G = max(q for q, _ in fac_G)
    if qmax_G < QMIN:
        print(f"[{SEED}] try {attempt}: p={p} qmax={qmax} but ord(G) is smooth "
              f"({fac_G}) -- rejected", flush=True)
        continue

    # --- cross-check Cantor's law against SageMath's native Jacobian --------
    J = HyperellipticCurve(f).jacobian()
    Jp = J([u, v])                      # Sage validates v^2 = f (mod u)
    assert not Jp.is_zero()
    for k in [1, 2, 3, 5, 7, 11, 12345, order_G - 1, order_G,
              randint(2, order_G - 1), randint(2, order_G - 1)]:
        D = scalar_mul(G, k, f, IDENTITY)
        assert J([D[0], D[1]]) == k * Jp, f"Cantor mismatch at k = {k}"
    assert scalar_mul(G, order_G, f, IDENTITY) == IDENTITY
    k1, k2 = randint(1, order_G), randint(1, order_G)
    assert jacobian_add(scalar_mul(G, k1, f, IDENTITY),
                        scalar_mul(G, k2, f, IDENTITY), f) \
           == scalar_mul(G, k1 + k2, f, IDENTITY)

    out = []
    out.append(f"p = {p}")
    out.append(f"f = {f}")
    out.append(f"G = ({u}, {v})")
    out.append(f"N = {order}")
    out.append(f"N_factorisation = {fac}")
    out.append(f"order_G = {order_G}")
    out.append(f"order_G_factorisation = {fac_G}")
    text = "\n".join(out)
    print()
    print(f"# mined after {attempt} attempts in {time() - t_start:.0f}s "
          f"(J.order() took {t_order:.0f}s, p is {p.nbits()} bits, "
          f"N is {order.nbits()} bits)")
    print(text, flush=True)
    for name in (f"params_{SEED}.txt", "params.txt"):
        try:
            open(name, "w").write(text + "\n")
        except OSError:
            pass
    break
