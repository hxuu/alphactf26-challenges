#!/bin/sh
set -eu
image_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec qemu-system-x86_64 -machine pc -cpu qemu64 -accel tcg -smp 1 -m 32M \
    -drive "file=$image_dir/switchboard.img,format=raw,if=ide,snapshot=on" \
    -boot order=c -nic none -display none -monitor none -serial stdio -no-reboot "$@"
