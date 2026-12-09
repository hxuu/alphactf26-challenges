.intel_syntax noprefix

.equ BUF_SIZE, @BUF_SIZE@

.section .text

.global main
.type main, @function

main:
    push rbp
    mov rbp, rsp
    sub rsp, 16

    call vuln

    xor eax, eax
    leave
    ret

.size main, .-main


.global vuln
.type vuln, @function

vuln:
    push rbp
    mov rbp, rsp
    sub rsp, BUF_SIZE + 16

    # Initialize canary
    movabs rax, @CANARY@
    mov QWORD PTR [rbp - 8], rax

    # Read input
    xor edi, edi
    lea rsi, [rbp - BUF_SIZE - 8]
    mov edx, BUF_SIZE + 24
    call read@PLT

    # Check canary
    mov rax, QWORD PTR [rbp - 8]
    movabs rdx, @CANARY@
    cmp rax, rdx
    jne stack_chk_fail

    leave
    ret

stack_chk_fail:
    lea rdi, [rip + wrong_msg]
    call puts@PLT

    mov edi, 1
    call exit@PLT

.size vuln, .-vuln


# Random padding to change win address
.fill @PADDING@, 1, 0x90

.global win
.type win, @function

win:
    lea rdi, [rip + correct_msg]
    call puts@PLT

    xor edi, edi
    call exit@PLT

.size win, .-win


.section .rodata

correct_msg:
    .asciz "correct"

wrong_msg:
    .asciz "wrong"


.section .note.GNU-stack,"",@progbits
