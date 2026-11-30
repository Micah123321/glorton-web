#!/bin/sh
# Uses the same offline runtime layout as the project's run-isolated.sh.
set -eu
if [ "${1:-}" = --inside ]; then
  test "$PWD" = /work && test ! -e /mnt/e && test ! -e /home && test ! -e /etc/resolv.conf && test "$HOME" = /tmp/home
  test -z "${DATABASE_URL:-}${CLOUDFLARE_API_TOKEN:-}"
  node --import tsx --test --test-reporter=tap src/tournament*.test.ts > artifacts/unit.log 2>&1
  if [ "${2:-}" = replay ] || [ "${2:-}" = ffa ]; then
    node -e 'const fs=require("node:fs"),assert=require("node:assert/strict");const text=fs.readFileSync("artifacts/unit.log","utf8"),m=text.match(/# pass ([0-9]+)/);assert.ok(m&&Number(m[1])>=53,"Replay verification requires at least 53 passing tournament tests");'
    node node_modules/typescript/bin/tsc --noEmit > artifacts/tsc.log 2>&1
  fi
  node node_modules/vite/bin/vite.js build --configLoader runner > artifacts/build.log 2>&1
  node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/server.log 2>&1 &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  node -e 'const wait=async()=>{for(let n=0;n<100;n++){try{if((await fetch("http://127.0.0.1:5173")).ok)return;}catch{}await new Promise(r=>setTimeout(r,100));}process.exit(1)};wait()'
  if [ "${2:-}" = quick ]; then CUP_PARITY_ISOLATED=1 node scripts/check-cup-fastforward.mjs; exit 0; fi
  if [ "${2:-}" = replay ]; then CUP_REPLAY_ISOLATED=1 node scripts/check-cup-replay.mjs; exit 0; fi
  if [ "${2:-}" = ffa ]; then node scripts/check-ffa-cup.mjs; exit 0; fi
  node scripts/check-tournament.mjs
  node scripts/check-team-cup.mjs
  exit 0
fi
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mode=${1:-all}
case "$mode" in all|quick|replay|ffa) ;; *) exit 2 ;; esac
r=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
test -x "$r/runtime/bin/node" && test -x "$r/manual-browser/chrome-headless-shell-linux64/chrome-headless-shell" && test -d "$r/project/node_modules/tsx" || { printf '%s
' 'Missing offline isolation runtime' >&2; exit 2; }
w=$(mktemp -d /var/tmp/glorton-cup-XXXXXX)
mkdir -p "$w/scripts" "$w/artifacts"
cp "$source_dir/scripts/run-tournament-isolated.sh" "$source_dir/scripts/check-tournament.mjs" "$source_dir/scripts/check-team-cup.mjs" "$w/scripts/"
cp "$source_dir/scripts/check-cup-fastforward.mjs" "$w/scripts/"
if [ "$mode" = replay ] || [ "$mode" = ffa ]; then cp "$source_dir/scripts/check-cup-replay.mjs" "$source_dir/scripts/measure-landing-evasion.ts" "$w/scripts/"; fi
if [ "$mode" = ffa ]; then cp "$source_dir/scripts/check-ffa-cup.mjs" "$w/scripts/"; fi
cp "$source_dir/index.html" "$source_dir/package.json" "$source_dir/tsconfig.json" "$source_dir/vite.config.ts" "$w/"
set --
if [ "$mode" = replay ] || [ "$mode" = ffa ]; then
  test -d "$source_dir/worker"
  set -- --ro-bind "$source_dir/worker" /work/worker
fi
status=0
bwrap "$@" --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin \
  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$r/fonts" /usr/local/share/fonts \
  --ro-bind "$r/runtime" /runtime --ro-bind "$r/manual-browser" /manual-browser \
  --bind "$w" /work --ro-bind "$source_dir/src" /work/src --ro-bind "$source_dir/public" /work/public --ro-bind "$r/project/node_modules" /work/node_modules \
  --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv HOME /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin \
  --setenv CI 1 --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell \
  --chdir /work /bin/sh scripts/run-tournament-isolated.sh --inside "$mode" > "$w/artifacts/browser.log" 2>&1 || status=$?
out="$source_dir/artifacts/tournament/$(basename "$w")"
mkdir -p "$out"
cp -r "$w/artifacts/." "$out/"
printf 'Evidence: %s
' "$out"
for log in unit tsc build server browser; do [ ! -f "$out/$log.log" ] || tail -n 20 "$out/$log.log"; done
exit "$status"
