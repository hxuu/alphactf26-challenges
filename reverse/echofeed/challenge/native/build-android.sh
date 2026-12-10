#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NDK="${ANDROID_NDK_HOME:-${ANDROID_HOME:-$HOME/Android/Sdk}/ndk/27.1.12297006}"
TOOLCHAIN="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin"
JNI_DIR="$ROOT/android/app/src/main/jniLibs"

export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$TOOLCHAIN/aarch64-linux-android26-clang"
export CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER="$TOOLCHAIN/x86_64-linux-android26-clang"
export AR_aarch64_linux_android="$TOOLCHAIN/llvm-ar"
export AR_x86_64_linux_android="$TOOLCHAIN/llvm-ar"
export CC_aarch64_linux_android="$TOOLCHAIN/aarch64-linux-android26-clang"
export CC_x86_64_linux_android="$TOOLCHAIN/x86_64-linux-android26-clang"

cd "$ROOT/native"
cargo test
cargo build --release --target aarch64-linux-android
cargo build --release --target x86_64-linux-android

mkdir -p "$JNI_DIR/arm64-v8a" "$JNI_DIR/x86_64"
cp target/aarch64-linux-android/release/libechofeed_legacy.so "$JNI_DIR/arm64-v8a/"
cp target/x86_64-linux-android/release/libechofeed_legacy.so "$JNI_DIR/x86_64/"
echo "copied native libraries to $JNI_DIR"
