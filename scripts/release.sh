#!/usr/bin/env bash
# SMARAN.AI Release Build Script
# Usage: ./scripts/release.sh [version]

set -euo pipefail

VERSION="${1:-}"
if [[ -z "$VERSION" ]]; then
  echo "Usage: $0 <version>"
  echo "Example: $0 1.2.0"
  exit 1
fi

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Error: Version must be in format X.Y.Z (e.g., 1.2.0)"
  exit 1
fi

# Convert semver to versionCode (1.2.0 -> 1200)
VERSION_CODE=$(echo "$VERSION" | awk -F. '{print $1*1000 + $2*100 + $3*10}')

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"
ANDROID_DIR="$FRONTEND_DIR/android"

echo "🚀 Building SMARAN.AI v$VERSION (versionCode: $VERSION_CODE)"

# Update package.json
echo "📝 Updating package.json..."
cd "$FRONTEND_DIR"
npm version "$VERSION" --no-git-tag-version

# Update Android build.gradle
echo "📝 Updating Android version..."
sed -i "s/versionCode [0-9]*/versionCode $VERSION_CODE/" "$ANDROID_DIR/app/build.gradle"
sed -i "s/versionName \".*\"/versionName \"$VERSION\"/" "$ANDROID_DIR/app/build.gradle"

# Build frontend
echo "🔨 Building frontend..."
npm run build

# Sync Capacitor
echo "🔄 Syncing Capacitor..."
npx cap sync android

# Build Android
echo "📱 Building Android..."
cd "$ANDROID_DIR"
if [[ -f keystore.properties ]]; then
  ./gradlew bundleRelease assembleRelease
  echo "✅ Android release build complete"
  echo "   AAB: app/build/outputs/bundle/release/app-release.aab"
  echo "   APK: app/build/outputs/apk/release/app-release.apk"
else
  echo "⚠️  keystore.properties not found - building unsigned"
  ./gradlew assembleRelease
  echo "✅ Android unsigned build complete"
  echo "   APK: app/build/outputs/apk/release/app-release-unsigned.apk"
fi

# Build Windows (if on Windows)
if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "win32" ]]; then
  echo "🪟 Building Windows..."
  cd "$FRONTEND_DIR"
  npx cap copy windows
  npx cap open windows
  echo "⚠️  Complete the build in Visual Studio (Release, x64)"
else
  echo "ℹ️  Windows build skipped (run on Windows for MSIX)"
fi

echo ""
echo "✅ Release build complete for v$VERSION"
echo ""
echo "Next steps:"
echo "  1. Test the APK/AAB on a device"
echo "  2. Create git tag: git tag v$VERSION && git push origin v$VERSION"
echo "  3. GitHub Actions will create release and upload artifacts"
echo "  4. Upload AAB to Play Console or use automated publishing"