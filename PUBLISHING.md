# SMARAN.AI - Publishing Guide

This document describes how to build and publish SMARAN.AI to the Google Play Store and Microsoft Store.

## Prerequisites

### Google Play Store
1. **Google Play Console Account** - $25 one-time fee
2. **Service Account** with Play Developer API access
3. **Keystore** for signing (generated once, keep secure)

### Microsoft Store
1. **Partner Center Account** - $19 one-time fee
2. **App reserved in Partner Center**
3. **Certificate** for MSIX packaging

### Common
- Node.js 20+
- JDK 17+ (for Android)
- Android SDK 34+ (for Android)
- Windows 10/11 SDK (for Windows)

## Local Development Build

### Frontend Only
```bash
cd frontend
npm install
npm run build
```

### Android Debug Build
```bash
cd frontend
npm run build
npx cap copy android
cd android
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

### Android Release Build
```bash
cd frontend
npm run build
npx cap copy android

# Create keystore.properties from example
cp android/keystore.properties.example android/keystore.properties
# Edit keystore.properties with your keystore details

cd android
./gradlew bundleRelease
# Output: android/app/build/outputs/bundle/release/app-release.aab
```

### Windows Build
```bash
cd frontend
npm run build
npx cap add windows
npx cap copy windows
npx cap open windows
# In Visual Studio: Build > Build Solution (Release, x64)
# Output: windows/App/AppPackages/
```

## Keystore Generation (One-time)

```bash
keytool -genkey -v \
  -keystore keystore/smaran-release.jks \
  -alias smaran \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -storepass YOUR_STORE_PASSWORD \
  -keypass YOUR_KEY_PASSWORD \
  -dname "CN=SMARAN AI, OU=Engineering, O=SMARAN, L=City, ST=State, C=US"
```

**Important**: Backup the keystore file and passwords securely! Losing them means you cannot update the app on Play Store.

## GitHub Actions Automated Release

### Required Secrets
Go to GitHub Repository Settings > Secrets and Variables > Actions and add:

| Secret | Description |
|--------|-------------|
| `KEYSTORE_FILE` | Base64 encoded keystore file (`base64 -w0 keystore/smaran-release.jks`) |
| `KEYSTORE_PASSWORD` | Keystore password |
| `KEY_ALIAS` | Key alias (e.g., `smaran`) |
| `KEY_PASSWORD` | Key password |
| `PLAY_STORE_SERVICE_ACCOUNT` | Google Play service account JSON (base64 encoded) |

### Triggering a Release
Push a version tag:
```bash
git tag v1.2.0
git push origin v1.2.0
```

Or manually trigger from Actions tab with a version input.

### Artifacts Produced
- `app-release.aab` - Android App Bundle (for Play Store)
- `app-release.apk` - Android APK (for testing/sideload)
- Windows MSIX package (for Microsoft Store)

## Google Play Store Publishing

### Manual Upload
1. Go to [Play Console](https://play.google.com/console)
2. Select your app > Release > Production
3. Create new release > Upload `app-release.aab`
4. Fill in release notes
5. Review and rollout

### Automated (via GitHub Actions)
The workflow includes `publish-play-store` job that uses `r0adkll/upload-google-play` action.

**Required**: Service account with `Play Developer API` role:
1. Google Cloud Console > IAM > Service Accounts
2. Create service account > Grant `Play Developer` role
3. Download JSON key > Base64 encode > Add as `PLAY_STORE_SERVICE_ACCOUNT` secret

## Microsoft Store Publishing

### Manual Upload
1. Go to [Partner Center](https://partner.microsoft.com/dashboard)
2. Select your app > Start submission
3. Upload MSIX package from `windows/App/AppPackages/`
4. Fill in store listing details
5. Submit for certification

### Automated
The workflow includes a placeholder for Microsoft Store publishing. Requires:
- Partner Center API application
- Azure AD app registration
- Client ID/Secret with `Microsoft Store submission API` permissions

## Version Management

Version is synchronized from `frontend/package.json`:
- `versionCode` in `android/app/build.gradle` (integer)
- `versionName` in `android/app/build.gradle` (string)
- `version` in `frontend/package.json` (semver)

Update all three when releasing:
```bash
# package.json
"version": "1.2.0"

# android/app/build.gradle
versionCode 1200  # 1.2.0 -> 1200
versionName "1.2.0"
```

## Troubleshooting

### Android Build Fails
- Ensure JDK 17 is used (not 21+)
- Check `android/gradle/wrapper/gradle-wrapper.properties` for compatible Gradle version
- Run `./gradlew clean` before building

### Capacitor Sync Issues
```bash
cd frontend
npx cap sync android
```

### Windows Build Issues
- Ensure Windows 10 SDK is installed
- Use Visual Studio 2022 with UWP workload
- Check `windows/App/App.sln` opens correctly

### Keystore Issues
- If `keystore.properties` missing, only debug builds work
- If passwords wrong: `Failed to read key from keystore`
- If alias wrong: `Keystore was tampered with`

## App Store Assets Checklist

### Google Play Store
- [ ] High-res icon (512x512)
- [ ] Feature graphic (1024x500)
- [ ] Screenshots (phone, 7-inch, 10-inch)
- [ ] Short description (80 chars)
- [ ] Full description (4000 chars)
- [ ] Privacy policy URL
- [ ] App category & tags
- [ ] Content rating questionnaire

### Microsoft Store
- [ ] Store logo (50x50)
- [ ] Square 44x44 logo
- [ ] Square 150x150 logo
- [ ] Wide 310x150 logo
- [ ] Screenshots (1366x768 min)
- [ ] Description
- [ ] Privacy policy URL
- [ ] Age rating

## Security Notes

- Never commit `keystore.properties` or keystore files
- Rotate keystore if compromised (requires new Play Store app)
- Use GitHub Environments for production secrets
- Enable 2FA on all store accounts
- Regular dependency updates (`npm audit fix`, `./gradlew dependencyUpdates`)

## Support

For publishing issues:
- Check GitHub Actions logs
- Verify all secrets are set correctly
- Ensure version codes are incremented
- Test install on physical device before submitting