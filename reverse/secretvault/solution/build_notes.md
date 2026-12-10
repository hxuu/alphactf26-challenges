# Secretvault - Build Notes (private)

## Release facts

| Item | Value |
|---|---|
| Package | `club.alphactf.vault` |
| Version | 1.0 (versionCode 1) |
| Min / target / compile SDK | 26 / 35 / 35 |
| Correct candidate | `d067` |
| Normal UI wrong candidate | `d031` |
| Runtime format ID | `VLT-RT-1` |
| Build tag | `sv-2026.1` |
| Flag length | 56 bytes |
| Envelope SHA-256 | `02db5093784d1c741190727eab99595430f1317148637297cedd498f493579f6` |
| Record SHA-256 | `e5dd0cc5219bab6a6a81ab2e79ef571843bd67ab7f031969e3b0bc907cfdd1d6` |
| Flag SHA-256 | `bdd97b4b36196426984d4a22d0abae59a2cfbaa55854c6179f2d97556941ec37` |
| Envelope size | 177 bytes |
| Release APK SHA-256 | `3903364a8cd22e82f044baf4a51fab8313f154272c8fdedb12cfd198db41f006` |

The flag is stored only in `flag.txt` at the challenge root. The APK contains
only the opaque `assets/vault.dat` envelope and the parser prefix
`Alphactf{`, never the full flag.

## Toolchain

- JDK 21 (`/opt/android-studio/jbr`, OpenJDK 21.0.9)
- Gradle 8.13 (wrapper)
- Android Gradle Plugin 8.7.3
- Kotlin 2.0.21, Compose BOM 2024.12.01
- Build tools 35.0.0
- Frida 17.31.1 (client and server)

## Reproduce

```bash
cd challenge
python3 tools/gen_recipes.py          # regenerate Recipes.kt / DecoderBank.kt
export JAVA_HOME=/path/to/jdk21
export ANDROID_HOME=/path/to/android-sdk

# Regenerate the envelope (optional; it is already checked in):
VAULT_FLAG="$(cat ../flag.txt)" \
VAULT_CORRECT_INDEX=67 \
VAULT_WRONG_INDEX=31 \
VAULT_OUT="$PWD/app/src/main/assets/vault.dat" \
VAULT_META="$PWD/answer.json" \
./gradlew :vaultcore:run

./gradlew :vaultcore:test :app:testDebugUnitTest
./gradlew :app:assembleRelease
```

The envelope generator runs the same Kotlin recipe/crypto code as the APK, so
there is no second implementation to drift. The generator is unreferenced by
the app and is removed by R8; verify with JADX that no `GenerateKt` class is in
the release DEX.

## R8 surface

`app/proguard-rules.pro` keeps:

- `club.alphactf.vault.crypto.DecoderBank` and its static
  `d001(byte[])` through `d100(byte[])` methods;
- `club.alphactf.vault.crypto.VaultRuntime`;
- `club.alphactf.vault.VaultRepository.readEnvelope(Context)`.

JADX on the release APK shows exactly 100 `public static final byte[] dNNN(byte[])`
methods in `DecoderBank`, and `VaultRepository.readEnvelope` remains public
static. The full flag is absent from `classes.dex`; only the required
`Alphactf{` parser prefix appears.

## Local verification

- `:vaultcore:test`: HKDF RFC 5869 vector, record round-trip/corruption,
  100 unique recipe IKMs, exactly one `VLT1` result, deterministic decoys,
  malformed-input safety.
- `:app:testDebugUnitTest`: release DEX-shaped reflection test (100 static
  methods), official `assets/vault.dat` has exactly one valid record, malformed
  inputs return 96-byte decoys.
- Emulator UI: app installs and launches offline, shows `VAULT LOCKED`, and the
  `OPEN VAULT` button displays only `Unable to open vault.` No flag or crypto
  details appear in logcat.
- Frida: the reference script invoked all 100 methods in-process on an x86_64
  API 36 emulator, identified exactly `d067`, and recovered the flag. The live
  run was repeated against the R8-minified release DEX through a Frida Gadget
  repackage (the available emulator image is a Google Play production build and
  cannot run `frida-server` as root). The unmodified release APK was tested for
  install, launch, offline operation and the generic failure path.
- The Gadget repackage adds the INTERNET permission and a native library but
  leaves the release DEX unchanged. Running the reference script against a
  rooted emulator with `frida-server` remains the official target and should be
  repeated by a maintainer with a rootable image.
- Frida 17 does not bundle the Java bridge into raw agents. Use the Frida CLI
  for this script, or compile it with `frida-java-bridge`/`frida-compile` before
  loading it through the Python API. Static decoder calls use
  `Bank[name](input)`, not `method.call(null, input)`.

## Deviations from the design document

- Flag wrapper is `Alphactf{...}` to match the AlphaCTF 2026 repository
  validator (the document used `AlphaCTF{...}`).
- The record parser allows a 56-byte flag instead of the document's 55-byte
  limit because the organizer's requested flag is 56 bytes. The 96-byte record
  still has one zero padding byte.
- The deterministic runtime context uses package name, format ID and build tag.
  It deliberately omits the payload SHA-256 because the payload digest would be
  circular: the payload is generated from key material that depends on the
  runtime context.
- The release build uses R8 with narrow keep rules; the document allows this
  when the challenge surface is preserved.
