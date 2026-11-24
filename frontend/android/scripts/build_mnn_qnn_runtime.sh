#!/usr/bin/env bash
# Package Local Dream's MNN (CPU) + Qualcomm QNN (Snapdragon NPU) C++ runner
# for SMARAN.AI Android (arm64-v8a).
# Outputs:
#   frontend/android/app/src/main/jniLibs/arm64-v8a/libstable_diffusion_core.so
#   frontend/android/app/src/main/assets/qnnlibs/*.so
#   frontend/android/app/src/main/assets/licenses/...
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WORK_DIR="${WORK_DIR:-/tmp/smaran-mnn-qnn-android}"
JNI_OUT="$ANDROID_DIR/app/src/main/jniLibs/arm64-v8a"
QNN_OUT="$ANDROID_DIR/app/src/main/assets/qnnlibs"
LICENSE_OUT="$ANDROID_DIR/app/src/main/assets/licenses"

LOCAL_DREAM_VERSION="v2.8.1"
LOCAL_DREAM_APK_URL="https://github.com/xororz/local-dream/releases/download/${LOCAL_DREAM_VERSION}/LocalDream_armv8a_2.8.1.apk"

mkdir -p "$WORK_DIR" "$JNI_OUT" "$QNN_OUT" "$LICENSE_OUT"

if [[ -n "${QNN_SDK_ROOT:-}" && -d "${QNN_SDK_ROOT}" ]]; then
  ANDROID_NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK:-${ANDROID_NDK_ROOT:-}}}"
  if [[ -z "$ANDROID_NDK" && -n "${ANDROID_HOME:-}" && -d "${ANDROID_HOME}/ndk" ]]; then
    ANDROID_NDK="$(ls -d "${ANDROID_HOME}/ndk/"* 2>/dev/null | sort -V | tail -n 1 || true)"
  fi
  if [[ -z "$ANDROID_NDK" || ! -d "$ANDROID_NDK" ]]; then
    echo "Android NDK not found. Set ANDROID_NDK_HOME or install NDK under ANDROID_HOME/ndk."
    exit 1
  fi
  export ANDROID_NDK_HOME="$ANDROID_NDK"
  export ANDROID_NDK="$ANDROID_NDK"
  export ANDROID_NDK_ROOT="$ANDROID_NDK"

  if [[ ! -d "$WORK_DIR/local-dream/.git" ]]; then
    git clone --depth 1 https://github.com/xororz/local-dream.git "$WORK_DIR/local-dream"
    git -C "$WORK_DIR/local-dream" submodule update --init --recursive --depth 1
  fi

  CPP_DIR="$WORK_DIR/local-dream/app/src/main/cpp"
  cd "$CPP_DIR"
  cmake --preset android-release \
    -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK/build/cmake/android.toolchain.cmake" \
    -DCMAKE_ANDROID_NDK="$ANDROID_NDK" \
    -DQNN_SDK_ROOT="$QNN_SDK_ROOT"
  cmake --build --preset android-release

  CORE_SO=""
  for candidate in "$CPP_DIR/build/android/bin/arm64-v8a/libstable_diffusion_core.so" "$CPP_DIR/build/android/libstable_diffusion_core.so"; do
    if [[ -f "$candidate" ]]; then
      CORE_SO="$candidate"
      break
    fi
  done
  if [[ -n "$CORE_SO" ]]; then
    cp "$CORE_SO" "$JNI_OUT/libstable_diffusion_core.so"
    chmod 755 "$JNI_OUT/libstable_diffusion_core.so"
  fi
  if [[ -d "$CPP_DIR/build/android/qnnlibs" ]]; then
    cp "$CPP_DIR/build/android/qnnlibs/"*.so "$QNN_OUT/" 2>/dev/null || true
  fi
  if [[ -d "$CPP_DIR/build/android/qnn-notices" ]]; then
    mkdir -p "$LICENSE_OUT/qnn"
    cp "$CPP_DIR/build/android/qnn-notices/"* "$LICENSE_OUT/qnn/" 2>/dev/null || true
  fi
else
  APK_PATH="$WORK_DIR/LocalDream_armv8a_2.8.1.apk"
  if [[ ! -s "$APK_PATH" ]]; then
    echo "Downloading official xororz/local-dream ${LOCAL_DREAM_VERSION} APK (QNN_SDK_ROOT not set)..."
    curl -fL --retry 3 --retry-delay 3 -o "$APK_PATH" "$LOCAL_DREAM_APK_URL"
  fi

  echo "Extracting arm64-v8a MNN/QNN runtime libraries..."
  unzip -o -j "$APK_PATH" "lib/arm64-v8a/libstable_diffusion_core.so" -d "$JNI_OUT"
  chmod 755 "$JNI_OUT/libstable_diffusion_core.so"
  # The QNN libraries are no longer bundled: the phone downloads Local Dream's
  # release on first NPU use (LocalImageEngine.ensureQnnLibsUnpacked).

  rm -rf "$WORK_DIR/apk_licenses"
  mkdir -p "$WORK_DIR/apk_licenses"
  if unzip -o "$APK_PATH" "assets/licenses/*" -d "$WORK_DIR/apk_licenses" >/dev/null 2>&1; then
    if [[ -d "$WORK_DIR/apk_licenses/assets/licenses" ]]; then
      cp -r "$WORK_DIR/apk_licenses/assets/licenses/"* "$LICENSE_OUT/" 2>/dev/null || true
    fi
  fi
fi

cat > "$LICENSE_OUT/NOTICE-local-dream.txt" <<'EOF'
This build includes the native on-device image diffusion core (`libstable_diffusion_core.so`)
from the project below. Its Qualcomm AI Engine Direct (QNN) runtime libraries are not bundled:
on Snapdragon phones the app downloads them from that project's own release on first use.
Source:
  xororz/local-dream (v2.8.1) - https://github.com/xororz/local-dream
  License: Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)
Used strictly for non-commercial open-source distribution in SMARAN.AI, consistent with
the non-commercial license scope documented in frontend/android/app/build.gradle.
Qualcomm AI Runtime (QNN) notices are preserved alongside this file in assets/licenses/.
EOF

if [[ ! -f "$JNI_OUT/libstable_diffusion_core.so" ]]; then
  echo "ERROR: Missing $JNI_OUT/libstable_diffusion_core.so"
  exit 1
fi

echo "Verified MNN/QNN runtime:"
ls -lh "$JNI_OUT/libstable_diffusion_core.so"
ls -1 "$QNN_OUT"/*.so | wc -l | xargs -I{} echo "QNN .so files bundled: {}"
