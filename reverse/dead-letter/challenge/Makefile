CC ?= cc

.PHONY: all
all: dist/dead-letter

dist/dead-letter: src/dead-letter.c
	mkdir -p $(@D)
	$(CC) $(CPPFLAGS) $(CFLAGS) -std=c11 -O0 -Wall -Wextra -Wpedantic $< $(LDFLAGS) -o $@
