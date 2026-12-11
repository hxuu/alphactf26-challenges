.intel_syntax noprefix
.section .text
.code16
.global _start
_start:
    ljmp 0, real_start
real_start:
    cli
    xor ax, ax
    mov ds, ax
    mov es, ax
    mov ss, ax
    mov sp, 0x7c00
    cld
    sti
    mov si, OFFSET disk_packet
    mov ah, 0x42
    int 0x13
    jc disk_error
    cli
    xor ax, ax
    mov es, ax
    mov di, 0x1000
    mov cx, 0x1800
    rep stosw
    mov DWORD PTR es:[0x1000], 0x2003
    mov DWORD PTR es:[0x2000], 0x3003
    mov DWORD PTR es:[0x3000], 0x0083
    lgdt [gdt_ptr]
    mov eax, cr4
    or eax, 0x20
    mov cr4, eax
    mov eax, 0x1000
    mov cr3, eax
    mov ecx, 0xc0000080
    rdmsr
    or eax, 0x901               # long mode, NX, SYSCALL
    wrmsr
    mov eax, cr0
    or eax, 0x80010001          # paging, supervisor write protect, protected mode
    mov cr0, eax
    ljmp 0x08, long_start
disk_error:
    mov ax, 0x0e45
    int 0x10
1:  hlt
    jmp 1b
.code64
long_start:
    mov ax, 0x10
    mov ds, ax
    mov es, ax
    mov ss, ax
    mov ax, 0x28
    ltr ax
    mov rsp, 0x90000
    mov eax, 0x10000
    jmp rax
.balign 8
gdt:
    .quad 0, 0x00af9a000000ffff, 0x00cf92000000ffff
    .quad 0x00cff2000000ffff, 0x00affa000000ffff
    .word tss_end - tss - 1, tss
    .byte 0, 0x89, 0, 0
    .quad 0
gdt_ptr:
    .word . - gdt - 1
    .long gdt
.balign 8
tss:
    .long 0
    .quad 0x8f000               # RSP0 for CPL3 faults
    .space 90
    .word tss_end - tss         # I/O bitmap outside TSS limit
tss_end:
.balign 4
disk_packet:
    .byte 16, 0
    .word 96, 0, 0x1000
    .quad 1
.org 510
.word 0xaa55
