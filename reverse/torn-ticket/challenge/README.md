# Torn Ticket build

This directory contains the private source and release tooling for the Linux x86-64 handout. Run `make check` with GCC, GNU Make, GDB, GNU binutils, tar and Python 3.12 or newer.

The build reads the private flag from `../flag.txt`, converts it to a punched binary roll and runs the reader under GDB. GDB stops in `end_of_tape` and writes `torn-ticket.core` before the recursive calls unwind. The packaged handout contains only the executable, core dump and player brief.

Edit `../flag.txt`, then run `make clean check` to generate and verify a new release. GDB must be permitted to debug a child process.
