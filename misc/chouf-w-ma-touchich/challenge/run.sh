#!/bin/sh
# Per-connection wrapper.
# The root filesystem is read-only and only /tmp is writable, so each
# connection gets a private copy of the flag in its own directory: a player
# with code execution can't delete or edit the flag for other teams.
ulimit -t 5           # 5s CPU time  -> kills 9**9**9**9 style DoS
ulimit -v 262144      # 256 MB address space (pod memory limit is 256Mi)
D="$(mktemp -d /tmp/chouf.XXXXXX)" || exit 1
printf '%s\n' "$FLAG" > "$D/flag.txt"
cd "$D"
env -u FLAG timeout -s KILL 10 python3 -u -I -B /app/server.py
rm -rf "$D"
