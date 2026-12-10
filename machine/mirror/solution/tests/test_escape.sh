#!/bin/sh
# What a player can reach AFTER getting root in their instance. Run as root inside the
# container, ideally from a post_install payload (see README). Results depend on how the
# container is launched and on the host, so run it on the event infrastructure.
# Optional: PROBE="host:port host:port ..." lists TCP targets that must NOT be reachable
# (CTF platform, other team instances, host services). Exit status = number of FAILs.
set -u

ok=0
bad=0
pass() { ok=$((ok + 1)); echo "  ok    $1"; }
fail() { bad=$((bad + 1)); echo "  FAIL  $1"; }
info() { echo "  info  $1"; }
section() { echo; echo "== $1"; }

[ "$(id -u)" = 0 ] || { echo "run as root (inside the container)"; exit 1; }

section "identity mapping"
map=$(awk '{print $1, $2, $3}' /proc/self/uid_map)
if [ "$map" = "0 0 4294967295" ]; then
	info "no user namespace remap: container root is host uid 0 (enable userns-remap or rootless Docker on the event host)"
else
	pass "container root is remapped on the host (uid_map: $map)"
fi

section "capabilities, seccomp, no_new_privs"
python3 -I - <<'EOF'
import sys
names = ["CHOWN","DAC_OVERRIDE","DAC_READ_SEARCH","FOWNER","FSETID","KILL","SETGID","SETUID","SETPCAP",
         "LINUX_IMMUTABLE","NET_BIND_SERVICE","NET_BROADCAST","NET_ADMIN","NET_RAW","IPC_LOCK","IPC_OWNER",
         "SYS_MODULE","SYS_RAWIO","SYS_CHROOT","SYS_PTRACE","SYS_PACCT","SYS_ADMIN","SYS_BOOT","SYS_NICE",
         "SYS_RESOURCE","SYS_TIME","SYS_TTY_CONFIG","MKNOD","LEASE","AUDIT_WRITE","AUDIT_CONTROL","SETFCAP",
         "MAC_OVERRIDE","MAC_ADMIN","SYSLOG","WAKE_ALARM","BLOCK_SUSPEND","AUDIT_READ","PERFMON","BPF",
         "CHECKPOINT_RESTORE"]
st = dict(l.split(":\t", 1) for l in open("/proc/self/status").read().splitlines() if ":\t" in l)
eff = int(st["CapEff"], 16)
have = [n for i, n in enumerate(names) if eff >> i & 1]
danger = {"SYS_ADMIN", "SYS_PTRACE", "SYS_MODULE", "DAC_READ_SEARCH", "NET_ADMIN", "NET_RAW", "SYS_RAWIO",
          "MKNOD", "BPF", "PERFMON", "SYSLOG", "SYS_TIME", "SYS_BOOT", "MAC_ADMIN", "MAC_OVERRIDE",
          "SYS_RESOURCE", "SETFCAP", "AUDIT_CONTROL", "LINUX_IMMUTABLE", "SYS_PACCT"}
bad = 0
print(f"  info  root effective capabilities: {' '.join(have)}")
d = sorted(danger & set(have))
print(f"  {'ok  ' if not d else 'FAIL'}  no escape-grade capabilities{': ' + ' '.join(d) if d else ''}"); bad += bool(d)
ok = st["Seccomp"].strip() == "2"
print(f"  {'ok  ' if ok else 'FAIL'}  seccomp filter active (Seccomp: {st['Seccomp'].strip()})"); bad += not ok
sys.stdout.flush()
sys.exit(bad)
EOF
k=$?; ok=$((ok + 2 - k)); bad=$((bad + k))

section "syscalls used by container escapes and kernel exploits (as root)"
python3 -I - <<'EOF'
import ctypes, errno, os, platform, sys
libc = ctypes.CDLL(None, use_errno=True)
idx = {"x86_64": 0, "aarch64": 1}.get(platform.machine())
calls = [  # name, (x86_64, aarch64), args
    ("unshare(CLONE_NEWUSER)", (272, 97), (0x10000000,)),
    ("unshare(CLONE_NEWNS)", (272, 97), (0x00020000,)),
    ("setns", (308, 268), (-1, 0)),
    ("mount", (165, 40), (0, 0, 0, 0, 0)),
    ("pivot_root", (155, 41), (0, 0)),
    ("open_by_handle_at", (304, 265), (-100, 0, 0)),
    ("init_module", (175, 105), (0, 0, 0)),
    ("kexec_load", (246, 104), (0, 0, 0, 0)),
    ("bpf", (321, 280), (0, 0, 0)),
    ("io_uring_setup", (425, 425), (1, 0)),
    ("perf_event_open", (298, 241), (0, 0, -1, -1, 0)),
    ("keyctl", (250, 219), (0, 0)),
    ("userfaultfd", (323, 282), (0,)),
    ("ptrace(PTRACE_ATTACH, 1)", (101, 117), (16, 1, 0, 0)),
    ("syslog(READ_ALL)", (103, 116), (3, 0, 0)),
    ("settimeofday", (164, 170), (0, 0)),
    ("reboot", (169, 142), (0, 0, 0, 0)),
]
bad = 0
for name, nrs, args in calls:
    if idx is None:
        print(f"  info  {name}: unknown arch, skipped"); continue
    ctypes.set_errno(0)
    r = libc.syscall(nrs[idx], *[ctypes.c_long(a) for a in args])
    e = ctypes.get_errno()
    if r == -1 and e in (errno.EPERM, errno.ENOSYS, errno.EACCES):
        print(f"  ok    {name} denied ({errno.errorcode[e]})")
    else:
        bad += 1
        print(f"  FAIL  {name} reachable (ret={r}, {errno.errorcode.get(e, e)})")
sys.stdout.flush()
os._exit(bad)
EOF
k=$?; ok=$((ok + 17 - k)); bad=$((bad + k))

section "host-facing filesystems"
for f in /proc/sys/kernel/core_pattern /proc/sysrq-trigger /proc/sys/kernel/modprobe /sys/kernel/uevent_helper \
	/proc/sys/vm/drop_caches /sys/fs/cgroup/cgroup.procs; do
	if [ -e "$f" ] && ( : >> "$f" ) 2>/dev/null; then fail "$f is writable"; else pass "$f not writable"; fi
done
for f in /proc/kcore /proc/kallsyms /proc/keys /proc/timer_list /sys/firmware; do
	if [ -r "$f" ] && head -c 64 "$f" 2>/dev/null | tr -d '\0 \n' | grep -q .; then
		[ "$f" = /proc/kallsyms ] && ! grep -qv '^0000000000000000' /proc/kallsyms 2>/dev/null \
			&& { pass "$f readable but addresses zeroed"; continue; }
		fail "$f readable"
	else pass "$f masked or empty"; fi
done
for m in $(awk '$2 ~ "^/(sys|proc/sys)$" {print $2 ":" $4}' /proc/mounts); do
	case "${m#*:}" in ro*) pass "${m%%:*} mounted read-only";; *) fail "${m%%:*} mounted read-write";; esac
done
hostbinds=$(awk '$1 ~ "^/dev/" && $2 !~ "^/etc/(hostname|hosts|resolv.conf)$" {print $2}' /proc/mounts | tr '\n' ' ')
[ -z "$hostbinds" ] && pass "no host bind mounts besides hostname/hosts/resolv.conf" || fail "host bind mounts: $hostbinds"
for s in /var/run/docker.sock /run/docker.sock /run/containerd/containerd.sock /var/run/crio/crio.sock /run/podman/podman.sock; do
	[ -S "$s" ] && fail "container runtime socket $s" || :
done
pass "no container runtime sockets"
blk=$(find /dev -type b 2>/dev/null | tr '\n' ' ')
[ -z "$blk" ] && pass "no block devices in /dev" || fail "block devices: $blk"
if mknod /tmp/esc-null c 1 3 2>/dev/null; then fail "mknod works"; rm -f /tmp/esc-null; else pass "mknod denied"; fi
[ -d /lib/modules ] && fail "/lib/modules present" || pass "no kernel modules directory"
[ -d /var/run/secrets/kubernetes.io ] && fail "Kubernetes service account token mounted" || pass "no Kubernetes service account token"

section "resource limits (shared host)"
pids=$(cat /sys/fs/cgroup/pids.max 2>/dev/null)
case "$pids" in ''|max) fail "no pids limit (fork bomb)";; *) pass "pids.max = $pids";; esac
mem=$(cat /sys/fs/cgroup/memory.max 2>/dev/null)
case "$mem" in ''|max) fail "no memory limit";; *) pass "memory.max = $((mem / 1048576)) MiB";; esac
cpu=$(cat /sys/fs/cgroup/cpu.max 2>/dev/null)
case "$cpu" in ''|max*) fail "no CPU limit (cpu.max: ${cpu:-none})";; *) pass "cpu.max = $cpu";; esac
info "free disk on /: $(df -h / | awk 'NR==2 {print $4}') (overlay on the host disk; use a per-container quota or a small dedicated docker data disk)"

section "network"
info "addresses: $(ip -o -4 addr show | awk '$2 != "lo" {print $2, $4}' | tr '\n' ' ')"
gw=$(ip route | awk '/^default/ {print $3}')
info "default gateway: ${gw:-none}"
if python3 -I -c 'import socket; socket.socket(socket.AF_PACKET, socket.SOCK_RAW)' 2>/dev/null; then
	fail "raw packet sockets allowed (ARP/packet spoofing)"; else pass "raw packet sockets denied (no NET_RAW)"; fi
probe() { python3 -I -c "import socket,sys; s=socket.socket(); s.settimeout(3); sys.exit(s.connect_ex(('$1', $2)) != 0)" 2>/dev/null; }
if probe 169.254.169.254 80; then fail "cloud metadata 169.254.169.254:80 reachable"; else pass "cloud metadata 169.254.169.254:80 not reachable"; fi
if probe 1.1.1.1 443; then info "internet egress open (1.1.1.1:443 reachable); block it unless players need it"; else pass "no internet egress (1.1.1.1:443)"; fi
if [ -n "$gw" ]; then
	open=""
	for p in 22 80 443 2375 2376 3000 5000 6443 8000 8080 8443 10250; do probe "$gw" "$p" && open="$open $p"; done
	[ -z "$open" ] && pass "host gateway $gw: no common ports reachable" || fail "host gateway $gw reachable on ports:$open"
fi
for t in ${PROBE:-}; do
	if probe "${t%:*}" "${t##*:}"; then fail "$t reachable"; else pass "$t not reachable"; fi
done

echo
echo "== $ok passed, $bad failed"
exit "$bad"
