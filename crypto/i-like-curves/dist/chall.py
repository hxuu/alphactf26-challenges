import os
from hashlib import sha1
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad


p = 276361910369
R.<x> = GF(p)[]
f = x^5 + 250688956284*x^4 + 244641419971*x^3 + 31895690217*x^2 + 237278165885*x + 4315821992
G = (x^2 + 210602561034*x + 186831591652, 220861730326*x + 250387128667)

# group order 
N = 76375909206222249662688   


IDENTITY = (R(1), R(0))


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
    Q, P = IDENTITY, D
    while n > 0:
        if n & 1:
            Q = jacobian_add(Q, P)
        P = jacobian_add(P, P)
        n >>= 1
    return Q


def main():

    n_a = randint(2, p^2 - 1)
    n_b = randint(2, p^2 - 1)

    A = scalar_mul(G, n_a)         
    while A == IDENTITY:            
        n_a = randint(2, p^2 - 1)
        A = scalar_mul(G, n_a)
    B = scalar_mul(G, n_b)          
    while B == IDENTITY:
        n_b = randint(2, p^2 - 1)
        B = scalar_mul(G, n_b)

    shared = scalar_mul(B, n_a)   


    key = sha1(str(shared).encode()).digest()[:16]
    iv = os.urandom(16)
    ct = AES.new(key, AES.MODE_CBC, iv).encrypt(pad(FLAG, 16))

    print(f"p  = {p}")
    print(f"f  = {f}")
    print(f"G  = {G}")
    print(f"A  = {A}")
    print(f"B  = {B}")
    print(f"iv = {iv.hex()!r}")
    print(f"ct = {ct.hex()!r}")


FLAG = b"crypto{????????????????????????????????}"
for _cand in ("flag.txt", os.path.join(os.path.dirname(os.path.abspath(__file__)), "flag.txt")):
    if os.path.exists(_cand):
        FLAG = open(_cand, "rb").read().strip()
        break

main()
