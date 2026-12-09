FLAG = b"crypto{<conceptual_placeholder>}"
n = int.from_bytes(FLAG, "big")

p = 7061562712246578112182511819548206723828834016268352503151821690416654076135427888227289560370728252361327278070844097225804102946318910672399187297021361

x, y = 1, 2
for _ in range(n):
    d = (-2*x + 2*y + 3) % p
    x = (2*x + y + 1)*pow(d, -1, p) % p
    y = (3*y + 1)*pow(d, -1, p) % p

print(f"xn = {x}")
print(f"yn = {y}")
