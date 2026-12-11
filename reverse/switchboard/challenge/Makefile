SHELL := /bin/sh
CC := gcc
LD := ld
AS := as
OBJCOPY := objcopy
PYTHON := python3
CFLAGS := -m64 -Os -ffreestanding -fno-pic -fno-pie -fno-stack-protector -fcf-protection=none -fno-asynchronous-unwind-tables -fno-unwind-tables -mgeneral-regs-only -mno-red-zone -Wall -Wextra -Werror
WORKERS := permute add check
P := build/player
DIST := ../dist
FLAG := ../flag.txt
.DEFAULT_GOAL := release
.PHONY: release run check
release: $(DIST)/switchboard.tar.gz

build $(P) $(DIST):
	mkdir -p $@

build/boot.o: src/boot.S | build
	$(AS) --64 -o $@ $<
build/boot.bin: build/boot.o Makefile
	$(LD) -m elf_x86_64 --build-id=none -Ttext 0x7c00 -o build/boot.elf $<
	$(OBJCOPY) -O binary -j .text build/boot.elf $@
build/tables.inc: private/tables.py $(FLAG) | build
	$(PYTHON) $^ $@
build/shell.o: src/shell.c src/abi.h | build
	$(CC) $(CFLAGS) -fno-ipa-cp -c -o $@ $<
build/permute.o: ROLE := PERMUTE
build/add.o: ROLE := ADD
build/check.o: ROLE := CHECK
$(WORKERS:%=build/%.o): src/workers.S src/abi.h build/tables.inc
	$(CC) -m64 -Ibuild -D$(ROLE) -c -o $@ $<
build/%.bin: build/%.o src/user.ld
	$(LD) --build-id=none -T src/user.ld -o build/$*.elf $<
	$(OBJCOPY) -O binary build/$*.elf $@
build/images.o: src/images.S build/shell.bin $(WORKERS:%=build/%.bin)
	$(CC) -m64 -c -o $@ $<
build/kernel.o: src/kernel.c src/abi.h | build
	$(CC) $(CFLAGS) -c -o $@ $<
build/entry.o: src/entry.S | build
	$(CC) -m64 -c -o $@ $<
build/kernel.elf: build/entry.o build/kernel.o build/images.o src/kernel.ld
	$(LD) --build-id=none -T src/kernel.ld -o $@ $(filter %.o,$^)
build/kernel.bin: build/kernel.elf
	$(OBJCOPY) -O binary $< $@
$(P)/kernel.elf: build/kernel.elf | $(P)
	$(OBJCOPY) --strip-all $< $@
$(P)/switchboard.img: build/boot.bin build/kernel.bin | $(P)
	@test "$$(wc -c < build/boot.bin)" -eq 512 && test "$$(wc -c < build/kernel.bin)" -le 49152
	cat $^ > $@.tmp
	truncate -s 1M $@.tmp
	mv $@.tmp $@
$(P)/boot.sh: player/boot.sh | $(P)
	install -m 755 $< $@
$(P)/PLAY.txt: player/PLAY.txt | $(P)
	cp $< $@
$(DIST)/switchboard.tar.gz: $(P)/switchboard.img $(P)/kernel.elf $(P)/boot.sh $(P)/PLAY.txt | $(DIST)
	tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -czf $@ -C $(P) PLAY.txt boot.sh kernel.elf switchboard.img
run: release
	$(P)/boot.sh
check: $(DIST)/switchboard.tar.gz
	$(PYTHON) ../solution/check.py $<
