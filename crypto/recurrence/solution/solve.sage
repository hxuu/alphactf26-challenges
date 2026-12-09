# solve.sage -- PRIVATE reference solution
#   sage solution/solve.sage      (run from the challenge directory)
#
# The step is a linear map whose double eigenvalue sits in a 2x2 Jordan block, so
# in the basis (e1, e2, e3) with (T - l1) e2 = e1:
#     u_k = l1^k u0 + k l1^(k-1) w0,   w_k = l1^k w0
#     n = l1 * (u_n/w_n - u_0/w_0)  mod p
# Part 2 only publishes the projective point, and u_k/w_k is scale invariant.
# No discrete log: p-1 has a 256-bit prime factor.

import os
import re
import sys
from time import time

T0 = time()
part = 1
T = [[7, 1, 0], [0, 7, 5], [0, 0, 3]]
START = (1, 2, 3)

base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dist")
src = open(os.path.join(base, "chall.py")).read()
out = open(os.path.join(base, "output.txt")).read()
p = Integer(re.search(r"^p = (\d+)$", src, re.M).group(1))
F = GF(p)
print("[*] p has", p.nbits(), "bits")

M = matrix(F, T)
cp = M.charpoly()
roots = cp.roots()
assert len(roots) == 2 and sorted(e for _, e in roots) == [1, 2], roots
lam1 = [r for r, e in roots if e == 2][0]
lam2 = [r for r, e in roots if e == 1][0]
print("[*] eigenvalues:", lam1, "(double),", lam2)

B = M - lam1 * identity_matrix(F, 3)
e2 = [v for v in (B * B).right_kernel().basis() if B * v != 0][0]
e1 = B * e2
e3 = (M - lam2 * identity_matrix(F, 3)).right_kernel().basis()[0]
assert M * e1 == lam1 * e1 and M * e2 == lam1 * e2 + e1 and M * e3 == lam2 * e3
P = matrix(F, 3, 3, list(e1) + list(e2) + list(e3)).transpose()
Pin = P.inverse()

if part == 1:
    assert f"x, y, z = {START[0]}, {START[1]}, {START[2]}" in src
    V0 = vector(F, START)
    VN = vector(F, [int(v) for v in re.search(r"\((\d+), (\d+), (\d+)\)", out).groups()])
else:
    assert f"x, y = {START[0]}, {START[1]}" in src
    V0 = vector(F, [START[0], START[1], 1])
    xn = int(re.search(r"^xn = (\d+)$", out, re.M).group(1))
    yn = int(re.search(r"^yn = (\d+)$", out, re.M).group(1))
    assert "d = (-2*x + 2*y + 3) % p" in src
    VN = vector(F, [xn, yn, 1])

u0, w0, _ = Pin * V0
un, wn, _ = Pin * VN
n = ZZ(lam1 * (un / wn - u0 / w0)) % p
print("[*] n =", n, "(", n.nbits(), "bits )")

assert 0 <= n < p
Vn = M^n * V0
if part == 1:
    assert Vn == VN, "n does not reproduce the published state"
else:
    assert Vn[2] != 0 and Vn[0] / Vn[2] == VN[0] and Vn[1] / Vn[2] == VN[1]

flag = int(n).to_bytes((int(n).bit_length() + 7) // 8, "big")
print(f"[+] flag: {flag.decode()}   ({time()-T0:.2f}s)")
