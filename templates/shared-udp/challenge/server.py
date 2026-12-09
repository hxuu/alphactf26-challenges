import os
import socket
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
    sock.bind(('0.0.0.0', int(os.environ.get('PORT', '27015'))))
    print('AlphaCTF UDP starter ready', flush=True)
    while True:
        data, peer = sock.recvfrom(4096)
        sock.sendto(b'AlphaCTF UDP starter', peer)
