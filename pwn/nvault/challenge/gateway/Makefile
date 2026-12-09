CC      ?= cc
CFLAGS  ?= -O2 -g -Wall -Wextra -Werror -std=c11

all: tpmgw

tpmgw: tpmgw.c
	$(CC) $(CFLAGS) -o $@ $<

clean:
	rm -f tpmgw broker-asan

.PHONY: all clean
