#!/usr/bin/env bash
set -euo pipefail

# Expo Go contains the native modules for one SDK; keep its APK aligned with the app.
test "$(node -p 'require("expo/package.json").version.split(".")[0]')" = 54
android_artifacts="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/andia-android-e2e"
mkdir -p "$android_artifacts"
expo_apk="$android_artifacts/Expo-Go-54.0.8.apk"
curl --fail --location --retry 3 \
  'https://github.com/expo/expo-go-releases/releases/download/Expo-Go-54.0.8/Expo-Go-54.0.8.apk' \
  --output "$expo_apk"
printf '%s  %s\n' 'd72ed2cec15bf029c942d1cb70c933976ec83048e00d130bbfa6bad8cf22331a' "$expo_apk" | sha256sum --check

adb wait-for-device
adb install -r "$expo_apk"
adb shell pm clear host.exp.exponent
adb reverse tcp:8081 tcp:8081

CI=1 EXPO_NO_TELEMETRY=1 npx expo start --go --localhost --port 8081 > expo.log 2>&1 &
metro_process_id=$!
cleanup() {
  adb logcat -d > android-e2e-logcat.txt || true
  kill "$metro_process_id" 2>/dev/null || true
}
trap cleanup EXIT

for attempt in $(seq 1 60); do
  if curl --fail --silent http://127.0.0.1:8081/status > /dev/null; then
    break
  fi
  if ! kill -0 "$metro_process_id" 2>/dev/null; then
    cat expo.log
    exit 1
  fi
  if [ "$attempt" -eq 60 ]; then
    cat expo.log
    exit 1
  fi
  sleep 5
done

adb shell am start -W -a android.intent.action.VIEW \
  -d 'exp://127.0.0.1:8081' host.exp.exponent
maestro test .maestro/flows/onboarding.yaml
