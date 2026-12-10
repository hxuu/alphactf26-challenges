# EchoFeed - Build Notes (private)

## Release facts

| Item | Value |
|---|---|
| Package | `com.echofeed` |
| Version | 1.0 (versionCode 1) |
| Min / target / compile SDK | 26 / 35 / 35 |
| APK | `dist/echofeed.apk` |
| Release APK SHA-256 | `045057ef6c9dca05ae5354841970734335a23427a96b637e27b47c044ff96602` |
| Endpoint | `https://reverse-echofeed.challs.alphabit.club:9092` |
| Flag SHA-256 | `73196759c2ac5513acf1ef8fe64ba965267dbe2da9a81d48f8a75f11d06c7820` |
| Legacy root secret | `c34bb39061b67939fcd7f45e41f5f74181c1dbda62f59c9787911ecbcd294a34` |
| Legacy route | `/api/legacy/v1/migration/directory` |
| Legacy table | `legacy_migration_records` |
| Envelope column | `envelope_b64` |
| Native ABIs | `arm64-v8a`, `x86_64` |
| Backend | Go, PostgreSQL 16, per-team databases |
| Platform mode | `rctf2` in production, `local` for development |

The flag is never stored in the APK. The APK contains only the dormant client
contracts, the JNI bridge, the two native ABIs and the embedded legacy root
secret (an intentional reversing artifact).

## Toolchain

- JDK 21 (`/opt/android-studio/jbr`, OpenJDK 21.0.9)
- Gradle 8.13 wrapper, Android Gradle Plugin 8.7.3
- Kotlin 2.0.21, Compose BOM 2024.12.01
- Android build-tools 35.0.0
- Rust 1.100.0, `jni` 0.21.1, NDK 27.1.12297006
- Go 1.27.3 locally, Go 1.24 Alpine in the deployment image
- PostgreSQL 16 Alpine

## Local verification

- Go crypto tests pass: HKDF vector, AES-GCM envelope vector, recovery-proof
  vector, tamper rejection.
- Rust tests pass with the same K_env and proof vectors; both Android ABIs are
  built.
- Android x86_64 instrumented test passes `deriveEnvelopeKey` and
  `makeRecoveryProof` against the cross-language vectors.
- The arm64 library loads on a Pixel 8 Pro running Android 17.
- Full local chain passes with `solution/solve.py`: register, boolean SQLi
  extraction of the 119-character envelope, AES-GCM decryption, fabricated
  recovery UUID, Alice login, Alice/Marcus DM, flag.
- Cross-team isolation: `dev-token-team-01` and `dev-token-team-02` receive
  different Alice UUIDs; the legacy reader cannot select `users` or `team_flag`;
  invalid recovery proofs fail.
- Ordinary API flows work: register/login/refresh, feed, posting, search,
  profiles, follow, conversations and participant-checked messages.
- Android release APK installs and the Compose UI was tested on an x86_64
  emulator: login, feed, search, profile, follow, messages and settings.
  The competitor account sees no Alice/Marcus conversation.
- `solution/verify_release.py` passes: full flag absent, dormant DEX clues
  present, root secret and JNI symbols present in both ABIs, APK signature valid.

## Deployment

The native `kona.yaml` deploys two images:

- `challenge/` - the Go API from `challenge/backend/`
- `db/` - the non-root PostgreSQL 16 image

The app connects to `echofeed-db:5432` and lazily creates one database and two
roles (`ef_app_<hash>`, `ef_leg_<hash>`) per rCTF team. The app role owns the
ordinary data; the legacy role has `SELECT` only on
`legacy_migration_records` in that team's database. The flag is seeded into the
Alice/Marcus conversation in every team database.

The database uses an `emptyDir` volume, matching the current shared-cluster
deployment constraints used by other challenges. A database pod restart resets
that team's data and re-seeds it on the next request.

## Deviations and notes

- The static flag is shared across teams by organizer request. The spec
  suggested per-team unique flags; per-team UUIDs, seeds, nonces and envelopes
  remain unique.
- Team context uses the existing rCTF token adapter rather than a custom
  directory-proof or install-ID protocol, matching the approved v2 design.
- Access tokens are 30 minutes; refresh sessions are 30 days.
- The release APK is not minified, so the dormant package and JNI names remain
  directly readable in JADX. The spec requires static analysis, not R8.
- The Android app prompts for the API base URL and rCTF team token so the same
  common APK can point at the shared production endpoint and at a local test
  endpoint.
- A blind playtest and a production solve with a real team token remain pending.
