#!/bin/sh
# Build the Rust detector with rustup and the Android NDK.
set -eu
cd "$(dirname "$0")/.."

rust_version=1.90.0
ndk_version=28.2.13676358
ndk=${ANDROID_NDK_HOME:-${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}/ndk/$ndk_version}
case "$(uname -s)" in
    Linux) host=linux-x86_64 ;;
    Darwin) host=darwin-x86_64 ;;
    *) echo "Android Rust builds require Linux or macOS." >&2; exit 1 ;;
esac
toolchain=$ndk/toolchains/llvm/prebuilt/$host/bin
if [ ! -x "$toolchain/clang" ]; then
    echo "Install Android NDK $ndk_version under ANDROID_HOME/ndk or set ANDROID_NDK_HOME." >&2
    exit 1
fi
if ! command -v rustup >/dev/null; then
    echo "Install rustup to build the Android Rust targets." >&2
    exit 1
fi
if ! rustup run "$rust_version" rustc --version >/dev/null 2>&1; then
    rustup toolchain install "$rust_version" --profile minimal --no-self-update
fi
rustup target add --toolchain "$rust_version" \
    aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android

build_dir=$PWD/android/native/build
install_abi() {
    abi=$1
    target=$2
    # Clang calls the 32-bit ARM target armv7a, while Rust calls it armv7.
    clang_target=$3
    env_target=$(echo "$target" | tr '[:lower:]-' '[:upper:]_')
    env "CARGO_TARGET_${env_target}_LINKER=$toolchain/${clang_target}26-clang" \
        "CARGO_TARGET_${env_target}_RUSTFLAGS=-Clink-arg=-Wl,-z,max-page-size=16384" \
        rustup run "$rust_version" cargo build --locked --release \
        --manifest-path android/pitch-jni/Cargo.toml --target "$target" \
        --target-dir "$build_dir/rust-target"
    mkdir -p "$build_dir/generated/rustJni/$abi"
    cp "$build_dir/rust-target/$target/release/libktone_pitch.so" \
        "$build_dir/generated/rustJni/$abi/libktone_pitch.so"
}

install_abi arm64-v8a aarch64-linux-android aarch64-linux-android
install_abi armeabi-v7a armv7-linux-androideabi armv7a-linux-androideabi
install_abi x86_64 x86_64-linux-android x86_64-linux-android
install_abi x86 i686-linux-android i686-linux-android
