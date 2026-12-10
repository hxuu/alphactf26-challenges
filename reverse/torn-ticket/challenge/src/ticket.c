#include <stdio.h>
#include <stdlib.h>

enum { MAX_PUNCHES = 512 };

static unsigned end_of_tape(void)
{
    return 1;
}

static unsigned unfold(unsigned depth)
{
    if (depth > MAX_PUNCHES)
        exit(EXIT_FAILURE);

    unsigned value;
    switch (getchar()) {
    case '0':
        value = unfold(depth + 1) << 1;
        break;
    case '1':
        value = (unfold(depth + 1) << 1) | 1u;
        break;
    case EOF:
    case '\n':
        if (!depth || depth % 8 || ferror(stdin))
            exit(EXIT_FAILURE);
        return end_of_tape();
    default:
        exit(EXIT_FAILURE);
    }

    if (value >= 0x100) {
        putchar(value & 0xff);
        return 1;
    }
    return value;
}

int main(void)
{
    /* The reader consumes each punch once. The captured stack is its record. */
    if (setvbuf(stdin, NULL, _IONBF, 0) != 0)
        return 1;
    unfold(0);
    return fflush(stdout) == EOF || ferror(stdout);
}
