#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "abi.h"

enum { TASK_COUNT = 4, SLOT_COUNT = 8, PAGE_SIZE = 4096 };
enum { USER_CODE = 0x400000, USER_STACK = 0x407000 };
enum { PRESENT = 1, WRITE = 2, USER = 4, HUGE = 128 };
#define NX (UINT64_C(1) << 63)

struct frame {
    uint64_t r15, r14, r13, r12, r10, r9, r8, rbp, rdi, rsi, rdx, rbx, rax;
    uint64_t rip, cs, flags, rsp, ss;
};
_Static_assert(sizeof(struct frame) == 144, "keep in sync with entry.S");

struct address_space {
    uint64_t pml4[512], pdpt[512], pd[512], pt[512];
    uint8_t stack[PAGE_SIZE];
};
struct task {
    struct frame frame;
    struct address_space *space;
    struct task *endpoints[SLOT_COUNT], *caller;
    bool pending;
    uint8_t message[MESSAGE_SIZE];
};
struct image {
    const uint8_t *page;
    uint8_t routes[SLOT_COUNT];    /* zero = disconnected, otherwise task index + 1 */
};
extern const uint8_t page_shell[], page_add[], page_check[], page_permute[];
static const struct image images[TASK_COUNT] = {
    {page_shell,   {[7] = 4}},
    {page_add,     {[7] = 3}},
    {page_check,   {0}},
    {page_permute, {[7] = 2}},
};
static struct address_space spaces[TASK_COUNT] __attribute__((aligned(PAGE_SIZE)));
static struct task tasks[TASK_COUNT], *current;
extern void syscall_entry(void), fault_entry(void);
extern void restore_frame(struct frame *) __attribute__((noreturn));

static inline void out8(uint16_t port, uint8_t byte) {
    __asm__ volatile ("outb %0,%1" : : "a"(byte), "Nd"(port));
}
static inline uint8_t in8(uint16_t port) {
    uint8_t byte;
    __asm__ volatile ("inb %1,%0" : "=a"(byte) : "Nd"(port));
    return byte;
}
static void serial_init(void) {
    out8(0x3f9, 0); out8(0x3fb, 0x80);
    out8(0x3f8, 1); out8(0x3f9, 0);
    out8(0x3fb, 3); out8(0x3fa, 7); out8(0x3fc, 3);
}
static void put_byte(uint8_t byte) {
    while (!(in8(0x3fd) & 0x20)) {}
    out8(0x3f8, byte);
}
void kernel_fault(void) {
    const char *message = "\r\nKernel fault.\r\n";
    while (*message) put_byte(*message++);
    for (;;) __asm__ volatile ("hlt");
}
struct gate {
    uint16_t low, cs;
    uint8_t ist, type;
    uint16_t mid;
    uint32_t high, reserved;
} __attribute__((packed));
static struct gate idt[256];
static void install_idt(void) {
    uintptr_t address = (uintptr_t)fault_entry;
    for (size_t i = 0; i < 256; i++) {
        idt[i] = (struct gate){address, 8, 0, 0x8e, address >> 16, address >> 32, 0};
    }
    struct __attribute__((packed)) { uint16_t limit; uintptr_t base; } idtr =
        {sizeof(idt) - 1, (uintptr_t)idt};
    __asm__ volatile ("lidt %0" : : "m"(idtr));
}
static void write_msr(uint32_t index, uint64_t value) {
    __asm__ volatile ("wrmsr" : : "c"(index), "a"((uint32_t)value), "d"((uint32_t)(value >> 32)));
}
static void activate(struct task *task) {
    current = task;
    __asm__ volatile ("mov %0,%%cr3" : : "r"(task->space->pml4) : "memory");
}
static bool in_page(uintptr_t address, size_t length, uintptr_t base) {
    return length <= PAGE_SIZE && address >= base && address - base <= PAGE_SIZE - length;
}
static bool readable(uintptr_t address, size_t length) {
    return in_page(address, length, USER_CODE) || in_page(address, length, USER_STACK);
}
static void copy_message(uint8_t *destination, const uint8_t *source) {
    for (unsigned i = 0; i < MESSAGE_SIZE; i++) destination[i] = source[i];
}

/* A synchronous call transfers the CPU directly to the receiver. Only the
   matching reply resumes the caller, including when a worker forwards a call. */
static __attribute__((noinline)) void send_message(struct frame *f) {
    if (f->rdi >= SLOT_COUNT || f->rdx != MESSAGE_SIZE || !readable(f->rsi, MESSAGE_SIZE)) return;
    struct task *receiver = current->endpoints[f->rdi];
    if (!receiver || receiver->caller || receiver->pending) return;
    copy_message(receiver->message, (const uint8_t *)f->rsi);
    receiver->pending = true;
    receiver->caller = current;
    activate(receiver);
}
struct frame *dispatch(const struct frame *incoming) {
    struct frame *f = &current->frame;
    *f = *incoming;
    uint64_t operation = f->rax;
    f->rax = UINT64_MAX;
    switch (operation) {
    case SYS_GETC:
        if (current == tasks) {
            while (!(in8(0x3fd) & 1)) {}
            f->rax = in8(0x3f8);
        }
        break;
    case SYS_WRITE:
        if (current == tasks && readable(f->rsi, f->rdx)) {
            const uint8_t *bytes = (const void *)f->rsi;
            for (size_t i = 0; i < f->rdx; i++) put_byte(bytes[i]);
            f->rax = f->rdx;
        }
        break;
    case SYS_SEND:
        send_message(f);
        break;
    case SYS_RECV:
        if (current->pending && in_page(f->rdi, MESSAGE_SIZE, USER_STACK)) {
            copy_message((uint8_t *)f->rdi, current->message);
            current->pending = false;
            f->rax = MESSAGE_SIZE;
        }
        break;
    case SYS_REPLY:
        if (current->caller && !current->pending) {
            struct task *caller = current->caller;
            current->caller = NULL;
            caller->frame.rax = f->rdi;
            f->rax = 0;
            activate(caller);
        }
        break;
    }
    return &current->frame;
}

void kernel_main(void) {
    serial_init();
    install_idt();
    write_msr(0xc0000081, (UINT64_C(0x10) << 48) | (UINT64_C(8) << 32));
    write_msr(0xc0000082, (uintptr_t)syscall_entry);
    write_msr(0xc0000084, 0x700); /* mask TF, IF, DF on entry */
    for (size_t i = 0; i < TASK_COUNT; i++) {
        struct task *task = &tasks[i];
        struct address_space *space = &spaces[i];
        task->space = space;
        const unsigned user_table = PRESENT | WRITE | USER;
        space->pml4[0] = (uintptr_t)space->pdpt | user_table;
        space->pdpt[0] = (uintptr_t)space->pd | user_table;
        space->pd[0] = PRESENT | WRITE | HUGE;  /* supervisor identity mapping */
        space->pd[2] = (uintptr_t)space->pt | user_table;
        space->pt[0] = (uintptr_t)images[i].page | PRESENT | USER;
        space->pt[7] = (uintptr_t)space->stack | user_table | NX;
        for (size_t slot = 0; slot < SLOT_COUNT; slot++) {
            unsigned route = images[i].routes[slot];
            if (route) task->endpoints[slot] = &tasks[route - 1];
        }
        task->frame = (struct frame){.rip = USER_CODE, .cs = 0x23, .flags = 2,
            .rsp = USER_STACK + PAGE_SIZE - 8, .ss = 0x1b};
    }
    activate(&tasks[0]);
    restore_frame(&current->frame);
}
