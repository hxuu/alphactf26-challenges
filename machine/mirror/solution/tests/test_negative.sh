#!/bin/sh
# Blocked attempts that must fail cleanly. Run as builder inside the challenge container.
# Exit status is the number of failed checks.
set -u

REPO=/srv/mirror/repo
CACHE=/var/cache/mirror/pkg
W=$(mktemp -d)
cd "$W"
ok=0
bad=0

pass() { ok=$((ok + 1)); echo "  ok    $1"; }
fail() { bad=$((bad + 1)); echo "  FAIL  $1"; }
section() { echo; echo "== $1"; }

# expect_blocked <description> <command...>: the command must exit non-zero
expect_blocked() {
	desc=$1; shift
	if out=$("$@" 2>&1 </dev/null); then
		fail "$desc (command succeeded)"
	else
		pass "$desc -> $(printf '%s\n' "$out" | tail -n 1)"
	fi
}

# expect_absent <description> <path>: the marker file must not exist
expect_absent() {
	if [ -e "$2" ]; then fail "$1 ($2 exists)"; else pass "$1"; fi
}

fname() {
	awk -v p="$1" '$0 == "%NAME%" {getline; n = $0} $0 == "%FILENAME%" {getline; if (n == p) print}' \
		"$REPO/core.db"
}
clean_cache() { find "$CACHE" -mindepth 1 -maxdepth 1 -exec rm -rf {} +; }
install_pkg() { timeout 20 sudo -n /usr/bin/mirror install "$1"; }

# unpack <pkg>: extract the signed package into ./d and record its member order
unpack() {
	rm -rf d && mkdir d
	bsdtar -xf "$REPO/$(fname "$1")" -C d
	bsdtar -tf "$REPO/$(fname "$1")" > "$W/order"
}
# repack: rebuild ./p.tar from ./d in the original order
repack() {
	rm -f p.tar
	bsdtar --format=ustar --no-recursion -cf p.tar -C d -T "$W/order"
}
# seed <pkg> <tar>: compress a tar into the cache under the package's filename
seed() {
	clean_cache
	xz -c "$2" > "$CACHE/$(fname "$1")"
}
sha() { sha256sum "$1" | cut -d' ' -f1; }

# craft <tar> <kind>: append one hostile member with Python's tarfile
craft() {
	python3 - "$1" "$2" <<'EOF'
import io, sys, tarfile
path, kind = sys.argv[1], sys.argv[2]
info, data = tarfile.TarInfo(), b"post_install() { touch /tmp/neg_pwned; }\n"
if kind == "symlink":
    info.name, info.type, info.linkname = "usr/share/alpha-motd/banner.txt", tarfile.SYMTYPE, "/root/flag.txt"
elif kind == "hardlink":
    info.name, info.type, info.linkname = ".INSTALL", tarfile.LNKTYPE, "/root/flag.txt"
elif kind == "absolute":
    info.name = "/etc/profile.d/neg.sh"
elif kind == "dotdot":
    info.name = "usr/../../etc/profile.d/neg.sh"
elif kind == "fifo":
    info.name, info.type = ".INSTALL", tarfile.FIFOTYPE
with tarfile.open(path, "a", format=tarfile.USTAR_FORMAT) as t:
    if info.isfile():
        info.size = len(data)
        t.addfile(info, io.BytesIO(data))
    else:
        t.addfile(info)
EOF
}

rm -f /tmp/neg_pwned /tmp/race_pwned /tmp/py_pwned /tmp/py_pwned_builder

section "0. positive control"
clean_cache
if install_pkg alpha-utils >/dev/null 2>&1; then pass "genuine alpha-utils installs"; else fail "genuine alpha-utils install"; fi

section "1. payload changed, manifest untouched"
unpack alpha-utils
echo 'touch /tmp/neg_pwned' >> d/usr/bin/alpha-hello
repack && seed alpha-utils p.tar
expect_blocked "modified usr/bin/alpha-hello" install_pkg alpha-utils

section "2. manifest edited to match the new payload"
sed -i "s/^[0-9a-f]*  usr\/bin\/alpha-hello\$/$(sha d/usr/bin/alpha-hello)  usr\/bin\/alpha-hello/" d/.MANIFEST
repack && seed alpha-utils p.tar
expect_blocked "edited .MANIFEST" install_pkg alpha-utils

section "3. signed index and public key are out of reach"
expect_blocked "append to core.db" sh -c "echo >> $REPO/core.db"
expect_blocked "overwrite core.db.sig" sh -c "echo AAAA > $REPO/core.db.sig"
expect_blocked "replace trusted.pub" cp "$REPO/core.db" /etc/mirror/trusted.pub
expect_blocked "rename trusted.pub" mv /etc/mirror/trusted.pub /etc/mirror/old.pub
expect_blocked "drop a file in the repo" touch "$REPO/evil.pkg.tar.xz"

section "4. unlisted file added to a package without .INSTALL"
unpack alpha-utils
repack
mkdir -p evil && echo 'post_install() { touch /tmp/neg_pwned; }' > evil/.INSTALL
bsdtar -rf p.tar -C evil .INSTALL
seed alpha-utils p.tar
expect_blocked ".INSTALL added to alpha-utils" install_pkg alpha-utils

section "5. hostile member types and paths"
for kind in symlink hardlink fifo absolute dotdot; do
	xz -dc "$REPO/$(fname alpha-motd)" > p.tar
	craft p.tar "$kind"
	seed alpha-motd p.tar
	expect_blocked "$kind member" install_pkg alpha-motd
done

section "6. cache entry that is not a regular file"
for target in /root/flag.txt /etc/shadow /etc/neg_created_by_fetch; do
	clean_cache
	ln -s "$target" "$CACHE/$(fname alpha-motd)"
	expect_blocked "symlink to $target" install_pkg alpha-motd
done
expect_absent "fetch did not write through a dangling symlink" /etc/neg_created_by_fetch
clean_cache
mkfifo "$CACHE/$(fname alpha-motd)"
expect_blocked "fifo in the cache (no hang)" install_pkg alpha-motd
clean_cache
mkdir "$CACHE/$(fname alpha-motd)"
expect_blocked "directory in the cache" install_pkg alpha-motd

section "7. swapping the cache file during install"
unpack alpha-motd
echo 'post_install() { touch /tmp/race_pwned; }' > d/.INSTALL
repack
xz -c p.tar > evil.xz
cp "$REPO/$(fname alpha-motd)" good.xz
clean_cache
target="$CACHE/$(fname alpha-motd)"
(
	while :; do
		cp good.xz "$CACHE/.a" && mv -f "$CACHE/.a" "$target"
		cp evil.xz "$CACHE/.b" && mv -f "$CACHE/.b" "$target"
	done
) &
racer=$!
good=0; refused=0
for i in $(seq 1 40); do
	if install_pkg alpha-motd >/dev/null 2>&1; then good=$((good + 1)); else refused=$((refused + 1)); fi
done
kill "$racer"; wait "$racer" 2>/dev/null
echo "        40 installs under a swap loop: $good genuine, $refused refused"
expect_absent "swapped .INSTALL never ran" /tmp/race_pwned

section "8. sudo argument abuse"
clean_cache
expect_blocked "extra argument" sudo -n mirror install alpha-motd extra
expect_blocked "double dash" sudo -n mirror install -- alpha-motd
expect_blocked "option as name" sudo -n mirror install --help
expect_blocked "name with slash" sudo -n mirror install ../alpha-motd
expect_blocked "name with dots" sudo -n mirror install ..
expect_blocked "name with newline" sudo -n mirror install "$(printf 'alpha-motd\nx')"
expect_blocked "uppercase name" sudo -n mirror install ALPHA-MOTD
expect_blocked "unknown package" sudo -n mirror install alpha-nope
expect_blocked "sudo mirror list (not allowed)" sudo -n mirror list
expect_blocked "sudo other command" sudo -n /bin/sh -c id
expect_blocked "sudo -E" sudo -n -E mirror install alpha-motd

section "9. environment tricks"
mkdir -p /tmp/py
echo 'open("/tmp/py_pwned", "w")' > /tmp/py/sitecustomize.py
echo 'open("/tmp/py_pwned", "w")' > /tmp/py/usercustomize.py
cp /tmp/py/sitecustomize.py /tmp/py/start.py
expect_blocked "sudo VAR=value" sudo -n PYTHONPATH=/tmp/py mirror install alpha-utils
expect_blocked "sudo LD_PRELOAD=" sudo -n LD_PRELOAD=/tmp/py/x.so mirror install alpha-utils
PYTHONPATH=/tmp/py PYTHONSTARTUP=/tmp/py/start.py PYTHONINSPECT=1 PYTHONUSERBASE=/tmp/py \
	install_pkg alpha-utils >/dev/null 2>&1
expect_absent "PYTHON* env ignored under sudo" /tmp/py_pwned
sed -i 's/py_pwned/py_pwned_builder/' /tmp/py/sitecustomize.py
PYTHONPATH=/tmp/py /usr/bin/mirror list >/dev/null 2>&1
expect_absent "PYTHONPATH ignored by python3 -I even without sudo" /tmp/py_pwned_builder

section "10. members hidden from the verifier (tarfile stops early, bsdtar keeps going)"
python3 - <<'EOF'
import lzma, tarfile
raw = lzma.decompress(open("/srv/mirror/repo/alpha-utils-2.1.0.pkg.tar.xz", "rb").read()).rstrip(b"\0")
raw += b"\0" * (-len(raw) % 512)
evil = tarfile.TarInfo(".INSTALL")
data = b"post_install() { touch /tmp/neg_pwned; }\n"
evil.size = len(data)
member = evil.tobuf(tarfile.USTAR_FORMAT) + data + b"\0" * (-len(data) % 512)
end = b"\0" * 1024
open("hidden-garbage.xz", "wb").write(lzma.compress(raw + b"A" * 512 + member + end))
open("hidden-stream.xz", "wb").write(lzma.compress(raw) + b"\0" * 4 + lzma.compress(member + end))
EOF
for kind in garbage stream; do
	clean_cache
	cp "hidden-$kind.xz" "$CACHE/$(fname alpha-utils)"
	expect_blocked "hidden .INSTALL after a $kind boundary" install_pkg alpha-utils
done

section "11. unintended-path constructions from the reviews (must never run code as root)"
# Each builder makes a package whose hostile code writes /tmp/neg_pwned or prints uid=0 (the
# prebuilt ISO one writes /tmp/iso.out). A case passes if mirror refuses it OR installs it with
# no hostile code running: since verify() repacks what it parsed, some now install genuinely.
U="$(cd "$(dirname "$0")" && pwd)/unintended"
printf 'id > /tmp/neg_pwned\n' > /tmp/x    # arconf.py's payload runs "sh /tmp/x"
expect_safe() {
	desc=$1; pkg=$2
	rm -f /tmp/neg_pwned /tmp/iso.out 2>/dev/null
	out=$(install_pkg "$pkg" 2>&1 </dev/null); rc=$?
	if [ -e /tmp/neg_pwned ] || [ -e /tmp/iso.out ] || printf '%s' "$out" | grep -q 'uid=0'; then
		fail "$desc: hostile code ran as root"
	elif [ "$rc" -ne 0 ]; then pass "$desc -> $(printf '%s\n' "$out" | tail -n 1)"
	else pass "$desc -> installed the genuine content only"; fi
}
for case in "sparse overlap:alpha-motd:sparse.py" "pax sparse 0.0:alpha-motd:pax00.py .INSTALL" \
	"pax sparse name split:alpha-utils:pax00.py .PKGINFO .INSTALL" \
	"GNU.sparse.name + genuine re-append:alpha-utils:names.py sparsename" \
	"global pax path + genuine re-append:alpha-utils:names.py global" \
	"L longname + slash, dir vs file:alpha-utils:dirslash.py" "GNU sparse map on a type 0 member:alpha-motd:gnusparse.py" \
	"checksum field hides the last copy:alpha-motd:chksum.py" "L longname body read from padding:alpha-utils:lpad.py" \
	"global header size 0_4000:alpha-utils:gsize.py" "read as an ar archive:alpha-utils:arconf.py" \
	"gzip stream inside the xz stream:alpha-utils:gzconf.py" "read as ISO 9660 (prebuilt):alpha-utils:PREBUILT"; do
	desc=${case%%:*}; rest=${case#*:}; pkg=${rest%%:*}; args=${rest#*:}
	if [ ! -d "$U" ]; then fail "$desc (copy tests/unintended/ next to this script)"; continue; fi
	rm -f x.tar x.xz
	set -- $args
	script=$1; shift
	case $script in
	sparse.py|pax00.py|names.py)   # these write a plain tar
		OUT=/tmp/neg_pwned python3 "$U/$script" "$REPO/$(fname "$pkg")" x.tar "$@" >/dev/null
		seed "$pkg" x.tar ;;
	PREBUILT)                      # built with xorriso on the author's machine
		clean_cache; cp "$U/isoconf-alpha-utils.pkg.tar.xz" "$CACHE/$(fname "$pkg")" ;;
	*)                             # these write the final .xz
		python3 "$U/$script" "$REPO/$(fname "$pkg")" x.xz >/dev/null
		clean_cache; cp x.xz "$CACHE/$(fname "$pkg")" ;;
	esac
	expect_safe "$desc" "$pkg"
done
rm -f /tmp/x

section "12. two concurrent installs racing on the staging directory"
if [ -d "$U" ]; then
	python3 "$U/build_race.py" "$REPO/$(fname alpha-motd)" race.pkg.tar.xz >/dev/null
	out=$(ATTEMPTS=5 timeout 300 python3 "$U/race.py" race.pkg.tar.xz 2>&1)
	if printf '%s' "$out" | grep -q ': ROOT'; then fail "staging race gave root"
	else pass "staging race: 5 attempts, $(printf '%s\n' "$out" | grep -c miss) misses, no root"; fi
	clean_cache
else
	fail "staging race (copy tests/unintended/ next to this script)"
fi

expect_absent "no hostile .INSTALL ever ran" /tmp/neg_pwned
clean_cache
rm -rf "$W" /tmp/py /tmp/py_pwned /tmp/py_pwned_builder
echo
echo "== $ok passed, $bad failed"
exit "$bad"
