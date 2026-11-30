#!/usr/bin/env bash
# 소스에서 실행(./start.sh, npm run dev)하는 Linux에서 독·Alt+Tab에 앱 로고가 보이게 사용자 폴더에 .desktop과 아이콘을 깐다.
#
# 왜: GNOME(Wayland)은 창 아이콘(BrowserWindow icon)을 쓰지 않고 창의 app_id → 같은 이름의 .desktop → 아이콘 테마 순으로 찾는다.
# 소스 실행의 app_id는 `mystock-dev`(electron/src/main.ts의 setDesktopName)라, 이 이름의 .desktop과 아이콘이 없으면 톱니바퀴가 보인다.
# 배포본(.deb)은 mystock.desktop·hicolor 아이콘을 시스템에 깔아서 이 스크립트가 필요 없다 — 이름을 나눠 둘이 겹치지 않는다.
# sudo 없이 ~/.local/share 아래에만 쓰고, 내용이 같으면 아무것도 안 한다(start.sh가 매번 부른다).
#
# 사용: ./scripts/setup-linux-desktop.sh           설치·갱신
#       ./scripts/setup-linux-desktop.sh --remove  제거
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NAME=mystock-dev
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
APPS="$DATA/applications"
ICONS="$DATA/icons/hicolor"
DESKTOP="$APPS/$NAME.desktop"
# hicolor 테마는 1024x1024 디렉터리를 모른다 — 512 이하만 깐다.
SIZES="16 32 48 64 128 256 512"

say() { echo "[MyStock] $*"; }

[ "$(uname -s)" = "Linux" ] || exit 0

refresh() {
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$APPS" 2>/dev/null || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t "$ICONS" 2>/dev/null || true
}

if [ "${1:-}" = "--remove" ]; then
  rm -f "$DESKTOP"
  for s in $SIZES; do rm -f "$ICONS/${s}x${s}/apps/$NAME.png"; done
  refresh
  say "소스 실행용 .desktop·아이콘을 지웠습니다."
  exit 0
elif [ -n "${1:-}" ]; then
  echo "사용법: $0 [--remove]" >&2
  exit 2
fi

changed=0
for s in $SIZES; do
  src="$ROOT/build/icons/${s}x${s}.png"
  dst="$ICONS/${s}x${s}/apps/$NAME.png"
  [ -f "$src" ] || continue
  if ! cmp -s "$src" "$dst"; then
    install -Dm644 "$src" "$dst"
    changed=1
  fi
done

# NoDisplay: 앱 메뉴에는 안 보이고, 창과 아이콘을 잇는 데만 쓴다. Exec는 이 저장소의 start.sh(저장소를 옮기면 다시 써진다).
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
cat > "$TMP" <<EOF
[Desktop Entry]
Type=Application
Name=MyStock (소스 실행)
Comment=MyStock을 소스에서 실행 — $ROOT/scripts/setup-linux-desktop.sh가 만들었다(제거: --remove)
Exec="$ROOT/start.sh"
Terminal=true
Icon=$NAME
StartupWMClass=$NAME
NoDisplay=true
Categories=Office;
EOF
if ! cmp -s "$TMP" "$DESKTOP"; then
  install -Dm644 "$TMP" "$DESKTOP"
  changed=1
fi

if [ "$changed" = 1 ]; then
  refresh
  say "독·Alt+Tab 아이콘용 .desktop·아이콘을 설치했습니다($DESKTOP). 처음엔 GNOME이 바로 못 알아볼 수 있어 로그아웃 후 다시 로그인하면 확실합니다."
fi
