#!/bin/bash
# 타이머 맥 자동 설치: 터미널에 한 줄 붙여 넣으면 받기 → 설치 → 실행까지 해요.
#   curl -fsSL https://timer-apps.kimkh0118.workers.dev/install.sh | bash
# 이미 설치돼 있으면 최신 버전으로 바꿔요(설정은 그대로 남아요).
set -euo pipefail

# 사이트를 거쳐 받아요(실제 설치 수를 세요). 사이트가 안 되면 GitHub에서 바로 받아요.
URL="https://timer-apps.kimkh0118.workers.dev/download/timer/latest/mac-zip?src=install"
FALLBACK="https://github.com/kimkh0118/timer/releases/latest/download/Timer.zip"
NAME="타이머.app"

say() { printf '\033[1m%s\033[0m\n' "$1"; }
fail() { printf '\033[31m%s\033[0m\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "이 설치 명령은 맥 전용이에요."

# /Applications에 쓸 수 있으면 거기에, 아니면 내 계정의 응용 프로그램 폴더에 설치해요(관리자 암호 없이).
DEST="/Applications"
if [ ! -w "$DEST" ]; then DEST="$HOME/Applications"; mkdir -p "$DEST"; fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

say "⬇  타이머 최신 버전을 받는 중…"
curl -fL --progress-bar -o "$TMP/Timer.zip" "$URL" || curl -fL --progress-bar -o "$TMP/Timer.zip" "$FALLBACK" || fail "받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요."

say "📦 압축 푸는 중…"
ditto -x -k "$TMP/Timer.zip" "$TMP/out" || fail "압축을 풀지 못했어요."
[ -d "$TMP/out/$NAME" ] || fail "받은 파일이 올바르지 않아요."
codesign --verify --deep "$TMP/out/$NAME" 2>/dev/null || fail "받은 앱의 서명을 확인하지 못했어요."

# 켜져 있으면 끄고 바꿔요.
if pgrep -f "$NAME/Contents/MacOS/Timer" >/dev/null 2>&1; then
  say "⏹  켜져 있는 타이머를 끄는 중…"
  osascript -e 'tell application id "local.kkh.timer" to quit' >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -f "$NAME/Contents/MacOS/Timer" >/dev/null 2>&1 || break; sleep 0.5; done
  pkill -f "$NAME/Contents/MacOS/Timer" >/dev/null 2>&1 || true
fi

say "📁 $DEST 에 설치하는 중…"
rm -rf "$DEST/$NAME"
ditto "$TMP/out/$NAME" "$DEST/$NAME"
# 인터넷에서 받은 표시를 지워서 '확인되지 않은 개발자' 창 없이 바로 열려요.
xattr -dr com.apple.quarantine "$DEST/$NAME" 2>/dev/null || true

VER="$(defaults read "$DEST/$NAME/Contents/Info.plist" CFBundleShortVersionString 2>/dev/null || echo "")"
say "✅ 설치 완료${VER:+ (v$VER)}! 타이머를 여는 중…"
open "$DEST/$NAME"
