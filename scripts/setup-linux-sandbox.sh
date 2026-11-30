#!/usr/bin/env bash
# 소스에서 실행(./start.sh, npm run dev)하는 Linux에서 Electron 샌드박스가 뜨도록 AppArmor 프로필을 설치한다.
#
# 왜: Ubuntu 23.10 이후(24.04 LTS 포함)는 kernel.apparmor_restrict_unprivileged_userns=1이 기본이라, AppArmor 프로필이
# 없는 프로그램은 user namespace를 못 만든다. 그러면 Chromium은 SUID 헬퍼(chrome-sandbox)로 넘어가는데 npm이 푼
# chrome-sandbox는 root 소유 4755가 아니라서 "The SUID sandbox helper binary was found, but is not configured
# correctly"로 바로 죽는다. 이 저장소의 Electron 바이너리 하나에만 userns를 허락하는 프로필을 깐다 — 샌드박스는
# 켜진 채로 두고(--no-sandbox 아님), 경로 기준이라 npm install을 다시 해도 유지된다. 배포본(.deb)은 electron-builder의
# 설치 스크립트가 같은 일을 한다.
#
# 사용: ./scripts/setup-linux-sandbox.sh          설치(sudo 비밀번호를 묻는다)
#       ./scripts/setup-linux-sandbox.sh --check  설정이 필요한지만 확인(필요하면 종료 코드 1)
#       ./scripts/setup-linux-sandbox.sh --remove 설치한 프로필 제거
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ELECTRON_LINK="$ROOT/node_modules/electron/dist/electron"
SANDBOX="$ROOT/node_modules/electron/dist/chrome-sandbox"
RESTRICT_FILE=/proc/sys/kernel/apparmor_restrict_unprivileged_userns

say() { echo "[MyStock] $*"; }

if [ "$(uname -s)" != "Linux" ]; then
  say "Linux 전용 스크립트입니다."
  exit 0
fi

if [ ! -e "$ELECTRON_LINK" ]; then
  say "Electron이 설치돼 있지 않습니다 — 먼저 npm install을 실행하세요."
  exit 1
fi
# AppArmor는 심볼릭 링크를 푼 실제 경로로 프로필을 고른다.
ELECTRON_BIN="$(readlink -f "$ELECTRON_LINK")"
# 저장소를 여러 곳에 받아도 프로필이 서로 덮어쓰지 않게 경로로 이름을 나눈다.
PROFILE_NAME="mystock-dev-$(printf '%s' "$ELECTRON_BIN" | sha256sum | cut -c1-8)"
PROFILE_PATH="/etc/apparmor.d/$PROFILE_NAME"

# 설정이 필요한가: 제한이 켜져 있고, SUID 헬퍼도 준비 안 됐고, 이 바이너리를 가리키는 프로필도 없을 때.
needs_setup() {
  [ "$(cat "$RESTRICT_FILE" 2>/dev/null || echo 0)" = "1" ] || return 1
  if [ -u "$SANDBOX" ] && [ "$(stat -c %u "$SANDBOX")" = "0" ]; then return 1; fi
  if grep -qsF "\"$ELECTRON_BIN\"" /etc/apparmor.d/* 2>/dev/null; then return 1; fi
  return 0
}

case "${1:-}" in
  --check)
    needs_setup && exit 1 || exit 0
    ;;
  --remove)
    if [ -f "$PROFILE_PATH" ]; then
      say "AppArmor 프로필을 제거합니다: $PROFILE_PATH (sudo)"
      sudo apparmor_parser -R "$PROFILE_PATH" 2>/dev/null || true
      sudo rm -f "$PROFILE_PATH"
      say "제거했습니다."
    else
      say "설치된 프로필이 없습니다: $PROFILE_PATH"
    fi
    exit 0
    ;;
  "") ;;
  *)
    echo "사용법: $0 [--check|--remove]" >&2
    exit 2
    ;;
esac

if ! needs_setup; then
  say "설정이 필요 없습니다 — 이 시스템에선 Electron 샌드박스가 그대로 뜹니다."
  exit 0
fi

if ! command -v apparmor_parser >/dev/null 2>&1; then
  say "apparmor_parser가 없습니다. 대신 SUID 헬퍼를 설정하세요(npm install로 Electron을 다시 받으면 반복 필요):"
  say "  sudo chown root:root '$SANDBOX' && sudo chmod 4755 '$SANDBOX'"
  exit 1
fi

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
cat > "$TMP" <<EOF
# MyStock 개발 실행용 — $ROOT/scripts/setup-linux-sandbox.sh가 만들었다(제거: --remove).
# 이 Electron 바이너리에만 user namespace를 허락해 Chromium 샌드박스가 뜨게 한다.
abi <abi/4.0>,
include <tunables/global>

profile $PROFILE_NAME "$ELECTRON_BIN" flags=(unconfined) {
  userns,

  include if exists <local/$PROFILE_NAME>
}
EOF

# 22.04처럼 abi/4.0을 모르는 AppArmor면 여기서 걸린다(그런 버전엔 userns 제한 자체가 없다).
if ! apparmor_parser --skip-kernel-load --skip-cache -Q "$TMP" >/dev/null 2>&1; then
  say "이 시스템의 AppArmor가 프로필 형식을 지원하지 않습니다. 대신 SUID 헬퍼를 설정하세요:"
  say "  sudo chown root:root '$SANDBOX' && sudo chmod 4755 '$SANDBOX'"
  exit 1
fi

say "Ubuntu 23.10 이후의 user namespace 제한 때문에 Electron 샌드박스가 뜨지 않습니다."
say "이 저장소의 Electron에만 허용하는 AppArmor 프로필을 설치합니다(관리자 비밀번호 필요):"
say "  $PROFILE_PATH → $ELECTRON_BIN"
sudo install -m 644 "$TMP" "$PROFILE_PATH"
sudo apparmor_parser -r "$PROFILE_PATH"
say "완료했습니다. 이제 ./start.sh(또는 npm run dev)로 실행하세요."
