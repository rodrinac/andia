#!/usr/bin/env bash
set -euo pipefail

# Expo Go contains the native modules for one SDK; keep its APK aligned with the app.
test "$(node -p 'require("expo/package.json").version.split(".")[0]')" = 58
android_artifacts="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/andia-android-e2e"
mkdir -p "$android_artifacts"
expo_apk="$android_artifacts/Expo-Go-58.0.5.apk"
if [ ! -f "$expo_apk" ]; then
  curl --fail --location --retry 3 \
    'https://github.com/expo/expo-go-releases/releases/download/Expo-Go-58.0.5/Expo-Go-58.0.5.apk' \
    --output "$expo_apk"
fi
printf '%s  %s\n' 'd979cf81c56c5432c5aa69adc9497521ee72d1f87e92eee33bc949167a40f1a6' "$expo_apk" | shasum -a 256 -c

adb wait-for-device
# The slow CI emulator can raise ANR dialogs for system apps (e.g. the launcher) that cover Expo Go.
adb shell settings put global hide_error_dialogs 1
adb install -r "$expo_apk"
adb shell pm clear host.exp.exponent
adb shell pm grant host.exp.exponent android.permission.READ_MEDIA_IMAGES || true
adb shell pm grant host.exp.exponent android.permission.READ_MEDIA_VIDEO || true

# Seed a valid 1x1 PNG in MediaStore so the media-persistence Maestro flow can pick a real photo.
test_photo="$android_artifacts/andia-test-photo.png"
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "$test_photo"
adb push "$test_photo" /sdcard/Pictures/andia-test-photo.png
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/andia-test-photo.png >/dev/null 2>&1 || true
adb shell content call --uri content://media/external --method scan_volume --arg external_primary >/dev/null 2>&1 || true

metro_port="${ANDIA_E2E_PORT:-8081}"
adb reverse "tcp:$metro_port" "tcp:$metro_port"

CI=1 EXPO_NO_TELEMETRY=1 npx expo start --go --localhost --port "$metro_port" > expo.log 2>&1 &
metro_process_id=$!
cleanup() {
  adb logcat -d > android-e2e-logcat.txt || true
  adb shell uiautomator dump /sdcard/andia-e2e-ui.xml > /dev/null 2>&1 || true
  adb pull /sdcard/andia-e2e-ui.xml android-e2e-ui.xml > /dev/null 2>&1 || true
  adb exec-out screencap -p > android-e2e-screen.png || true
  kill "$metro_process_id" 2>/dev/null || true
}
trap cleanup EXIT

for attempt in $(seq 1 60); do
  if curl --fail --silent "http://127.0.0.1:$metro_port/status" > /dev/null; then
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

# Expo Go's floating tools button overlaps the modal's Save button and would swallow taps.
project_url="exp://127.0.0.1:$metro_port?__expo_disable_fab=1"
adb shell am start -W -a android.intent.action.VIEW \
  -d "$project_url" host.exp.exponent
maestro test -e "EXPO_PROJECT_URL=$project_url" .maestro/flows/onboarding.yaml
maestro test -e "EXPO_PROJECT_URL=$project_url" .maestro/flows/media-persistence.yaml
