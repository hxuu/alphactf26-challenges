# blue room Solution

## Vulnerability

`Vault` verifies an 8-element vector Pedersen commitment on BN254 (`ecAdd` at `0x06`, `ecMul` at `0x07`):

$$C = \sum_{i=0}^{7} v_i G_i$$

with every $v_i$ constrained to `uint64` ($0 \le v_i < 2^{64}$).

In `Setup.sol`, the eight generators are constructed as $G_i = w_i G_{\text{base}}$ using secret weights `w[0..7]` passed into `Setup`'s constructor. Although `w` is never saved to storage, constructor arguments are permanently recorded in the deployment transaction calldata on-chain (the last `16 * 32 = 512` bytes of block 1's creation transaction).

Because $G_i = w_i G_{\text{base}}$, any vector $v' = v + d$ opens to the same commitment $C$ if:

$$\sum_{i=0}^{7} w_i d_i \equiv 0 \pmod{q}$$

where $q$ is the BN254 subgroup order ($\approx 2^{254}$). Since the total input bit budget is $8 \times 64 = 512 > 254$, many valid `uint64[8]` collisions exist.

## Attack

1. Read `Setup`'s deployment transaction in block 1 and decode the trailing 512 bytes to recover `w[0..7]`.
2. Read the honest opening `v[0..7]` (summing to `16 ether`) from `Challenge.getVector()`.
3. Construct the 8-dimensional kernel lattice $L = \{d \in \mathbb{Z}^8 : \sum_{i=0}^{7} w_i d_i \equiv 0 \pmod{q}\}$ and reduce its basis with LLL (short basis vectors have entries $\approx q^{1/8} \approx 2^{32}$ wei).
4. Run Babai's nearest plane algorithm (CVP) targeting `delta = [12.5 ether] * 8 - v` to obtain $d \in L$ such that $v' = v + d$ has every slot $\approx 12.5 \text{ ether} < 2^{64}$ and $\sum v'_i \approx 100 \text{ ether}$.
5. Call `vault.withdraw(v', challenge)` to drain `100 ether` into `Challenge` (`Setup.isSolved() == true`), then claim the flag from the launcher menu.

## Running the Solver

Prerequisites: Python 3.10+ (stdlib only, no Sage/fpylll required) and Foundry (`cast`).

```bash
python3 solution/solve.py
```

Expected output:
- `isSolved(): true`
- `congrats! flag: Alphactf{...}`
- `Instance cleaned up.`
