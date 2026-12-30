#!/usr/bin/env bash
# Build the PassUp Android APK and add it to a GitHub release.
#
#   ./release-apk.sh               build, then publish release v<version>
#   ./release-apk.sh --build-only  only build; the APK goes to dist/
#
# Before a new release, raise "version" and "android.versionCode" in
# passup/app.json, then commit and push. Running it again for the same version
# replaces the APK in that release.
set -euo pipefail

REPO="Hemanth509h/PassUp"
OWNER="Hemanth509h"
APK_NAME="passup.apk"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$ROOT/passup"

install_packages() { npx --yes pnpm@10.34.10 install --frozen-lockfile; }

fail() { echo "Error: $*" >&2; exit 1; }

BUILD_ONLY=false
case "${1:-}" in
  "") ;;
  --build-only) BUILD_ONLY=true ;;
  *) fail "unknown option '$1'. Use --build-only or nothing." ;;
esac

for tool in node npx java; do
  command -v "$tool" >/dev/null || fail "'$tool' is not installed."
done
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
[ -d "$ANDROID_HOME" ] || fail "Android SDK not found. Set ANDROID_HOME."

VERSION="$(node -p "require('$APP/app.json').expo.version")"
TAG="v$VERSION"

# Check everything about the release first: a build takes several minutes.
if ! $BUILD_ONLY; then
  command -v gh >/dev/null || fail "GitHub CLI (gh) is not installed."
  # Use the owner's account even when another one is active in gh.
  GH_TOKEN="${GH_TOKEN:-$(gh auth token --user "$OWNER" 2>/dev/null)}" ||
    fail "sign in first: gh auth login (as $OWNER)"
  export GH_TOKEN
  [ -z "$(git -C "$ROOT" status --porcelain)" ] || fail "commit your changes first."
  COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
  gh api "repos/$REPO/commits/$COMMIT" --silent 2>/dev/null ||
    fail "push your commits to GitHub first."
fi

echo "==> Building $APK_NAME $VERSION"
cd "$APP"
[ -d node_modules ] || install_packages
export CI=1 EXPO_NO_TELEMETRY=1 NODE_ENV=production
npx expo prebuild --platform android --no-install
# Real phones are ARM; leaving out x86 halves the size and build time.
(cd android && ./gradlew assembleRelease \
  -PreactNativeArchitectures=arm64-v8a,armeabi-v7a)

mkdir -p "$ROOT/dist"
APK="$ROOT/dist/$APK_NAME"
cp android/app/build/outputs/apk/release/app-release.apk "$APK"
echo "==> Built $APK ($(du -h "$APK" | cut -f1))"
if $BUILD_ONLY; then exit 0; fi

if gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  gh release upload "$TAG" "$APK" -R "$REPO" --clobber
else
  gh release create "$TAG" "$APK" -R "$REPO" --target "$COMMIT" \
    --title "$TAG" --generate-notes --latest
fi
echo "==> Published: https://github.com/$REPO/releases/tag/$TAG"
