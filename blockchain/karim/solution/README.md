# karim Solution

## Vulnerability

`UserVault.settle` verifies a Merkle inclusion proof against `ROOT` with two bugs:

1. **No domain separation between leaves and internal nodes**:
   - Leaf hash: `keccak256(abi.encodePacked(amount, salt))` (32 + 32 = 64 bytes)
   - Internal node hash: `keccak256(abi.encodePacked(left, right))` (32 + 32 = 64 bytes)
   Both hash 64 bytes with the same hash function and no prefix byte (`0x00` vs `0x01`).
2. **No proof depth check**:
   `settle` loops over `siblings.length` without enforcing `siblings.length == 3` (the depth of the 8-leaf tree).

Because `Creditor` stores `level1[0..3]` and `level2[0..1]` publicly on-chain, anyone can pass an internal node's two children `(level1[0], level1[1])` as `(amount, salt)` with a 1-element proof `[level2[1]]`.

For `users(2)` (`LEAF_INDEX = 2`, binary `010`):
- Step 0: `idx = 2` (even) -> `node = keccak256(abi.encodePacked(level1[0], level1[1])) == level2[0]`
- Step 1: `idx = 2` is even, so `node` goes on the left and `siblings[0] = level2[1]` goes on the right -> `keccak256(abi.encodePacked(level2[0], level2[1])) == ROOT`.
- Because `uint256(level1[0])` is a 256-bit hash (far larger than `100 ether`), `UserVault` caps the payout to its full `100 ether` balance and sends it to `Challenge`.
- `Setup.isSolved()` checks `address(challenge).balance >= 50 ether` and returns `true`.

## Running the Solver

Prerequisites: Python 3.10+ and Foundry (`cast`).

```bash
python3 solution/solve.py
```

The script connects to `app.alpha.openscaler.net:9384`, spawns a fresh instance, calls `users(2).settle(...)` with `(uint256(level1[0]), level1[1], [level2[1]], challenge)`, verifies `isSolved() == true`, fetches the flag from menu option `3`, and cleans up the instance via menu option `2`.

Expected output:
- `isSolved (after): true`
- `congrats! flag: Alphactf{...}`
- `instance killed.`
