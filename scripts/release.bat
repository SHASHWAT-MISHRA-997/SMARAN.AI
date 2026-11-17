@echo off
REM SMARAN.AI Release Build Script for Windows
REM Usage: scripts\release.bat [version]

set VERSION=%1
if "%VERSION%"=="" (
  echo Usage: %0 ^<version^>
  echo Example: %0 1.2.0
  exit /b 1
)

REM Validate version format (X.Y.Z)
for /f "tokens=1-3 delims=." %%a in ("%VERSION%") do (
  set MAJOR=%%a
  set MINOR=%%b
  set PATCH=%%c
)

if "%MAJOR%"=="" if "%MINOR%"=="" if "%PATCH%"=="" (
  echo Error: Version must be in format X.Y.Z (e.g., 1.2.0)
  exit /b 1
)

REM Convert semver to versionCode (1.2.0 -> 1200)
set /a VERSION_CODE=%MAJOR%*1000 + %MINOR%*100 + %PATCH%*10

set ROOT_DIR=%~dp0..
set FRONTEND_DIR=%ROOT_DIR%frontend
set ANDROID_DIR=%FRONTEND_DIR%android

echo 🚀 Building SMARAN.AI v%VERSION% (versionCode: %VERSION_CODE%)

REM Update package.json
echo 📝 Updating package.json...
cd /d "%FRONTEND_DIR%"
npm version %VERSION% --no-git-tag-version

REM Update Android build.gradle
echo 📝 Updating Android version...
powershell -Command "(Get-Content '%ANDROID_DIR%\app\build.gradle') -replace 'versionCode \d+', 'versionCode %VERSION_CODE%' | Set-Content '%ANDROID_DIR%\app\build.gradle'"
powershell -Command "(Get-Content '%ANDROID_DIR%\app\build.gradle') -replace 'versionName \".*\"', 'versionName \"%VERSION%\"' | Set-Content '%ANDROID_DIR%\app\build.gradle'"

REM Build frontend
echo 🔨 Building frontend...
npm run build

REM Sync Capacitor
echo 🔄 Syncing Capacitor...
npx cap sync android

REM Build Android
echo 📱 Building Android...
cd /d "%ANDROID_DIR%"
if exist keystore.properties (
  ./gradlew.bat bundleRelease assembleRelease
  echo ✅ Android release build complete
  echo    AAB: app\build\outputs\bundle\release\app-release.aab
  echo    APK: app\build\outputs\apk\release\app-release.apk
) else (
  echo ⚠️  keystore.properties not found - building unsigned
  ./gradlew.bat assembleRelease
  echo ✅ Android unsigned build complete
  echo    APK: app\build\outputs\apk\release\app-release-unsigned.apk
)

REM Build Windows
echo 🪟 Building Windows...
cd /d "%FRONTEND_DIR%"
npx cap copy windows
npx cap open windows
echo ⚠️  Complete the build in Visual Studio (Release, x64)

echo.
echo ✅ Release build complete for v%VERSION%
echo.
echo Next steps:
echo   1. Test the APK/AAB on a device
echo   2. Create git tag: git tag v%VERSION% && git push origin v%VERSION%
echo   3. GitHub Actions will create release and upload artifacts
echo   4. Upload AAB to Play Console or use automated publishing