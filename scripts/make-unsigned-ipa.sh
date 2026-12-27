#!/usr/bin/env bash
# 서명 없이 빌드한 iOS 앱(App.app)을 IPA로 묶는다 — .github/workflows/mobile-release.yml의 ios-ipa 잡이 부른다(macOS 전용: ditto·lipo·PlistBuddy).
#   bash scripts/make-unsigned-ipa.sh <App.app> <출력 폴더>   → <출력 폴더>/mystock-<버전>-ios-unsigned.ipa
# 받은 사람이 자기 Apple ID로 다시 서명해 설치한다(매뉴얼 16절). 개발자 서명·프로비저닝 정보가 섞이면 공개 파일에 팀 ID·기기 ID가 남으므로 여기서 막는다.
set -euo pipefail
app="${1:?App.app 경로}"
out="${2:?출력 폴더}"

fail() { echo "오류: $1" >&2; exit 1; }
[ -d "$app" ] || fail "$app 이 없습니다"
[ -f "$app/public/index.html" ] || fail "웹 번들(public/index.html)이 없습니다 — cap sync ios를 먼저 돌리세요"
[ -f "$app/PrivacyInfo.xcprivacy" ] || fail "개인정보 매니페스트가 없습니다"
[ ! -e "$app/embedded.mobileprovision" ] || fail "프로비저닝 프로필이 들어 있습니다 — 서명 없이 다시 빌드하세요"
# 먼저 변수에 받는다 — `codesign | grep -q`는 pipefail에서 grep이 먼저 끝나면 SIGPIPE로 "안 맞음"이 되기도 한다.
sig="$(codesign -dv "$app" 2>&1 || true)"
if grep -q '^TeamIdentifier=[A-Z0-9]\{10\}$' <<<"$sig"; then fail "개발자 팀으로 서명돼 있습니다"; fi
[ "$(lipo -archs "$app/App")" = arm64 ] || fail "arm64 실기기 빌드가 아닙니다"
[ "$(/usr/libexec/PlistBuddy -c 'Print :DTPlatformName' "$app/Info.plist")" = iphoneos ] || fail "실기기용 빌드가 아닙니다"

version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Info.plist")"
mkdir -p "$out"
ipa="$(cd "$out" && pwd)/mystock-$version-ios-unsigned.ipa"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/Payload"
ditto "$app" "$work/Payload/App.app"
rm -f "$ipa"
ditto -c -k --norsrc --keepParent "$work/Payload" "$ipa"
echo "$ipa"
