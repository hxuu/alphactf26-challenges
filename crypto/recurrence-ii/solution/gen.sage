# gen.sage -- PRIVATE: writes partN/chall.py and partN/output.txt
#   sage gen.sage 1     -> ../part1_linear/
#   sage gen.sage 2     -> ../part2_revenge/
#
# Transition matrices (single digit entries, written as three plain statements
# in the handout, so the loop body IS the map):
#   part 1  [[7,1,0],[0,7,5],[0,0,3]]      eigenvalues 7,7,3   (2x2 Jordan block at 7)
#   part 2  [[2,1,1],[0,3,1],[-2,2,3]]     eigenvalues 3,3,2   (2x2 Jordan block at 3)
# p = 2kq+1 with a 256-bit prime q and q | ord of both eigenvalues, so the
# geometric parts are DLP-hard (no Pohlig-Hellman over F_p^*).

import os
import sys

part = int(sys.argv[1])

FLAG = {1: b"Alphactf{whos_jacob_anyways}",
        2: b"Alphactf{lifting_cords_to_the_limit}"}[part]
T = {1: [[7, 1, 0], [0, 7, 5], [0, 0, 3]],
     2: [[2, 1, 1], [0, 3, 1], [-2, 2, 3]]}[part]
EV = {1: (7, 3), 2: (3, 2)}[part]          # (double eigenvalue, single eigenvalue)
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", {1: "part1_linear", 2: "part2_revenge"}[part])

n = int.from_bytes(FLAG, "big")
lam1, lam2 = EV

# ---- 512-bit p = 2kq + 1 with q | ord(lam1) and q | ord(lam2) --------------
while True:
    q = random_prime(2^256 - 1, lbound=2^255)
    while True:
        p = 2 * ZZ.random_element(2^254, 2^255) * q + 1
        if p.nbits() == 512 and is_prime(p):
            break
    F = GF(p)
    if F(lam1)^((p - 1) // q) != 1 and F(lam2)^((p - 1) // q) != 1:
        break
print(f"p = {p}  ({p.nbits()} bits)")
print(f"q = {q}  ({q.nbits()} bits)  q | p-1: {(p - 1) % q == 0}")
print("q | ord(lam1):", F(lam1)^((p - 1) // q) != 1,
      "  q | ord(lam2):", F(lam2)^((p - 1) // q) != 1)
assert n < p

M = matrix(F, T)
assert M.charpoly() == (M.charpoly().parent().gen() - F(lam1))^2 * (M.charpoly().parent().gen() - F(lam2))
assert (M - lam1 * identity_matrix(F, 3)).rank() == 2          # genuine Jordan block

# ---- start state: small numbers, non-zero secondary coordinate -------------
def flat(v):
    return sum([[c] * 1 for c in v], [])

if part == 1:
    for cand in [(1, 2, 3), (1, 3, 2), (2, 1, 3), (3, 1, 2), (2, 3, 1), (1, 2, 4), (4, 2, 1)]:
        V0 = vector(F, cand)
        B = M - lam1 * identity_matrix(F, 3)
        e2 = [v for v in (B * B).right_kernel().basis() if B * v != 0][0]
        e1 = B * e2
        e3 = (M - lam2 * identity_matrix(F, 3)).right_kernel().basis()[0]
        P = matrix(F, 3, 3, list(e1) + list(e2) + list(e3)).transpose()
        u0, w0, t0 = P.inverse() * V0
        if w0 != 0:
            break
    Vn = M^n * V0
    un, wn, tn = P.inverse() * Vn
    n_rec = ZZ(lam1 * (un / wn - u0 / w0)) % p
    print("start:", cand, " w0 != 0:", w0 != 0, " recovered n:", n_rec == n)
    assert n_rec == n
    script = f'''FLAG = b"crypto{{<conceptual_placeholder>}}"
n = int.from_bytes(FLAG, "big")

p = {p}

x, y, z = {cand[0]}, {cand[1]}, {cand[2]}
for _ in range(n):
    x = (7*x + y) % p
    y = (7*y + 5*z) % p
    z = (3*z) % p

print(f"vn = ({{x}}, {{y}}, {{z}})")
'''
    output = f"vn = ({Vn[0]}, {Vn[1]}, {Vn[2]})\n"
else:
    for cand in [(1, 2), (2, 1), (1, 3), (3, 1), (2, 3), (3, 2), (1, 4), (4, 1)]:
        V0 = vector(F, [cand[0], cand[1], 1])
        B = M - lam1 * identity_matrix(F, 3)
        e2 = [v for v in (B * B).right_kernel().basis() if B * v != 0][0]
        e1 = B * e2
        e3 = (M - lam2 * identity_matrix(F, 3)).right_kernel().basis()[0]
        P = matrix(F, 3, 3, list(e1) + list(e2) + list(e3)).transpose()
        u0, w0, t0 = P.inverse() * V0
        if w0 != 0:
            break
    Vn = M^n * V0
    assert Vn[2] != 0
    xn, yn = Vn[0] / Vn[2], Vn[1] / Vn[2]
    un, wn, tn = P.inverse() * vector(F, [xn, yn, 1])
    n_rec = ZZ(lam1 * (un / wn - u0 / w0)) % p
    print("start:", cand, " w0 != 0:", w0 != 0, " Z_n != 0:", Vn[2] != 0, " recovered n:", n_rec == n)
    assert n_rec == n
    script = f'''FLAG = b"crypto{{<conceptual_placeholder>}}"
n = int.from_bytes(FLAG, "big")

p = {p}

x, y = {cand[0]}, {cand[1]}
for _ in range(n):
    d = (-2*x + 2*y + 3) % p
    x = (2*x + y + 1)*pow(d, -1, p) % p
    y = (3*y + 1)*pow(d, -1, p) % p

print(f"xn = {{x}}")
print(f"yn = {{y}}")
'''
    output = f"xn = {xn}\nyn = {yn}\n"

open(os.path.join(OUT, "chall.py"), "w").write(script)
open(os.path.join(OUT, "output.txt"), "w").write(output)
print("wrote", os.path.join(OUT, "chall.py"))
print("T =", T, " eigenvalues:", lam1, lam1, lam2)
print("n =", n)
