# AlphaCTF 2026 challenge repository

This private repository holds the AlphaCTF challenges and the Konata toolkit used to prepare them for rCTF. Authors prepare and test their challenge on a dedicated branch. Maintainers review and deploy it.

## 1. Create a challenge branch

Create one branch per challenge from `origin/main` before scaffolding a new challenge or importing an existing one. Run this from the repository root and replace `my-web` with your challenge slug.

```bash
git fetch origin main
git switch -c challenge/my-web origin/main
```

Use a lowercase, hyphenated `category/slug` path of at most 40 characters including the separator. Keep deployed paths stable.

## 2. Complete the deployment interview

Start Codex from the repository root. For a new challenge, give it the category and proposed slug. For an existing challenge, give it the source directory.

```text
$alphactf-challenge-deploy Help me create web/my-web.
$alphactf-challenge-deploy Import /absolute/path/to/challenge.
```

Codex will inspect any supplied files, ask about the deployment requirements, and confirm the plan with you before generating or changing the deployment configuration. If you're working without Codex, confirm the same details with a maintainer.

| Topic | What we need to know |
| --- | --- |
| Challenge | What's the title, category, slug, and author credit? What should players see or do first? |
| Hosting | Is it offline, one shared service, or an instance per team? Which services must players reach, and over which protocols and ports? |
| Runtime | How do we build and start it? Does it need a bot, sidecar, dependency, writable storage, or external network access? |
| Flag and files | How does the runtime receive the flag? Which files should players download, and where are the private review materials? Share secret values privately with a maintainer. |
| Verification | What should a maintainer test to confirm it works, and are there visibility or release requirements? |

## 3. Build and validate

Use Git and Python 3.12 or later. Online starters also require Docker with Compose v2. For a generated Web challenge, set up the toolkit and scaffold the starter agreed on in the interview.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r tools/requirements.txt konata==0.0.33
python tools/challenge.py new instanced-web web/my-web
```

Edit `challenge.yaml` and put the application in `challenge/`, public handouts in `dist/`, and private review materials in `solution/`. Use the [description skill](.agents/skills/alphactf-challenge-description/SKILL.md) for player-facing copy.

```bash
python tools/challenge.py local web/my-web
# Stop the local service with Ctrl+C after testing.
python tools/challenge.py render web/my-web --konata
python tools/challenge.py check --konata
```

See the [author guide](docs/AUTHORS.md) for other starters. If the plan requires additional pods, multiple public endpoints, or custom storage, use a single hand-maintained [native Konata config](docs/NATIVE.md) and validate it with `python tools/challenge.py check CATEGORY/SLUG --konata`.

## 4. Submit the branch for review

Commit the challenge directory, including both YAML files for a generated challenge. Trusted contributors with write access can run `git push -u origin HEAD` from their challenge branch and open a PR against `main`. With read-only access, [send a Git patch privately](docs/AUTHORS.md#submit-for-review) so a maintainer can push the review branch.

Include the agreed player endpoints, checks run, and any remaining maintainer checks in the PR. Keep the repository private and request infrastructure review for native configuration or changes to [owned paths](.github/CODEOWNERS).

Approved merges to `main` trigger the [deployment workflow](.github/workflows/sync.yaml). Maintainers verify the deployment and player endpoints before release. See the [maintainer guide](docs/INFRA.md) for the deployment checks.

> [!IMPORTANT]
> Hidden metadata can coexist with a publicly reachable shared service. Confirm release requirements in the interview before planning a shared deployment.
