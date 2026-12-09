---
name: alphactf-challenge-deploy
description: Interview AlphaCTF authors before scaffolding or importing a challenge, prepare its Konata deployment PR, or verify an approved deployment.
---

# Prepare an AlphaCTF challenge deployment

If the author asks to verify an approved deployment, go to [Verify an approved deployment](#verify-an-approved-deployment). Otherwise prepare a change for review.

1. Confirm the repository root, source path if supplied, and proposed challenge path. For a new challenge or import, use its existing dedicated branch or [create one from `origin/main`](../../../README.md#1-create-a-challenge-branch). Use a worktree on that branch if switching would interfere with existing changes. Read the [author guide](../../../docs/AUTHORS.md). For an import, inspect the runtime config, Docker build contexts, handouts, and private review files. Keep the source intact.
2. Run the [deployment interview](../../../README.md#2-complete-the-deployment-interview) for each new challenge or import. Use the supplied brief and files to prefill facts. Ask the author to resolve open questions in one batch and confirm the proposed plan, including values inferred from files. Ask how flags and secrets are provided, and keep their values out of the conversation. Proceed with deployment edits once the author confirms the plan.
3. Set up the toolkit with the [author check workflow](../../../.github/workflows/author-check.yml) dependency pins and choose a [configuration](#configuration). Preserve metadata and review materials on imports. Check build contexts and handouts for private files. Use hidden metadata, bounded resources, and disabled instance egress for an initial deployment unless infrastructure maintainers approve an exception. For player copy, use [alphactf-challenge-description](../alphactf-challenge-description/SKILL.md).
4. Run the checks for the chosen configuration. For supported online starters, inspect `python tools/challenge.py local-config CATEGORY/SLUG` before running `python tools/challenge.py local CATEGORY/SLUG`. Use an isolated local environment with a dummy flag and no production credentials. Check that an ordinary client can reach the intended service and verify the runtime user and response. For native configurations, use an existing reviewed local setup when available. For offline challenges with handouts, inspect the files players will receive.
5. Review the challenge diff and prepare the PR against `main` using [pr](../pr/SKILL.md). Report the challenge path, agreed player exposure, checks run, and checks still pending. When authorized and write access is available, push the challenge branch and open a draft PR. With read-only access, prepare a [private Git patch](../../../docs/AUTHORS.md#submit-for-review) for a maintainer.

## Configuration

- **Generated.** `challenge.yaml` is the source of truth; `kona.yaml` is generated. After every `challenge.yaml` edit, run `python tools/challenge.py render CATEGORY/SLUG --konata` and commit the regenerated `kona.yaml`. Never hand-edit a generated `kona.yaml`. For a new directory that fits a starter, run `python tools/challenge.py new TYPE CATEGORY/SLUG` and adapt the scaffold. Use HTTPS by default for Web.
- **Native.** `kona.yaml` is the source of truth; do not keep a `challenge.yaml`. Preserve an existing native `kona.yaml`. For additional pods, multiple public endpoints, custom volumes, or custom flag providers, read [Native Konata](../../../docs/NATIVE.md) and use a single hand-maintained `kona.yaml`. Preserve image build contexts and internal ports. Request infrastructure review for topology and runtime behavior.

Before handoff, run `python tools/challenge.py check --konata` (repo-wide) or `python tools/challenge.py check CATEGORY/SLUG --konata` and confirm it passes; it fails on missing/stale generated `kona.yaml`.

## Verify an approved deployment

Read the [maintainer guide](../../../docs/INFRA.md). Follow the workflow run for the merge SHA and confirm the challenge was selected and synced. On a maintainer-provided test endpoint, verify normal client connectivity, the expected service response, and TLS where applicable. For instanced changes, coordinate checks with two test teams for state isolation, expiry, cleanup, and resource use. Report workflow and live results separately and identify checks still pending with maintainers.
