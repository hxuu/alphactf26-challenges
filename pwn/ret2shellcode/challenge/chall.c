#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#include <stdint.h>

// gcc -o chall chall.c -no-pie -fno-stack-protector -Wl,-z,noexecstack -Wl,--build-id=none

#define PAGE_SIZE 4096
#define BUF_SIZE 64
#define READ_SIZE (BUF_SIZE + 16)

static void read_exact(int fd, void *buf, size_t len) {
    char *p = buf;
    while (len > 0) {
        ssize_t n = read(fd, p, len);
        if (n <= 0)
            exit(1);
        p += n;
        len -= n;
    }
}

void vuln(void) {
    char buf[BUF_SIZE];
    read_exact(0, buf, READ_SIZE);
}

int main(void) {
    setbuf(stdin, NULL);
    setbuf(stdout, NULL);
    setbuf(stderr, NULL);

    void *page = mmap(NULL, PAGE_SIZE, PROT_READ | PROT_WRITE | PROT_EXEC,
                      MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (page == MAP_FAILED)
        return 1;

    printf("shellcode page: %p\n", page);

    printf("shellcode length: ");
    uint32_t len;
    read_exact(0, &len, sizeof(len));
    if (len > PAGE_SIZE)
        return 1;

    printf("shellcode: ");
    read_exact(0, page, len);

    printf("overflow: ");
    vuln();
    return 0;
}
