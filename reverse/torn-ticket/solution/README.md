# Torn Ticket solution

Read `solve.md` for the complete GDB walkthrough. The release-only reference solver accepts the executable and core dump from the handout:

```bash
python3 solution/solve.py /path/to/torn-ticket /path/to/torn-ticket.core
```

It discovers the two recursive return addresses from the executable, extracts the saved stack with GDB and reproduces the ticket without using the build source or private flag file.
