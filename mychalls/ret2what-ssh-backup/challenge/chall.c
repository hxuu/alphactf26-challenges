#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <inttypes.h>

// gcc -o chall chall.c -fno-pie -no-pie -Wl,-z,execstack

int main (int argc, char* args[]) {
	setbuf(stdin, NULL);
	setbuf(stdout, NULL);
	setbuf(stderr, NULL);
	
	puts("solve the chall to get the flag");

	char buf[0x10];
	printf("addr: %p\n", buf);

	uint64_t address, value;

    printf("Address: ");
    scanf("%" SCNx64, &address); // this reads hexadicaml 64 bits (ai gali khir mn %lx)

    printf("Value: ");
    scanf("%" SCNx64, &value);   // same here

    *(uint64_t *)(uintptr_t)address = value;
}
