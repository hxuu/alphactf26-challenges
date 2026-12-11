ENTRY(kernel_start)
PHDRS {
    text PT_LOAD FLAGS(5);
    data PT_LOAD FLAGS(6);
}
SECTIONS {
    . = 0x10000;
    .text : { *(.entry) *(.text*) } :text
    .rodata : { *(.rodata*) } :text
    .images ALIGN(4096) : { *(.images) } :text
    . = ALIGN(4096);
    .data : { *(.data*) } :data
    .bss ALIGN(4096) (NOLOAD) : {
        __bss_start = .;
        *(.bss*) *(COMMON)
        __bss_end = .;
    } :data
    ASSERT(__bss_end < 0x80000, "kernel overlaps bootstrap stack")
    /DISCARD/ : { *(.comment) *(.note*) *(.eh_frame*) }
}
