# Progress (author working notes, not part of the challenge)

Last updated: 2026-12-10.

## Foothold added

- Foothold review 2026-12-10 (agent that knew the intended chain, attacking from a separate
  container): **no confirmed unintended paths**. Covered: full SNMP walk (2827 OIDs, writes
  refused, other communities and v3 rejected, no secrets in process args), every nginx Host/URI
  variant, about 20 anonymous Jenkins endpoints (all 403), signup, CLI, SSH, and every
  builder-to-flag shortcut outside mirror. Two follow-ups applied: Jenkins inbound agent port
  disabled (it revealed Jenkins and its version to a port scan), and a random Jenkins password
  per instance when `JENKINS_PASSWORD` is unset (the fixed default would let one team's leaked
  password open every instance). Afterwards: port scan shows only 22, 80, 8080 (+161/udp);
  foothold 7/7, negative 53/53, privesc 37/37, escape 44/44; full chain to the flag from an
  attacker container; peak memory 471 MiB.

- Review 2026-12-10: the first foothold build leaked `FLAG` to the Jenkins process environment
  (`System.getenv("FLAG")` from the Script Console returned it). Fixed by unsetting all secrets in
  the entrypoint before any service starts; full chain, foothold 7/7, negative 53/53, privesc 37/37
  and escape 44/44 rerun afterwards.

- UDP/161 runs Net-SNMP with the read-only `public` community. Its `deploy-config` extension
  exposes the Jenkins host and credentials from `/etc/jenkins/bootstrap.env`.
- Port 80 serves an Ubuntu Apache default-page decoy. Port 8080 returns one wildcard gateway
  response, while `jenkins.alphactf.local` proxies to Jenkins LTS 2.580.3.
- The leaked account has Jenkins administrator access. The built-in Groovy Script Console at
  `/script` launches the reverse shell as `builder`. This is a documented Jenkins administration
  feature and requires no software vulnerability.
- `solve/foothold.sh` derives the configuration through SNMP and uses the Jenkins Script Console.
  A real BusyBox `nc -e /bin/sh` callback is tested as `uid=1000(builder)`.
- SNMP persistent loading and saving are disabled. The SNMP agent and Jenkins run as builder;
  nginx runs as nobody.

## Where we are

Loop the user asked for: run a fresh unintended-path hunter agent against the current build;
if it confirms anything, reproduce it, fix it without touching the intended bug, rerun every
test, then start a new hunter. Stop when a round confirms nothing.

| Round | Method | Confirmed unintended | Fix |
|---|---|---|---|
| 1 | hand review | 4 (sparse, pax sparse keys, GNU.sparse.name, global pax + re-append) | member types, pax key whitelist |
| 2 | source-level differential | 4 (L longname + slash, GNU sparse on type 0, checksum `+`, L padding) | `check_headers()` |
| 3 | differential fuzzer, 870k mutants | 4 (global header size `0_4000`, ar / gzip / ISO format confusion) | repack verified members into fresh ustar, name charset |
| 4 | fuzzer on repack (320k, 0 hits) + system review | 1 (two concurrent installs racing on shared `STAGING/<name>`) | `tempfile.mkdtemp` per install |
| 5 | concurrency / signals / rlimits / payload copy / sshd / sudo, plus 90k fuzz | **0** (two safe-failing leads) | sudoers drops `TZ`; `.INSTALL` must be a regular file |

**Loop finished**: round 5 confirmed nothing. The current Jenkins build uses the official
Temurin 21 JRE on Alpine 3.24 with libarchive 3.8.11; all package-manager tests pass on it.

## State of the build

- `challenge/mirror/mirror.py`: 185 lines (target was 120 to 160; the user accepted going over
  for security fixes). Header docstring is name + usage only (user: do not explain the
  challenge or what a package installer does).
- On 2026-12-10, `tests/test_foothold.sh`: 7/7, `tests/test_negative.sh`: 53/53,
  `tests/test_privesc.sh`: 37/37, `solve/foothold.sh`: builder execution, and
  `solve/solve.sh`: flag. These ran under the documented restricted capability set.
  Tool matrix: GNU tar (gnu, posix), bsdtar (default, pax), Python 3.10/3.11/3.12/3.14
  (default, pax), on host and in container: all get root.
- `tests/test_escape.sh` (run as root via `tests/rootrun.sh`): 43/44 on the default bridge;
  the one FAIL is a host service on port 80 reachable through the gateway on the author's
  machine. That is a deployment/firewall item (README), not a challenge bug.
- Flag format: `Alphactf{...}`.
- Image: `docker build --pull --no-cache -t mirror-chall challenge`.

## Containers

Test containers (`mirror-hunt5`, `mirror-play`) do not survive the shutdown and are not set
to restart. Recreate the play box with the command in README "Build and run" (password
`builder`, port 2222). Never touch the user's other containers.

## Open items for the user

- Real blind playtest by a teammate (agents here load CLAUDE.md, which spells out the bug; an
  isolated agent session was blocked by the model's safety filter).
- Event host: per-team networks with ICC off, `--cpus`, egress restricted to the player VPN
  callback range, challenge-to-host blocking, userns-remap, disk quota, and a clean rebuild.
  Run all four test scripts plus both solvers there.
