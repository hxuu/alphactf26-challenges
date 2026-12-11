# usage: gnusparse.py <signed alpha-motd .pkg.tar.xz> <out.pkg.tar.xz>
# Only the genuine .INSTALL header is changed: GNU magic + old-sparse map on a type '0' member.
# tarfile: plain regular file, hashes the genuine bytes. libarchive (header_gnutar): reads the
# sparse map for ANY typeflag and rebuilds "sh\n" from pieces of the genuine script.
import lzma, sys
src, out = sys.argv[1:3]
raw = bytearray(lzma.decompress(open(src, "rb").read()))
off = 0
while raw[off:off + 9] != b".INSTALL\0":
    size = int(raw[off + 124:off + 136].rstrip(b"\0 ") or b"0", 8)
    off += 512 + (size + 511) // 512 * 512
h = raw[off:off + 512]; size = int(h[124:136].rstrip(b"\0 "), 8)
G = bytes(raw[off + 512:off + 512 + size])
i = G.index(b"sh"); j = G.index(b"\n", i)
chunks = [(3, i), (0, 2), (3, j - i - 2), (2, size - j)]  # junk, "sh", junk, "\n"+rest; sum == size
assert all(o + n <= size for o, n in chunks)
assert h[345] == 0 and not any(h[345:500])          # tarfile prefix stays empty
h[257:265] = b"ustar  \0"
for k, (o, n) in enumerate(chunks):
    p = 386 + 24 * k
    h[p:p + 12] = b"%011o\0" % o; h[p + 12:p + 24] = b"%011o\0" % n
h[148:156] = b" " * 8; h[148:156] = b"%06o\0 " % sum(h)
raw[off:off + 512] = h
open(out, "wb").write(lzma.compress(bytes(raw), format=lzma.FORMAT_XZ))
