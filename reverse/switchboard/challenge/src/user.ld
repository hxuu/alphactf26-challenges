ENTRY(_start)
SECTIONS {
    . = 0x400000;
    .text : { *(.entry) *(.text*) *(.rodata*) }
    ASSERT(SIZEOF(.text) <= 4096, "user code exceeds a page")
    .unexpected : { *(.data*) *(.bss*) *(COMMON) }
    ASSERT(SIZEOF(.unexpected) == 0, "user data must live on its private stack")
    /DISCARD/ : { *(.comment) *(.note*) *(.eh_frame*) }
}
