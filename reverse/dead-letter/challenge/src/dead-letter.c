#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/types.h>

static const uint8_t postmark[4] = {'P', 'O', 'S', 'T'};
static const uint8_t print_order[4] = {2, 0, 3, 1};
static const uint8_t filed_label[] = {
    0x23, 0x11, 0x3c, 0x23, 0x27, 0x31, 0x32, 0x2c,
    0x63, 0x2b, 0x27, 0x3f, 0x67, 0x24, 0x26, 0x22,
    0x3e, 0x3b, 0x65, 0x10, 0x23, 0x28, 0x29, 0x3a,
};

static int check_label(const char *label, size_t length) {
    if (length != sizeof(filed_label))
        return 0;

    for (size_t base = 0; base < length; base += 4) {
        uint8_t stamped[4];
        for (size_t i = 0; i < 4; ++i)
            stamped[i] = (uint8_t)label[base + i] ^ postmark[i];
        for (size_t i = 0; i < 4; ++i) {
            if (stamped[print_order[i]] != filed_label[base + i])
                return 0;
        }
    }
    return 1;
}

int main(void) {
    char *label = NULL;
    size_t capacity = 0;
    fputs("Parcel label: ", stdout);
    fflush(stdout);
    ssize_t length = getline(&label, &capacity, stdin);
    if (length > 0 && label[length - 1] == '\n')
        --length;
    if (length > 0 && label[length - 1] == '\r')
        --length;
    int accepted = length >= 0 && check_label(label, (size_t)length);
    free(label);
    puts(accepted ? "Cleared for dispatch." : "Return to sender.");
    return accepted ? EXIT_SUCCESS : EXIT_FAILURE;
}
