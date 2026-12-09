import socket

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.bind(("0.0.0.0", 27015))

print("UDP server ready", flush=True)

while True:
    data, addr = sock.recvfrom(4096)
    sock.sendto(b"AlphaCTF UDP works!", addr)
