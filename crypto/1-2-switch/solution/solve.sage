from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad
from hashlib import sha256
from pathlib import Path

out_path = Path("dist/output.txt") if Path("dist/output.txt").exists() else Path("output.txt")
ns = {}
exec(out_path.read_text(), ns)
p = ns["p"]
fs = ns["fs"]
ct_hex = ns["ct"]

F = GF(p)
R.<x> = F[]

orders = []
for coeffs in fs:
    f = R(coeffs)
    fac = f.factor()
    lin = [h for h, e in fac if e == 1]      # (x + s)
    rho = [-h[0] for h, e in fac if e == 2]  # each (x - r) appears squared
    s = lin[0][0]
    t = sum(1 if (r + s).is_square() else -1 for r in rho)
    orders.append(p - t)

key = sha256(",".join(map(str, orders)).encode()).digest()
print(unpad(AES.new(key, AES.MODE_ECB).decrypt(bytes.fromhex(ct_hex)), 16).decode())
