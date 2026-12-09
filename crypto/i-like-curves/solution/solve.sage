# solve.sage -- reference solution
#
# 1. recognise reduced Mumford divisors  (u(x), v(x)),  deg u = 2,  v^2 = f mod u
#    and Cantor's addition law on J(C) for C : y^2 = f(x), deg f = 5
# 2. get N = #J(C)(F_p) ~ p^2 (Sage: HyperellipticCurve(f).jacobian().order())
# 3. Pohlig-Hellman + BSGS inside J(C)(F_p) with the challenge's own jacobian_add
# 4. derive the AES-128-CBC key from sha1(str(shared)) and decrypt
#
# Run:  sage solve.sage

from hashlib import sha1
from time import time
from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad

T_START = time()

# ---------------------------------------------------------------------------
# public data (p, f, G) and the transcript (A, B, iv, ct)
# ---------------------------------------------------------------------------
p = 276361910369
R.<x> = GF(p)[]
f = x^5 + 250688956284*x^4 + 244641419971*x^3 + 31895690217*x^2 + 237278165885*x + 4315821992
G = (x^2 + 210602561034*x + 186831591652, 220861730326*x + 250387128667)
A = (x^2 + 34954362342*x + 132357987212, 41542673512*x + 131613285110)
B = (x^2 + 160148095713*x + 113034782213, 190243458493*x + 190164507181)
iv = bytes.fromhex('ad6e13c1b0ce5eddd27a97c2b008fdc1')
ct = bytes.fromhex('5be803b371260d7806029c528b821938ecbeb1e5a0f200dad68ffa38ce5ff100d4644ca0103735d43f64ffdb1f8b0716189aa735dd94c517d7709d7740da23e5')

IDENTITY = (R(1), R(0))


# ---------------------------------------------------------------------------
# Cantor's group law on reduced divisors (identical to the challenge)
# ---------------------------------------------------------------------------
def jacobian_neg(D):
    return (D[0], (-D[1]) % D[0])


def jacobian_add(D1, D2):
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


def scalar_mul(D, n):
    if n < 0:
        D, n = jacobian_neg(D), -n
    Q, P = IDENTITY, D
    while n > 0:
        if n & 1:
            Q = jacobian_add(Q, P)
        P = jacobian_add(P, P)
        n >>= 1
    return Q


def to_key(D):
    """hashable, canonical form of a reduced divisor"""
    return (tuple(D[0].list()), tuple(D[1].list()))


# ---------------------------------------------------------------------------
# 1) group order  N = #J(C)(F_p)
#
# Natively:   N = HyperellipticCurve(f).jacobian().order()
# which sums the coefficients of the Frobenius polynomial computed by PARI's
# `hyperellcharpoly` (O(sqrt p): about 4 minutes for p ~ 2^39 on Sage 10.10).
# It only has to be done once, so the value is hardcoded below; set
# RECOMPUTE_N = True to run the native computation instead.
# ---------------------------------------------------------------------------
RECOMPUTE_N = False
N_HARDCODED = 76375909206222249662688     # = 2^5 * 3 * 13^2 * 16433 * 11817571 * 24241159

if RECOMPUTE_N:
    pari.allocatemem(4 * 10^9, silent=True)
    N = Integer(HyperellipticCurve(f).jacobian().order())
else:
    N = Integer(N_HARDCODED)
print(f"[*] #J(C)(F_p) = {N}   ({N.nbits()} bits, {time()-T_START:.2f}s)", flush=True)


# ---------------------------------------------------------------------------
# 2) exact order of G and its factorisation
# ---------------------------------------------------------------------------
def exact_order(D, group_order):
    ord_D = group_order
    for q, _ in factor(group_order):
        while ord_D % q == 0 and scalar_mul(D, ord_D // q) == IDENTITY:
            ord_D //= q
    return ord_D


order_G = exact_order(G, N)
fac_G = factor(order_G)
print(f"[*] ord(G) = {order_G} = {fac_G}   ({time()-T_START:.2f}s)", flush=True)


# ---------------------------------------------------------------------------
# 3) Pohlig-Hellman + baby-step giant-step: recover n_a with A = n_a * G
# ---------------------------------------------------------------------------
def bsgs(P, H, q):
    """solve k*P = H for 0 <= k < q (P of prime order q)"""
    m = isqrt(q) + 1
    baby = {}
    curr = IDENTITY
    for j in range(m):
        baby[to_key(curr)] = j
        curr = jacobian_add(curr, P)

    step = jacobian_neg(scalar_mul(P, m))
    gamma = H
    for i in range(m):
        k = to_key(gamma)
        if k in baby:
            return i * m + baby[k]
        gamma = jacobian_add(gamma, step)
    raise ValueError("DLP not found in subgroup")


def pohlig_hellman(G, A, order):
    rems, mods = [], []
    for q, e in factor(order):
        G_q = scalar_mul(G, order // q)                  # order q
        x_k = 0
        for k in range(e):
            diff = jacobian_add(A, jacobian_neg(scalar_mul(G, x_k)))
            H_k = scalar_mul(diff, order // (q^(k + 1)))
            x_k += bsgs(G_q, H_k, int(q)) * (q^k)
        rems.append(x_k)
        mods.append(q^e)
        print(f"    q^e = {q}^{e}: partial key = {x_k}   ({time()-T_START:.2f}s)", flush=True)
    sol = crt(rems, mods)
    if isinstance(sol, (tuple, list)):
        sol = sol[0]
    return Integer(sol)


n_a = pohlig_hellman(G, A, order_G)
assert scalar_mul(G, n_a) == A
print(f"[*] n_a = {n_a}   (checked n_a*G == A, {time()-T_START:.2f}s)", flush=True)

# ---------------------------------------------------------------------------
# 4) shared secret -> AES key -> flag
# ---------------------------------------------------------------------------
shared = scalar_mul(B, n_a)
key = sha1(str(shared).encode()).digest()[:16]
flag = unpad(AES.new(key, AES.MODE_CBC, iv).decrypt(ct), 16)
print(f"[*] shared secret divisor = {shared}", flush=True)
print(f"[*] AES-128-CBC key        = {key.hex()}", flush=True)
print(f"[+] flag: {flag.decode()}   ({time()-T_START:.2f}s)", flush=True)
