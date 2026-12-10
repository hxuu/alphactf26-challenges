# Dead Letter · Organizer solution

Open the Linux binary in a disassembler and follow the call from `main` to `check_label`. The length check requires 24 bytes. In each block of four, the first loop XORs the input with the bytes of `POST`. The second loop compares the results in the order 2, 0, 3, 1 with four bytes in `filed_label`.

To recover the label, put each filed byte back in its original position, then XOR with the corresponding key byte. The first four recovered characters are `Alph`. The following commands read all three arrays from the player binary with GNU binutils. Run them from the challenge directory.

```bash
python3 solution/solve.py dist/dead-letter | ./dist/dead-letter
```

The program prints `Cleared for dispatch.` Run the decoder alone to print the recovered flag.

Compare the recovered label with the private `flag.txt`. Changing one character should produce `Return to sender.` To rebuild the handout on Linux x86-64, run `make -C challenge` from `reverse/dead-letter/`. The rebuilt executable is `challenge/dist/dead-letter`.
