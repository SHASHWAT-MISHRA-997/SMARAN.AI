#!/usr/bin/env bash
# Cross-compile leejet/stable-diffusion.cpp for SMARAN.AI Android (arm64-v8a)
# Places libsd_cli.so into frontend/android/app/src/main/jniLibs/arm64-v8a/
set -euo pipefail

ANDROID_NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK:-}}"
if [[ -z "$ANDROID_NDK" && -n "${ANDROID_HOME:-}" && -d "${ANDROID_HOME}/ndk" ]]; then
  ANDROID_NDK="$(ls -d "${ANDROID_HOME}/ndk/"* 2>/dev/null | sort -V | tail -n 1 || true)"
fi
if [[ -z "$ANDROID_NDK" || ! -d "$ANDROID_NDK" ]]; then
  echo "Android NDK not found. Set ANDROID_NDK_HOME or install NDK under ANDROID_HOME/ndk."
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WORK_DIR="${WORK_DIR:-/tmp/smaran-sdcpp-android}"
JNI_OUT="$ANDROID_DIR/app/src/main/jniLibs/arm64-v8a"
SD_CPP_COMMIT="0d71f96"

mkdir -p "$WORK_DIR" "$JNI_OUT"
if [[ ! -d "$WORK_DIR/stable-diffusion.cpp/.git" ]]; then
  git clone --depth 1 --recursive https://github.com/leejet/stable-diffusion.cpp.git "$WORK_DIR/stable-diffusion.cpp"
  git -C "$WORK_DIR/stable-diffusion.cpp" fetch --depth 1 origin "$SD_CPP_COMMIT" || true
  git -C "$WORK_DIR/stable-diffusion.cpp" checkout "$SD_CPP_COMMIT" || true
  git -C "$WORK_DIR/stable-diffusion.cpp" submodule update --init --recursive
fi

cmake -S "$WORK_DIR/stable-diffusion.cpp" -B "$WORK_DIR/build-arm64" \
  -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI=arm64-v8a \
  -DANDROID_PLATFORM=android-26 \
  -DCMAKE_BUILD_TYPE=Release \
  -DSD_BUILD_SHARED_LIBS=OFF

JOBS="${SD_BUILD_JOBS:-$(nproc 2>/dev/null || echo 2)}"
cmake --build "$WORK_DIR/build-arm64" --target sd-cli -j"$JOBS" || cmake --build "$WORK_DIR/build-arm64" --target sd -j"$JOBS"

BIN_PATH=""
for candidate in "$WORK_DIR/build-arm64/bin/sd-cli" "$WORK_DIR/build-arm64/bin/sd" "$WORK_DIR/build-arm64/sd-cli" "$WORK_DIR/build-arm64/sd"; do
  if [[ -f "$candidate" ]]; then
    BIN_PATH="$candidate"
    break
  fi
done
if [[ -z "$BIN_PATH" ]]; then
  echo "Compiled binary not found in $WORK_DIR/build-arm64"
  exit 1
fi

cp "$BIN_PATH" "$JNI_OUT/libsd_cli.so"
chmod 755 "$JNI_OUT/libsd_cli.so"
echo "Installed $JNI_OUT/libsd_cli.so ($(wc -c < "$JNI_OUT/libsd_cli.so") bytes)"
