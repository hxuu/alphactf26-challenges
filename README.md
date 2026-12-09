# AlphaCTF 2026 challenge repository

For an existing challenge directory, start Codex from this repository and say:

```text
Deploy this challenge: /absolute/path/to/challenge
```

Use `$alphactf-challenge-deploy /absolute/path/to/challenge` to select the [repository skill](.agents/skills/alphactf-challenge-deploy/SKILL.md) explicitly. The author workflow prepares a branch and PR for review. Maintainers approve and merge deployments.

For player-facing copy, use [`$alphactf-challenge-description`](.agents/skills/alphactf-challenge-description/SKILL.md). Both skills live under `.agents/skills/` in this repository.

## Start a new challenge

Use Python 3.12 or later and Docker with Compose v2 for online challenges. From the repository root:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r tools/requirements.txt konata==0.0.33
git switch -c challenge/my-web
python tools/challenge.py new instanced-web web/my-web
```

Edit `web/my-web/challenge.yaml` and the source in `challenge/`. Keep private review materials in `solution/` and public handouts in `dist/`. Use `category/lowercase-slug` with hyphens and a combined maximum of 40 characters, including the separator. Keep deployed paths stable.

```bash
python tools/challenge.py local web/my-web
# Stop the local service with Ctrl+C after testing.
python tools/challenge.py render web/my-web --konata
python tools/challenge.py check --konata
```

Commit the challenge directory, including both YAML files. Send the Git patch privately to a maintainer for a PR against `main`. Use [native Konata](docs/NATIVE.md) for workloads that need custom storage or additional pods and endpoints. Native challenges maintain a single `kona.yaml`.

## Review and deploy

1. Keep the repository private. Review the source and Docker build context, handouts, flag handling, resource bounds, isolation, and player-facing endpoints. Request the infrastructure owner for changes to [owned paths](.github/CODEOWNERS) or native configuration.
2. Require the author configuration check and maintainer review before merge. Keep repository write access with trusted maintainers because the repository holds deployment secrets. Authors need read access and a local test environment.
3. Approved merges run [the deployment workflow](.github/workflows/sync.yaml). Maintainers check the workflow result and verify the deployed endpoints before release. A hidden challenge can still expose a public service.

See the [author guide](docs/AUTHORS.md) for templates and local testing and the [maintainer guide](docs/INFRA.md) for branch protection, detection behavior, and deployment checks.
