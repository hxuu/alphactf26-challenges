# 1-2-Switch Solution

## Analysis

For each of the 16 polynomials over $\mathbb{F}_p$:

$$f(x) = g(x)^2 (x + s), \quad g(x) = \prod_{r \in \rho} (x - r)$$

where $|\rho| = 20$ and $r + s \neq 0$ for all $r \in \rho$.

We want $N = |\{(X, Y) \in \mathbb{F}_p^2 : Y^2 = f(X)\}|$. Partition $X \in \mathbb{F}_p$ into three groups:

1. $X \in \rho$: $f(X) = 0 \implies Y = 0$ (1 point each, 20 points total).
2. $X = -s$: $f(X) = 0 \implies Y = 0$ (1 point).
3. $X \notin \rho \cup \{-s\}$: $g(X) \neq 0$, so $f(X)$ is a nonzero square iff $X + s$ is a nonzero square.
   - Over all $X \neq -s$, exactly $(p - 1)/2$ values make $X + s$ a square.
   - Let $k$ be the number of $r \in \rho$ for which $r + s$ is a square. Those $k$ values are in group 1, leaving $(p - 1)/2 - k$ values in group 3, each giving 2 points ($\pm Y$).

Summing all three groups:

$$N = 20 + 1 + 2\left(\frac{p - 1}{2} - k\right) = p + 20 - 2k = p - \sum_{r \in \rho} \left(\frac{r + s}{p}\right)$$

## Solving

Factor each $f \in \text{fs}$ over $\mathbb{F}_p[x]$ to recover the unique linear factor $(x + s)$ (multiplicity 1) and the 20 squared factors $(x - r)^2$ (multiplicity 2), compute each $N_i$ directly, hash `",".join(map(str, orders))` with SHA-256, and decrypt `ct` with AES-ECB.

## Running the Solver

From `crypto/1-2-switch/`:

```bash
sage solution/solve.sage
```

Expected output: `Alphactf{heeeeh_~~__~~__}`
