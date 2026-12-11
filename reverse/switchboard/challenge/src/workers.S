#include "abi.h"
.intel_syntax noprefix
.section .entry,"ax"
.global _start
_start:
    sub rsp, 40
request:
    mov rdi, rsp
    mov eax, SYS_RECV
    syscall
#if defined(PERMUTE)
    lea rbx, [rip + permutation]
    sub rsp, MESSAGE_SIZE
    xor ecx, ecx
1:  movzx eax, BYTE PTR [rbx + rcx]
    mov al, [rsp + rax + MESSAGE_SIZE]
    mov [rsp + rcx], al
    inc ecx
    cmp ecx, MESSAGE_SIZE
    jne 1b
#elif defined(ADD)
    lea rbx, [rip + mask]
    xor ecx, ecx
1:  mov al, [rbx + rcx]
    add [rsp + rcx], al
    inc ecx
    cmp ecx, MESSAGE_SIZE
    jne 1b
#elif defined(CHECK)
    mov rsi, rsp
    lea rdi, [rip + reference]
    mov ecx, MESSAGE_SIZE
    repe cmpsb
    sete al
    movzx eax, al
#else
#error Missing worker role
#endif
#ifndef CHECK
    mov edi, 7
    mov rsi, rsp
    mov edx, MESSAGE_SIZE
    mov eax, SYS_SEND
    syscall
#ifdef PERMUTE
    add rsp, MESSAGE_SIZE
#endif
#endif
    mov edi, eax
    mov eax, SYS_REPLY
    syscall
    jmp request

#include "tables.inc"
.section .note.GNU-stack,"",@progbits
