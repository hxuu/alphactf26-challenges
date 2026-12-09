# AlphaCTF 2026 challenge repository

Challenges live at `CATEGORY/SLUG`. Keep deployed paths stable because Konata derives challenge IDs from them. If a directory has `challenge.yaml`, edit it and regenerate its `kona.yaml`. A native challenge has a single, hand-maintained `kona.yaml`. Keep player handouts in `dist/` and private review materials in `solution/`. Keep flags and credentials out of handouts, logs, and PR bodies.

## Workflows

- Start a new challenge, import an existing one, prepare its deployment PR, or verify an approved deployment with [alphactf-challenge-deploy](.agents/skills/alphactf-challenge-deploy/SKILL.md).
- Write or revise player-facing rCTF copy with [alphactf-challenge-description](.agents/skills/alphactf-challenge-description/SKILL.md).
- Draft a PR body with [pr](.agents/skills/pr/SKILL.md).
- For starter settings and local testing, use the [author guide](docs/AUTHORS.md). For native topology or configuration, read [Native Konata](docs/NATIVE.md).
- For changes to CI, shared routing, UDP allocations, or resource profiles, read the [maintainer guide](docs/INFRA.md) and check [CODEOWNERS](.github/CODEOWNERS).

## Validation and release

Use the [author check workflow](.github/workflows/author-check.yml) for dependency pins and CI commands. Run its tests when changing the toolkit. The repository-wide configuration check covers generated challenges and shared settings. For each changed native challenge, run `python tools/challenge.py check CATEGORY/SLUG --konata` explicitly.

Prepare challenge changes for review against `main`. Approved merges trigger the [deployment workflow](.github/workflows/sync.yaml). Maintainers own merge, release, and live verification. Hidden metadata can coexist with a publicly reachable shared service.
