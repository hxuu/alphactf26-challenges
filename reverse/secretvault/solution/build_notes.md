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
| Envelope SHA-256 | `d69be6f9788534f97922e9b6bd0c25f0dc1353eb179d7ceb3fd3d14c467f63f8` |
| Record SHA-256 | `3508c86aa9a0a2807b64980fa1baac2dd971e35b0b0635af2b5bb0c2f570048e` |
| Flag SHA-256 | `283d45122f0aa1384a07993d5d5c1e7aa00555666b44087a05d0fbe4edcf256f` |
| Envelope size | 177 bytes |
| Release APK SHA-256 | `8268290fa3e713ffc1269d4f81c82368702f7ab315696202f0d0d7086c49ba61` |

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
- The deterministic runtime context uses package name, format ID and build tag.
  It deliberately omits the payload SHA-256 because the payload digest would be
  circular: the payload is generated from key material that depends on the
  runtime context.
- The release build uses R8 with narrow keep rules; the document allows this
  when the challenge surface is preserved.
