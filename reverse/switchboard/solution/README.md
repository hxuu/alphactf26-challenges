# Switchboard solution

Extract `dist/switchboard.tar.gz` and run the launcher and GDB from the extracted directory. The walkthrough uses QEMU system emulation for x86-64 and GDB.

These addresses are from the shipped archive. The assembly workers have a fixed layout. Recompiling the C code with another compiler version may move the kernel and shell instructions.

## 1. Identify the shell's send wrapper

Boot with `./boot.sh`. The restricted shell accepts `unlock <token>` and asks for exactly 32 bytes. In the stripped ELF, the embedded page containing the prompt begins at physical address `0x11000`. Analyze that page at its user mapping of `0x400000`. Follow the unlock path to `0x4001c9`. The wrapper sets EAX to 3, executes `syscall` at `0x4001ce`, then returns. The caller supplies 7 in RDI, the input pointer in RSI, and 32 in RDX.

## 2. Step across the privilege boundary

Run the public launcher in one terminal:

```sh
./boot.sh -S -gdb tcp:127.0.0.1:1234
```

Open the public kernel ELF in GDB in a second terminal:

```gdb
target remote 127.0.0.1:1234
hbreak *0x4001ce
continue
```

When the serial prompt appears, enter `unlock 0123456789abcdef0123456789abcdef` there. In GDB use:

```gdb
x/i $rip
info registers cs rax rdi rsi rdx
x/32cb $rsi
si
p/x $rip
p/x $cs
```

RIP changes from `0x4001ce` to `0x1001d` and CS from `0x23` to `0x8`. At this instant the shell is still the current task. Static alternative: find the boot-time `wrmsr` with ECX equal to `0xc0000082` and recover the 64-bit entry address from EDX:EAX.

## 3. Resolve the receiver

The entry stub saves the argument registers and calls the dispatcher. In this build the dispatcher subtracts one from the operation number and indexes a jump table. Entry index 2 leads to a call to `0x100dd`. Follow this routine to the endpoint lookup:

```asm
0x10103   mov rcx, [rip + 0x8ef6]       ; current task pointer
0x1010a   mov rax, [rcx + r10*8 + 0x98] ; slot number in r10
```

For slot 7, the receiver pointer is at offset `0xd0` in the current task. The following instructions copy the 32 message bytes, record the caller and load the receiver's CR3. Break at `0x10112` to inspect RCX (sender), R10 (slot) and RAX (receiver) on each send. The task pointer at RCX changes on each pass even though R10 stays 7.

The runtime page walk for virtual address `0x400000` uses table indices `[0, 0, 2, 0]` followed by offset zero. The low identity mapping makes the physical page tables readable while stopped in the kernel. The release trace is:

| Operation | CR3 on entry | Physical backing of user VA 0x400000 | Role established from the page |
|---|---:|---:|---|
| Send 7 | 0x1a000 | 0x11000 | Shell |
| Send 7 | 0x29000 | 0x14000 | Permutation |
| Send 7 | 0x1f000 | 0x12000 | Addition |
| Reply | 0x24000 | 0x13000 | Comparison |

For a static solve, inspect the four 16-byte descriptors at `0x10540` in the kernel. Each has an eight-byte physical page pointer followed by eight local route entries. Zero means disconnected. A nonzero value is the receiver descriptor index plus one. Following slot 7 from descriptor 0 visits descriptors 3, 1 and 2.

## 4. Undo the workers and confirm the token

Disassemble each physical page as code starting at `0x400000`. The three loops use RIP-relative addresses, so their tables can also be located directly by disassembling at the physical addresses.

1. The permutation worker's table at page offset `0x50` gives the input index used at each output position.
2. The addition worker adds the mask at offset `0x43` modulo 256.
3. The comparison worker checks all 32 bytes against its reference at offset `0x30`.

For each position `i`, compute `input[permutation[i]] = (reference[i] - mask[i]) & 255`. The result is the flag. Enter it with `unlock`, then issue `status` to confirm recovery mode. `lock` returns to the restricted shell.

From `reverse/switchboard`, the following checks the extracted release against the scoring flag without printing the answer. Replace `/path/to/switchboard.img` with the extracted image path.

```sh
python3 solution/solve.py /path/to/switchboard.img | cmp - flag.txt
```

The intended route is observable, and the transformations are small enough that an experienced player can also infer their order from the worker pages and known flag format. Judge the recovered token. The live trace is an independent way to verify the OS behavior.
