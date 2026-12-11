.intel_syntax noprefix
.section .entry,"ax"
.global kernel_start
kernel_start:
    cld
    lea rdi, [rip + __bss_start]
    lea rcx, [rip + __bss_end]
    sub rcx, rdi
    xor eax, eax
    rep stosb
    call kernel_main
    ud2

.section .text
.global syscall_entry
syscall_entry:
    mov [rip + saved_user_sp], rsp
    lea rsp, [rip + kernel_stack_top]
    push 0x1b
    push QWORD PTR [rip + saved_user_sp]
    push r11
    push 0x23
    push rcx
    push rax
    push rbx
    push rdx
    push rsi
    push rdi
    push rbp
    push r8
    push r9
    push r10
    push r12
    push r13
    push r14
    push r15
    cld
    mov rdi, rsp
    call dispatch
    mov rdi, rax

.global restore_frame
restore_frame:
    mov rsp, rdi
    pop r15
    pop r14
    pop r13
    pop r12
    pop r10
    pop r9
    pop r8
    pop rbp
    pop rdi
    pop rsi
    pop rdx
    pop rbx
    pop rax
    iretq

.global fault_entry
fault_entry:
    cli
    lea rsp, [rip + kernel_stack_top]
    call kernel_fault
    ud2

.section .bss
.balign 16
.space 8192
kernel_stack_top:
saved_user_sp: .quad 0
.section .note.GNU-stack,"",@progbits
