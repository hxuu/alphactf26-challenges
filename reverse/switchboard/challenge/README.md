# Switchboard

An offline AlphaCTF reversing challenge for x86-64. The disk boots a custom BIOS kernel with a serial shell and three ring-3 workers. Players submit the 32-byte token accepted by `unlock`. The platform flag is in `../flag.txt`.

## Build and play

On x86-64 Linux, the build uses GNU Make, GCC, GNU binutils, Python 3 and GNU tar. Running the image requires QEMU system emulation for x86-64. The verification target also uses GDB and Python 3.12 or newer.

```sh
make -j4
make run
make check
```

The player handout is [switchboard.tar.gz](../dist/switchboard.tar.gz). It contains the bootable image, stripped kernel ELF, launcher and player brief. The launcher uses a disposable QEMU disk overlay. The organizer build retains symbols in `build/kernel.elf` and `build/{shell,permute,add,check}.elf`.

To change the flag, place a 32-byte printable token of the form `Alphactf{...}` in `../flag.txt` and run `make check`. The reference bytes and player archive rebuild from that file.

## Kernel and task layout

The BIOS sector loads the kernel at physical address `0x10000` and enters long mode. Each task has its own CR3, one read-only executable user page at `0x400000`, and one writable, non-executable stack page at `0x407000`. The kernel retains a supervisor-only identity mapping of low memory. The guest uses a single CPU, cooperative handoffs and polled serial I/O.

The dispatcher accepts five operations. Arguments arrive in the registers below. The return value is in RAX.

| RAX | Operation | Arguments and result |
|---|---|---|
| 1 | Read console byte | Shell only. Returns one byte. |
| 2 | Write console | Shell only. RSI points to RDX bytes. |
| 3 | Send | RDI is a sender-local slot, RSI points to a 32-byte message, RDX is 32. Blocks until the recipient replies. |
| 4 | Receive current request | RDI points to a writable 32-byte buffer. Copies the pending request delivered by send. |
| 5 | Reply | RDI holds the result. Resumes the immediate caller. |

The shell sends to slot 7. One worker permutes the bytes and forwards them. Another adds a byte-specific mask and forwards them. The last worker compares the buffer and replies. Replies unwind the chain, and workers can service subsequent requests. The valid token is the submitted answer, so forcing the UI into recovery mode does not reveal it.

[Organizer walkthrough](../solution/README.md) · [Release-only reference solver](../solution/solve.py) · [Verification](../solution/check.py)
