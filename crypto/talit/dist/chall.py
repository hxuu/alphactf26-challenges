from Crypto.Util.number import getPrime, bytes_to_long
import FLAG

def blum_prime(bits):
    while True:
        p = getPrime(bits)
        if p % 4 == 3:
            return p

p = blum_prime(512)
q = blum_prime(512)
while q == p:
    q = blum_prime(512)
n = p * q

m = bytes_to_long(FLAG)
assert m < n and m * m > n

c = pow(m, 2, n)

with open("output.txt", "w") as f:
    f.write(f"p = {p}\n")
    f.write(f"q = {q}\n")
    f.write(f"n = {n}\n")
    f.write(f"c = {c}\n")

