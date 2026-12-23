#!/usr/bin/env bash
# Amazon Appstore (Fire OS) APK policy gate for com.devino.caramel. Counts only, never values.
#
#   amazon-apk-asserts.sh <apk> --signed|--unsigned [expected-versionName]
#
# Used twice, on the same Amazon store configuration (-PCARAMEL_STORE=amazon, apps/caramel-android/app/build.gradle.kts):
#   - amazon-package.yml runs it on the SIGNED release APK it builds (--signed);
#   - release-android-app.yml runs it on every PR, in the existing verify job, on an UNSIGNED release build of the same
#     configuration (--unsigned), so a Google dependency that sneaks back in is red on the PR and not on the first dispatch.
#
# Needs aapt2 (PATH, or $ANDROID_HOME/build-tools/*) and unzip; --signed also needs apksigner from the same build-tools.
# Fails (exit 1) when the APK:
#   - is not the Caramel shell (controls, so a zero count cannot pass on an empty or wrong file: classes*.dex present,
#     com/devino/caramel/MainActivity in the dex, INTERNET requested, MainActivity in the manifest);
#   - has another package id than com.devino.caramel, is debuggable, or declares a versionName other than the expected one;
#   - does not match the requested signing mode (--signed: apksigner must verify with v2 or v3; --unsigned: it must not);
#   - requests BILLING, C2DM, POST_NOTIFICATIONS, an AD_ID / ACCESS_ADSERVICES entry or any com.google.android.gms permission;
#   - names firebase / gms / c2dm in the merged manifest, carries Google Play services, Firebase, Play Billing, Play
#     Core / Integrity, Credential Manager or googleid in the dex, google-services values in the resource table, or
#     google-services / firebase files.
# The PR build is R8-shrunk (release), so the dex scan reads the shrunk code that would ship; the manifest and resource
# scans read the merged result, so a library-contributed entry cannot hide.
set -euo pipefail

APP_ID="com.devino.caramel"
APK="${1:?usage: amazon-apk-asserts.sh <apk> --signed|--unsigned [expected-versionName]}"
shift
MODE=""
EXPECT_VN=""
for arg in "$@"; do
  case "$arg" in
    --signed | --unsigned) MODE="${arg#--}" ;;
    *) EXPECT_VN="$arg" ;;
  esac
done
[ -n "$MODE" ] || { echo "::error::pass --signed or --unsigned"; exit 1; }
[ -f "$APK" ] || { echo "::error::APK not found at $APK"; exit 1; }

BUILD_TOOLS=""
find_tool() { # name
  local found
  found="$(command -v "$1" || command -v "$1.bat" || true)"
  if [ -z "$found" ]; then
    for root in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}"; do
      [ -n "$root" ] || continue
      found="$(ls "$root"/build-tools/*/"$1" "$root"/build-tools/*/"$1".exe "$root"/build-tools/*/"$1".bat 2>/dev/null | sort -V | tail -1 || true)"
      [ -n "$found" ] && break
    done
  fi
  printf '%s' "$found"
}
AAPT2="$(find_tool aapt2)"
[ -n "$AAPT2" ] || { echo "::error::aapt2 not found (set ANDROID_HOME)"; exit 1; }

fail=0
bad() { echo "::error::$1"; fail=1; }

# ---- identity / version / debuggable -------------------------------------------------------------
BADGING="$("$AAPT2" dump badging "$APK")"
PKG="$(sed -nE "s/^package: name='([^']+)'.*/\1/p" <<<"$BADGING" | head -1)"
VC="$(sed -nE "s/^package: .* versionCode='([0-9]+)'.*/\1/p" <<<"$BADGING" | head -1)"
VN="$(sed -nE "s/^package: .* versionName='([^']*)'.*/\1/p" <<<"$BADGING" | head -1)"
echo "package=$PKG versionName=$VN versionCode=$VC mode=$MODE"
[ "$PKG" = "$APP_ID" ] || bad "package is '$PKG', expected $APP_ID"
[ -n "$VC" ] || bad "could not read versionCode from aapt2 badging"
if [ -n "$EXPECT_VN" ] && [ "$VN" != "$EXPECT_VN" ]; then bad "versionName '$VN' != expected '$EXPECT_VN'"; fi
if grep -q 'application-debuggable' <<<"$BADGING"; then bad "the APK is debuggable"; fi

# ---- signing mode --------------------------------------------------------------------------------
if [ "$MODE" = "signed" ]; then
  APKSIGNER="$(find_tool apksigner)"
  [ -n "$APKSIGNER" ] || { echo "::error::apksigner not found (set ANDROID_HOME)"; exit 1; }
  if SIG="$("$APKSIGNER" verify --verbose "$APK" 2>&1)"; then
    grep -Eq 'Verified using v[23] scheme \(APK Signature Scheme v[23]\): true' <<<"$SIG" || bad "the APK is not verified by signature scheme v2 or v3"
  else
    bad "the APK is NOT signed (apksigner verify failed)"
  fi
else
  APKSIGNER="$(find_tool apksigner)"
  if [ -n "$APKSIGNER" ] && "$APKSIGNER" verify "$APK" >/dev/null 2>&1; then
    bad "--unsigned was requested but the APK carries a valid signature"
  fi
  SIGFILES="$(unzip -Z1 "$APK" | grep -cE '^META-INF/[^/]+\.(RSA|DSA|EC)$' || true)"
  [ "$SIGFILES" = "0" ] || bad "--unsigned was requested but the APK holds $SIGFILES v1 signature block file(s)"
fi

# ---- permissions and manifest --------------------------------------------------------------------
PERMS="$("$AAPT2" dump permissions "$APK")"
echo "$PERMS"
grep -q 'android.permission.INTERNET' <<<"$PERMS" || bad "control: INTERNET permission missing (manifest not read?)"
for needle in 'POST_NOTIFICATIONS' 'com.android.vending.BILLING' 'com.google.android.c2dm' 'com.google.android.gms' 'AD_ID' 'ACCESS_ADSERVICES'; do
  if grep -q "$needle" <<<"$PERMS"; then bad "the APK requests a forbidden permission matching '$needle'"; fi
done
MANIFEST="$("$AAPT2" dump xmltree "$APK" --file AndroidManifest.xml)"
grep -q 'com.devino.caramel.MainActivity' <<<"$MANIFEST" || bad "control: MainActivity missing from the manifest (manifest not read?)"
FB="$(grep -ciE 'firebase|google\.android\.gms|c2dm|com\.android\.vending|billing|playservices' <<<"$MANIFEST" || true)"
echo "manifest lines naming firebase/gms/c2dm/vending/billing/playservices: $FB (expect 0)"
[ "$FB" = "0" ] || bad "the merged manifest names firebase/gms/c2dm/vending/billing/playservices ($FB lines): a Play dependency is still in the build"

# ---- dex scan ------------------------------------------------------------------------------------
DEXCOUNT="$(unzip -Z1 "$APK" | grep -cE '^classes[0-9]*\.dex$' || true)"
[ "$DEXCOUNT" -ge 1 ] || bad "control: no classes*.dex in the APK"
DEXTMP="$(mktemp)"
trap 'rm -f "$DEXTMP"' EXIT
unzip -p "$APK" 'classes*.dex' > "$DEXTMP"
[ -s "$DEXTMP" ] || bad "control: classes*.dex is empty"
count() { grep -a -c -F -- "$1" "$DEXTMP" || true; }
[ "$(count 'com/devino/caramel/MainActivity')" != "0" ] || bad "control: com/devino/caramel/MainActivity not in the dex"
[ "$(count 'kotlinx/serialization/')" != "0" ] || bad "control: kotlinx/serialization/ not in the dex (wrong or empty build?)"
declare -A FORBIDDEN=(
  ['com/google/android/gms/']='Google Play Services'
  ['com/google/firebase/']='Firebase'
  ['com/android/billingclient/']='Play Billing'
  ['com/google/android/play/']='Play Core / Integrity'
  ['com/google/android/libraries/identity/googleid']='googleid'
  ['androidx/credentials/']='Credential Manager (and its Play Services provider)'
)
for needle in "${!FORBIDDEN[@]}"; do
  n="$(count "$needle")"
  echo "dex references to ${FORBIDDEN[$needle]} ($needle): $n (expect 0)"
  [ "$n" = "0" ] || bad "the dex carries ${FORBIDDEN[$needle]} ($n references to $needle)"
done

# ---- google-services resources and files ---------------------------------------------------------
GS_RES="$("$AAPT2" dump resources "$APK" | grep -cE 'google_app_id|gcm_defaultSenderId|google_api_key|default_web_client_id|firebase_database_url' || true)"
echo "google-services resource matches: $GS_RES (expect 0)"
[ "$GS_RES" = "0" ] || bad "the resource table carries google-services values"
GS_FILES="$(unzip -Z1 "$APK" | grep -ciE 'google-services|firebase|play-services|billing' || true)"
echo "google-services/firebase/play-services/billing file entries: $GS_FILES (expect 0)"
[ "$GS_FILES" = "0" ] || bad "the APK carries google-services/firebase/play-services/billing files"

if [ "$fail" -ne 0 ]; then echo "Amazon APK gate FAILED"; exit 1; fi
echo "Amazon APK gate OK ($MODE): $PKG $VN ($VC), no Play Services / Firebase / Billing / Credential Manager / googleid / BILLING / c2dm / POST_NOTIFICATIONS"
