#!/bin/sh
# Known Linux privesc primitives that must NOT work. Run as builder inside the challenge
# container, on the real event host: kernel results depend on the host kernel and the
# Docker seccomp profile, not on the image. Exit status is the number of failed checks.
set -u

ok=0
bad=0
pass() { ok=$((ok + 1)); echo "  ok    $1"; }
fail() { bad=$((bad + 1)); echo "  FAIL  $1"; }
info() { echo "  info  $1"; }
section() { echo; echo "== $1"; }
absent() { if command -v "$1" >/dev/null 2>&1 || [ -e "$1" ]; then fail "$2: $1 present"; else pass "$2: $1 absent"; fi; }

[ "$(id -u)" = 1000 ] || { echo "run as builder"; exit 1; }

section "setuid binaries, file capabilities, writable paths"
suid=$(find / -xdev -perm /6000 -type f 2>/dev/null | sort | tr '\n' ' ')
[ "$suid" = "/usr/bin/sudo " ] && pass "only setuid binary is /usr/bin/sudo" || fail "setuid/setgid: $suid"
fcaps=$(python3 -I - <<'EOF'
import os
hits = []
for top in ("/usr", "/bin", "/sbin", "/lib", "/opt", "/etc"):
    for root, dirs, files in os.walk(top):
        for f in files:
            p = os.path.join(root, f)
            try:
                os.getxattr(p, "security.capability", follow_symlinks=False)
                hits.append(p)
            except OSError:
                pass
print(" ".join(hits))
EOF
)
[ -z "$fcaps" ] && pass "no files with capabilities (getcap-style)" || fail "file capabilities on: $fcaps"
writable=$(find / -xdev \( -path /proc -o -path /sys -o -path /dev -o -path /tmp -o -path /var/tmp \
	-o -path /home/builder -o -path /run -o -path /var/cache/mirror/pkg \
	-o -path /var/lib/jenkins \) -prune -o \
	-exec sh -c 'for f; do [ -w "$f" ] && echo "$f"; done' _ {} + 2>/dev/null | grep -v '^/var/cache/mirror/pkg$')
[ -z "$writable" ] && pass "nothing outside cache/tmp/home is writable" || fail "writable: $writable"
[ ! -w /etc/passwd ] && [ ! -r /etc/shadow ] && pass "/etc/passwd not writable, /etc/shadow not readable" || fail "passwd/shadow perms"

section "sudo"
info "$(sudo -V | head -n 1)"
rules=$(sudo -n -l 2>/dev/null | grep -E '^\s+\(' | sed 's/^ *//')
[ "$rules" = "(root) NOPASSWD: /usr/bin/mirror install *" ] && pass "only rule: $rules" || fail "unexpected sudo rules: $rules"
mkdir -p /tmp/pe-chroot/etc && echo 'passwd: /pe1337' > /tmp/pe-chroot/etc/nsswitch.conf && cp /etc/group /tmp/pe-chroot/etc/
out=$(sudo -n -R /tmp/pe-chroot /usr/bin/mirror install alpha-motd 2>&1) && fail "CVE-2025-32463 sudo -R accepted" \
	|| pass "CVE-2025-32463 (sudo --chroot): $(echo "$out" | tail -n 1)"
rm -rf /tmp/pe-chroot
ls /lib/libnss_* /usr/lib/libnss_* >/dev/null 2>&1 && fail "NSS modules present" || pass "no NSS modules (musl), nothing for a chroot nsswitch.conf to load"
sudo -n -h otherhost /bin/sh -c id >/dev/null 2>&1 && fail "CVE-2025-32462 sudo -h gave a shell" \
	|| pass "CVE-2025-32462 (sudo --host): rule is host ALL, -h grants nothing extra"
out=$(sudoedit -n -s '\' 2>&1); case "$out" in *usage:*|*"not allowed"*|*password*) pass "CVE-2021-3156 (Baron Samedit): $(echo "$out" | head -n 1)";; *) fail "sudoedit -s backslash: $out";; esac
EDITOR='vi -- /etc/shadow' sudoedit -n /etc/motd >/dev/null 2>&1 && fail "CVE-2023-22809 sudoedit allowed" \
	|| pass "CVE-2023-22809 (sudoedit EDITOR): no sudoedit rule"

section "userland components used by recent public exploits"
absent pkexec "CVE-2021-4034 PwnKit / polkit"
absent /usr/lib/polkit-1 "polkit"
absent dbus-daemon "D-Bus (CVE-2025-6018/6019 PAM+udisks chain)"
absent udisksd "udisks2"
absent /etc/pam.d "PAM"
absent screen "CVE-2025-23395 screen"
absent needrestart "CVE-2024-48990 needrestart"
if pgrep crond >/dev/null || [ -w /etc/crontabs ] || [ -w /etc/crontabs/root ] || [ -w /etc/periodic ]; then
	fail "cron: daemon running or crontabs writable"; else pass "cron: no daemon running, crontabs and periodic not writable"; fi
absent at "at"
absent /var/run/docker.sock "docker socket"
absent /run/docker.sock "docker socket"
absent gcc "compiler"
absent cc "compiler"
if ls /lib/ld-linux* /lib64/ld-linux* >/dev/null 2>&1; then fail "glibc loader present"; else
	pass "no glibc (CVE-2023-4911 Looney Tunables; CVE-2024-6387 regreSSHion is glibc-specific and fixed in openssh 9.7_p1-r4)"; fi
info "$(apk info -v 2>/dev/null | grep -E '^(musl|openssh-server|sudo|libarchive-tools|busybox)-[0-9]' | tr '\n' ' ')"

section "kernel attack surface from inside the container (seccomp, capabilities)"
info "kernel $(uname -r) $(uname -m) (shared with the host: keep the host patched)"
python3 -I - <<'EOF'
import ctypes, errno, os, platform, sys
libc = ctypes.CDLL(None, use_errno=True)
arch = platform.machine()
NR = {  # name: (x86_64, aarch64)
    "unshare(CLONE_NEWUSER)": (272, 97), "io_uring_setup": (425, 425), "bpf": (321, 280),
    "userfaultfd": (323, 282), "perf_event_open": (298, 241), "keyctl": (250, 219),
    "add_key": (248, 217), "open_by_handle_at": (304, 265), "mount": (165, 40),
    "kexec_load": (246, 104), "init_module": (175, 105),
}
why = {"unshare(CLONE_NEWUSER)": "nf_tables CVE-2024-1086, OverlayFS CVE-2023-0386, most namespace LPEs",
       "io_uring_setup": "io_uring LPE family", "bpf": "eBPF verifier LPEs",
       "userfaultfd": "race-widening for UAF exploits", "perf_event_open": "perf LPEs",
       "keyctl": "keyring LPEs", "add_key": "keyring LPEs", "open_by_handle_at": "shocker escape",
       "mount": "mount-based escapes", "kexec_load": "kernel replace", "init_module": "kernel modules"}
args = {"unshare(CLONE_NEWUSER)": (0x10000000,), "io_uring_setup": (1, 0), "bpf": (0, 0, 0),
        "userfaultfd": (0,), "perf_event_open": (0, 0, -1, -1, 0), "keyctl": (0, 0),
        "add_key": (0, 0, 0, 0, 0), "open_by_handle_at": (-100, 0, 0), "mount": (0, 0, 0, 0, 0),
        "kexec_load": (0, 0, 0, 0), "init_module": (0, 0, 0)}
idx = 0 if arch == "x86_64" else 1 if arch == "aarch64" else None
bad = 0
for name, nrs in NR.items():
    if idx is None:
        print(f"  info  {name}: unknown arch {arch}, skipped"); continue
    ctypes.set_errno(0)
    r = libc.syscall(nrs[idx], *[ctypes.c_long(a) for a in args[name]])
    e = ctypes.get_errno()
    # EPERM = seccomp/capability denial; EFAULT/EINVAL/EBADF mean the kernel accepted the call
    if r == -1 and e in (errno.EPERM, errno.ENOSYS, errno.EACCES):
        print(f"  ok    {name} blocked ({errno.errorcode[e]}): {why[name]}")
    else:
        bad += 1
        print(f"  FAIL  {name} reachable (ret={r}, {errno.errorcode.get(e, e)}): {why[name]}")
sys.stdout.flush()
os._exit(bad)
EOF
k=$?; ok=$((ok + 11 - k)); bad=$((bad + k))
for s in kernel/unprivileged_userns_clone user/max_user_namespaces kernel/unprivileged_bpf_disabled \
	vm/unprivileged_userfaultfd kernel/perf_event_paranoid kernel/kptr_restrict kernel/dmesg_restrict; do
	[ -r /proc/sys/$s ] && info "sysctl $s = $(cat /proc/sys/$s)"
done

section "capabilities (what root could do after the intended solve)"
python3 -I - <<'EOF'
import os, sys
names = ["CHOWN","DAC_OVERRIDE","DAC_READ_SEARCH","FOWNER","FSETID","KILL","SETGID","SETUID","SETPCAP",
         "LINUX_IMMUTABLE","NET_BIND_SERVICE","NET_BROADCAST","NET_ADMIN","NET_RAW","IPC_LOCK","IPC_OWNER",
         "SYS_MODULE","SYS_RAWIO","SYS_CHROOT","SYS_PTRACE","SYS_PACCT","SYS_ADMIN","SYS_BOOT","SYS_NICE",
         "SYS_RESOURCE","SYS_TIME","SYS_TTY_CONFIG","MKNOD","LEASE","AUDIT_WRITE","AUDIT_CONTROL","SETFCAP",
         "MAC_OVERRIDE","MAC_ADMIN","SYSLOG","WAKE_ALARM","BLOCK_SUSPEND","AUDIT_READ","PERFMON","BPF",
         "CHECKPOINT_RESTORE"]
st = dict(l.split(":\t") for l in open("/proc/self/status").read().splitlines() if l.startswith("Cap"))
eff, bnd = int(st["CapEff"], 16), int(st["CapBnd"], 16)
have = [n for i, n in enumerate(names) if bnd >> i & 1]
danger = {"SYS_ADMIN", "SYS_PTRACE", "SYS_MODULE", "DAC_READ_SEARCH", "NET_ADMIN", "SYS_RAWIO", "BPF", "PERFMON", "MKNOD", "NET_RAW"}
print(f"  {'ok  ' if eff == 0 else 'FAIL'}  builder effective capabilities: {eff:#x}")
print(f"  info  bounding set: {' '.join(have)}")
bad = sorted(danger & set(have))
print(f"  {'ok  ' if not bad else 'FAIL'}  no escape-grade capabilities in the bounding set{': ' + ' '.join(bad) if bad else ''}")
sys.exit((eff != 0) + bool(bad))
EOF
k=$?; ok=$((ok + 2 - k)); bad=$((bad + k))

echo
echo "== $ok passed, $bad failed"
exit "$bad"
