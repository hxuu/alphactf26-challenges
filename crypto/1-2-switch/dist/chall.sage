from Crypto.Cipher import AES
from Crypto.Util.Padding import pad
from hashlib import sha256
import os

FLAG = os.getenv("FLAG", "Alphactf{DUMMY}").encode()

p = random_prime(2^256, lbound=2^255)
F = GF(p)
R.<x> = F[]

fs = []
orders = []

for _ in range(16):
    s = F.random_element()
    rho = Set(F.random_element() for _ in range(20))
    g = prod(x - r for r in rho)
    f = g^2 * (x + s)

    # The "curve": every pair (X, Y) with X, Y in F_p and Y^2 = f(X).
    # N is how many such pairs exist.
    N = len([(X, Y) for X in F for Y in F if Y^2 == f(X)])
    fs.append(f.list())
    orders.append(N)

key = sha256(",".join(map(str, orders)).encode()).digest()
ct = AES.new(key, AES.MODE_ECB).encrypt(pad(FLAG, 16))

print(f"p = {p}")
print(f"fs = {fs}")
print(f"ct = '{ct.hex()}'")
