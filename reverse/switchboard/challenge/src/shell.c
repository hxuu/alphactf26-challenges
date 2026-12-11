#include <stdbool.h>
#include <stddef.h>
#include "abi.h"

static inline long request(long op, long arg, const void *buf, size_t size) {
    __asm__ volatile ("syscall" : "+a"(op) : "D"(arg), "S"(buf), "d"(size)
                      : "rcx", "r11", "cc", "memory");
    return op;
}
__attribute__((noinline)) static long send_token(long slot, const void *buf, size_t size) {
    return request(SYS_SEND, slot, buf, size);
}
static void print(const char *text) {
    size_t n = 0;
    while (text[n]) n++;
    request(SYS_WRITE, 0, text, n);
}
static bool equal(const char *a, const char *b) {
    while (*a && *a == *b) { a++; b++; }
    return *a == *b;
}
static bool unlock_command(const char *s) {
    const char prefix[] = "unlock ";
    for (size_t i = 0; i < sizeof(prefix) - 1; i++)
        if (s[i] != prefix[i]) return false;
    return true;
}
__attribute__((section(".entry"),noreturn)) void _start(void) {
    char line[80];
    bool recovery = false, after_cr = false;
    print("\r\nSwitchboard / amd64\r\n");
    for (;;) {
        print(recovery ? "recovery> " : "restricted> ");
        size_t used = 0;
        bool overflow = false;
        for (;;) {
            char c = (char)request(SYS_GETC, 0, 0, 0);
            if (after_cr && c == '\n') { after_cr = false; continue; }
            after_cr = c == '\r';
            if (c == '\r' || c == '\n') { print("\r\n"); break; }
            if (c == 8 || c == 127) {
                if (used && !overflow) { used--; print("\b \b"); }
            } else if (c >= 32 && c <= 126) {
                if (used + 1 < sizeof(line) && !overflow) {
                    line[used++] = c;
                    request(SYS_WRITE, 0, &c, 1);
                } else overflow = true;
            }
        }
        line[used] = 0;
        if (overflow) { print("line too long\r\n"); continue; }
        if (!used) continue;
        if (equal(line, "help")) {
            print(recovery ? "help  status  lock\r\n" : "help  status  unlock <token>\r\n");
        } else if (equal(line, "status")) {
            print(recovery ? "mode: recovery\r\n" : "mode: restricted\r\n");
        } else if (recovery && equal(line, "lock")) {
            recovery = false;
        } else if (!recovery && unlock_command(line)) {
            if (used != 7 + MESSAGE_SIZE) { print("expected 32 bytes\r\n"); continue; }
            recovery = send_token(7, line + 7, MESSAGE_SIZE) == 1;
            print(recovery ? "recovery online\r\n" : "denied\r\n");
        } else print("unknown command\r\n");
    }
}
