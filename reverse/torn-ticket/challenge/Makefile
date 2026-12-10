CC = gcc
PYTHON = python3
BUILD = build
ELF = $(BUILD)/torn-ticket
CORE = $(BUILD)/torn-ticket.core
ROOT = ..
FLAG = $(ROOT)/flag.txt
PACK = $(ROOT)/dist/torn-ticket.tar.gz
SOLVER = $(ROOT)/solution/solve.py

.PHONY: all check clean
all: $(PACK)

$(ELF): src/ticket.c Makefile
	mkdir -p $(BUILD)
	$(CC) -std=c11 -Wall -Wextra -Werror -O0 -g0 \
		-fno-inline -fno-omit-frame-pointer -fno-optimize-sibling-calls \
		-fno-pie -no-pie -o $@ $<

$(CORE): $(ELF) private/capture.py $(FLAG)
	$(PYTHON) private/capture.py $(ELF) $(FLAG) $@

$(PACK): $(ELF) $(CORE) player/PLAY.txt
	mkdir -p $(ROOT)/dist
	tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -czf $@ \
		-C $(abspath $(BUILD)) torn-ticket torn-ticket.core \
		-C $(abspath player) PLAY.txt

check: $(PACK) $(SOLVER)
	$(PYTHON) tests/check_release.py $(PACK) $(FLAG) $(SOLVER)

clean:
	rm -rf $(BUILD)
	rm -f $(PACK)
