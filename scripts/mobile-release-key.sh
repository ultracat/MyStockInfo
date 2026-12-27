#!/usr/bin/env bash
# Android 배포 서명 키를 만들고 GitHub 비밀값 4개로 등록한다 — 저장소 소유자가 처음 한 번만, 자기 터미널에서 직접 실행한다(암호를 물어본다).
#   npm run mobile:release-key              키 만들기 + 비밀값 등록
#   npm run mobile:release-key -- --no-upload   키만 만들기(비밀값은 나중에)
# - Java(keytool) 없이 openssl로 PKCS12 키 저장소를 만든다. Gradle·apksigner·Play 업로드가 그대로 읽는다.
# - 키 파일은 저장소 밖(기본 ~/MyStock-release-key, MYSTOCK_KEY_DIR로 바꿈)에 두고, 이미 있으면 절대 덮어쓰지 않는다.
#   ⚠ 이 키나 암호를 잃으면 이미 설치한 사람에게 업데이트를 줄 수 없다(지우고 다시 설치해야 함 — 증권사 키도 지워진다). 백업이 꼭 필요하다.
# - 암호는 화면·명령줄 인자·파일에 남기지 않는다(openssl엔 환경변수, gh엔 표준 입력으로 넘긴다).
set -euo pipefail
umask 077
repo="ultracat/MyStockInfo"
dir="${MYSTOCK_KEY_DIR:-$HOME/MyStock-release-key}"
alias_name="mystock"
store="$dir/mystock-release.p12"
upload=1
[ "${1:-}" = "--no-upload" ] && upload=0

fail() { echo "오류: $1" >&2; exit 1; }
[ ! -e "$store" ] || fail "$store 가 이미 있습니다 — 덮어쓰지 않습니다. 이 키를 계속 쓰세요"
case "$dir/" in "$(cd "$(dirname "$0")/.." && pwd)"/*) fail "키는 저장소 밖에 두어야 합니다" ;; esac
if [ "$upload" = 1 ]; then
  command -v gh >/dev/null || fail "gh(GitHub CLI)가 없습니다 — 설치하거나 --no-upload로 실행하세요"
  existing="$(gh secret list -R "$repo" --json name --jq '.[].name')" || fail "GitHub 비밀값 목록을 읽지 못했습니다(gh auth login 확인)"
  if grep -q '^MYSTOCK_RELEASE_' <<<"$existing"; then fail "배포 키 비밀값이 이미 등록돼 있습니다 — 키를 바꾸면 기존 설치본을 업데이트할 수 없습니다"; fi
fi

read -r -s -p "새 키 암호(12자 이상): " KEY_PASS; echo
read -r -s -p "한 번 더: " again; echo
[ "$KEY_PASS" = "$again" ] || fail "두 암호가 다릅니다"
[ "${#KEY_PASS}" -ge 12 ] || fail "12자 이상이어야 합니다"
printf '%s' "$KEY_PASS" | LC_ALL=C grep -q '^[!-~]*$' || fail "영문·숫자·기호만 쓰세요(공백·한글 없이)"
export KEY_PASS

mkdir -p "$dir"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
openssl req -x509 -newkey rsa:4096 -sha256 -days 10950 -subj "/CN=MyStock" \
  -keyout "$work/key.pem" -out "$work/cert.pem" -passout env:KEY_PASS 2>/dev/null
openssl pkcs12 -export -name "$alias_name" -inkey "$work/key.pem" -in "$work/cert.pem" \
  -passin env:KEY_PASS -passout env:KEY_PASS -out "$work/store.p12"
mv -n "$work/store.p12" "$store"

if [ "$upload" = 1 ]; then
  base64 < "$store" | tr -d '\n' | gh secret set MYSTOCK_RELEASE_KEYSTORE_BASE64 -R "$repo"
  printf '%s' "$KEY_PASS" | gh secret set MYSTOCK_RELEASE_STORE_PASSWORD -R "$repo"
  printf '%s' "$KEY_PASS" | gh secret set MYSTOCK_RELEASE_KEY_PASSWORD -R "$repo"
  printf '%s' "$alias_name" | gh secret set MYSTOCK_RELEASE_KEY_ALIAS -R "$repo"
fi

echo
echo "키 파일: $store (별칭 $alias_name)"
echo "Google Cloud의 Android OAuth 클라이언트에 넣을 SHA-1(비밀 아님):"
openssl x509 -in "$work/cert.pem" -noout -fingerprint -sha1 | sed 's/.*=/  /'
echo
echo "⚠ 키 파일과 암호를 지금 다른 곳에도 백업하세요. 잃으면 이미 설치한 사람에게 업데이트를 줄 수 없습니다."
