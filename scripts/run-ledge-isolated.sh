#!/bin/sh
# Uses the same offline runtime layout as the project's run-isolated.sh.
set -eu
if [ "${1:-}" = --inside ]; then
  test "$PWD" = /work && test ! -e /mnt/e && test ! -e /home && test ! -e /etc/resolv.conf && test "$HOME" = /tmp/home
  test -z "${DATABASE_URL:-}${CLOUDFLARE_API_TOKEN:-}"
  if [ "${2:-}" = baseline ]; then node --import tsx --test src/game/ai-ledge-pursuit.test.ts > artifacts/unit.log; exit 0; fi
  node --import tsx --test src/game/ai-*.test.ts src/game/stage.test.ts src/game/engine.test.ts src/tournament-battle.test.ts > artifacts/unit.log
  if [ "${2:-}" = logic ]; then exit 0; fi
  node node_modules/vite/bin/vite.js build --configLoader runner > artifacts/build.log
  node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/server.log 2>&1 &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  node -e 'const wait=async()=>{for(let n=0;n<100;n++){try{if((await fetch("http://127.0.0.1:5173")).ok)return;}catch{}await new Promise(r=>setTimeout(r,100));}process.exit(1)};wait()'
  node scripts/check-ledge-pursuit.mjs
  exit 0
fi
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
r=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
test -x "$r/runtime/bin/node" && test -x "$r/manual-browser/chrome-headless-shell-linux64/chrome-headless-shell" && test -d "$r/project/node_modules/tsx" || { printf '%s
' 'Missing offline isolation runtime' >&2; exit 2; }
w=$(mktemp -d /var/tmp/glorton-ledge-XXXXXX)
mkdir -p "$w/scripts" "$w/artifacts"
cp "$source_dir/scripts/run-ledge-isolated.sh" "$w/scripts/"
if [ -f "$source_dir/scripts/check-ledge-pursuit.mjs" ]; then cp "$source_dir/scripts/check-ledge-pursuit.mjs" "$w/scripts/"; fi
src="$source_dir/src"
if [ "${1:-}" = baseline ]; then cp -r "$src" "$w/baseline-src"; src="$w/baseline-src"; cp "${2:?baseline directory}/engine.ts" "$2/ai-navigation.ts" "$src/game/"; fi
cp "$source_dir/index.html" "$source_dir/package.json" "$source_dir/tsconfig.json" "$source_dir/vite.config.ts" "$w/"
status=0
bwrap --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin \
  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$r/fonts" /usr/local/share/fonts \
  --ro-bind "$r/runtime" /runtime --ro-bind "$r/manual-browser" /manual-browser \
  --bind "$w" /work --ro-bind "$src" /work/src --ro-bind "$source_dir/public" /work/public --ro-bind "$r/project/node_modules" /work/node_modules \
  --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv HOME /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin \
  --setenv CI 1 --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell \
  --chdir /work /bin/sh scripts/run-ledge-isolated.sh --inside "${1:-all}" > "$w/artifacts/browser.log" 2>&1 || status=$?
out="$source_dir/artifacts/ledge-pursuit-runs/$(basename "$w")"
mkdir -p "$out"
cp -r "$w/artifacts/." "$out/"
printf 'Evidence: %s
' "$out"
for log in unit build server browser; do [ ! -f "$out/$log.log" ] || tail -n 20 "$out/$log.log"; done
exit "$status"
