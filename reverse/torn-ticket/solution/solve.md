# Torn Ticket · Organizer solve

The ferry kiosk reads a punched roll, one bit per recursive call. The core dump captures the moment it reaches the end of the roll. Every caller is still on the stack, waiting to return. Recover the ticket by identifying the argument, the two recursive branches and the return address saved by each pending call.

## 1. Open the saved stack

On x86-64 Linux, start in the directory containing the player archive. This walkthrough uses GDB with Python support.

```sh
tar -xzf torn-ticket.tar.gz
gdb -nx -q ./torn-ticket -c ./torn-ticket.core
```

The `-c` option loads the saved process. GDB may warn that the original executable under `/tmp` is missing. The copy alongside the core supplies its symbols. At the GDB prompt, inspect the first ten frames.

```gdb
bt 10
```

```text
#0  0x000000000040118a in end_of_tape ()
#1  0x0000000000401231 in unfold ()
#2  0x00000000004011e1 in unfold ()
#3  0x00000000004011f5 in unfold ()
#4  0x00000000004011e1 in unfold ()
#5  0x00000000004011e1 in unfold ()
#6  0x00000000004011e1 in unfold ()
#7  0x00000000004011e1 in unfold ()
#8  0x00000000004011e1 in unfold ()
#9  0x00000000004011f5 in unfold ()
```

Frame 0 is where the kiosk stopped. Frame 1 called `end_of_tape`. From frame 2 onward, the same function appears at two different addresses. For each waiting caller, that address is where execution will resume after its child returns.

## 2. Recover the parameter passed to `unfold`

```gdb
set pagination off
set disassembly-flavor intel
disassemble main
disassemble unfold
```

Start with the call in `main`. On x86-64 Linux, a function receives its first 32-bit integer argument in `edi`. These instructions in `main` give us the initial value.

```text
0x40128c  mov    edi,0x0
0x401291  call   0x401191 <unfold>
```

So the first call is `unfold(0)`. At the start of `unfold`, the instruction at `0x401199` copies `edi` into `DWORD PTR [rbp-0x14]`. A DWORD is four bytes. Each call has its own frame pointer (`rbp`), so each saves its own copy of that argument. Here is how the function prepares its next call.

```text
0x4011d4  mov    eax,DWORD PTR [rbp-0x14]
0x4011d7  add    eax,0x1
0x4011da  mov    edi,eax
0x4011dc  call   0x401191 <unfold>
```

The other recursive branch repeats the same four steps. Both call `unfold(depth + 1)`, which is why we can name the argument `depth`. The choice of branch comes from a separate input. At `0x4011af`, `getchar()` reads the next punch. The comparisons with `0x30` and `0x31` recognize the ASCII characters `'0'` and `'1'`.

The input character is not passed as a parameter. Every call reads the next character from the shared standard-input stream and passes only the incremented depth to its child. For a short roll, the descent has this shape:

```text
unfold(0) reads the first punch
  unfold(1) reads the second punch
    unfold(2) reads the third punch
      ...
        unfold(n) reads newline or EOF
```

Each parent pauses at its recursive call. Its stack frame keeps the return address that follows the zero branch or the one branch. When the deepest call reaches newline or EOF, the parents resume in reverse order. This is why the backtrace contains the consumed roll even though the input file itself is absent.

## 3. Read the saved parameter in GDB

Select the innermost `unfold` call and read its saved argument. The binary retains function names but lacks debug information for parameters, so `info args` reports `No symbol table info available.` The stack offset we found in the disassembly still works.

```gdb
frame 1
info args
p/u *(unsigned int *)($rbp - 0x14)
frame 2
p/u *(unsigned int *)($rbp - 0x14)
p/x $pc
frame 3
p/u *(unsigned int *)($rbp - 0x14)
p/x $pc
```

`frame 2` selects that caller, so `$rbp` refers to **its** frame pointer. The `*` reads the four-byte value at that address, and `p/u` prints it as an unsigned decimal number. `p/x $pc` prints the selected frame's program counter in hexadecimal. Here are the values from the player core.

| Frame | Saved depth | Program counter | Meaning |
|---|---:|---|---|
| #1 | 200 | `0x401231` | Reached the end after reading 200 punches. |
| #2 | 199 | `0x4011e1` | First caller waiting to process a punch. |
| #3 | 198 | `0x4011f5` | Next caller waiting to process a punch. |

The depth tells our script **how many** frames to process. To learn **which bit** each frame contributes, follow the instructions at its program counter.

## 4. Decode a byte by hand

```gdb
disassemble end_of_tape
```

The base case takes no arguments. It executes `mov eax,0x1` and returns. The x86-64 calling convention places an integer return value in `eax`, so the deepest caller receives the initial value 1. Back in the `unfold` disassembly, find the two places where the function calls itself. The first returns to `0x4011e1`.

```text
0x4011dc  call   0x401191 <unfold>
0x4011e1  add    eax,eax
```

Doubling an integer shifts its bits left and puts **0** in the low bit. The second call returns to `0x4011f5`.

```text
0x4011f0  call   0x401191 <unfold>
0x4011f5  add    eax,eax
0x4011f7  or     eax,0x1
```

Here the `or` sets the low bit to **1**. Farther down, `unfold` compares the result with `0xff`. The leading 1 from `end_of_tape` acts as a byte-boundary marker. After eight shifts it reaches bit 8, making the value greater than `0xff`. The function passes the low eight bits to `putchar` and returns 1 to start the next byte.

Frame 2 resumes at `0x4011e1`. Its child returns 1, so doubling gives 2 (binary `10`). Frame 3 resumes at `0x4011f5`. It doubles 2 to 4, then sets the low bit to give 5 (binary `101`). Continue down through frame 9. The eight bits in return order are `0 1 0 0 0 0 0 1`. Including the leading 1 from the base case gives `1 01000001`. Its low byte is `0x41`, the letter **A**.

## 5. Replay the full stack in GDB

Save this as `solve.py` beside the executable. It takes its input from the core already open in GDB. `newest_frame()` gets frame 0 even if you left frame 3 selected. Calling `.older()` moves one step toward the caller.

```python
import gdb

bit_at_return = {0x4011e1: 0, 0x4011f5: 1}

base = gdb.newest_frame().older()  # Frame 1 reached the end of the roll.
base.select()
punch_count = int(gdb.parse_and_eval("*(unsigned int *)($rbp - 0x14)"))

frame = base.older()  # Frame 2 is the first caller with a pending bit.
value = 1
ticket = bytearray()

for _ in range(punch_count):
    bit = bit_at_return[frame.pc()]
    value = (value << 1) | bit
    if value > 0xff:
        ticket.append(value & 0xff)
        value = 1
    frame = frame.older()

assert frame.name() == "main"
print(ticket.decode("ascii"))
```

In the same GDB session, run the script.

```gdb
source solve.py
```

It processes 200 recursive returns and prints the 25-byte ticket.

```text
Alphactf{t0rn_at_seat_17}
```
