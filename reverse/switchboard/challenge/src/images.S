.section .images,"a"
.macro embed page, file
    .balign 4096
    .global \page
\page:
    .incbin "\file"
    .balign 4096
.endm
embed page_shell, build/shell.bin
embed page_add, build/add.bin
embed page_check, build/check.bin
embed page_permute, build/permute.bin
.section .note.GNU-stack,"",@progbits
