CC      ?= cc
# -fno-inline-* keeps the small cache/TPM helpers as real functions so the
# binary handed to players is a usable reversing target.  Behaviour is
# unchanged; the deployed binary and the handout binary are the same build.
CFLAGS  ?= -O2 -g -Wall -Wextra -Werror -std=c11 \
           -fno-inline-functions-called-once -fno-inline-small-functions
LDLIBS  ?= -ltss2-esys -ltss2-tctildr -ltss2-rc

all: nvault

nvault: nvault.c
	$(CC) $(CFLAGS) -o $@ $< $(LDLIBS)

asan: nvault.c
	$(CC) $(CFLAGS) -fsanitize=address,undefined -fno-omit-frame-pointer -o nvault-asan $< $(LDLIBS)

clean:
	rm -f nvault nvault-asan

.PHONY: all clean asan
