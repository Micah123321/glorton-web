#!/bin/sh
set -eu
if [ "${1:-}" = --inside ]; then
  test "$PWD" = /work && test ! -e /mnt/e && test ! -e /home && test ! -e /etc/resolv.conf && test "$HOME" = /tmp/home
  test -z "${DATABASE_URL:-}${CLOUDFLARE_API_TOKEN:-}${CLOUDFLARE_ACCOUNT_ID:-}"
  test "${ARENA_BATCH_B_ISOLATED:-}" = 1
  mkdir -p artifacts/stages
  status=0
  stage() {
    name=$1; shift
    if "$@" > "artifacts/$name.log" 2>&1; then code=0; else code=$?; status=1; fi
    printf '%s\n' "$code" > "artifacts/stages/$name.status"
  }
  stage manifest node scripts/check-batch-b.mjs --manifest
  if [ "${2:-all}" = logic ]; then
    stage logic node scripts/check-batch-b.mjs --logic
    stage typecheck node node_modules/typescript/bin/tsc --noEmit
  elif [ "${2:-all}" = focus ]; then
    stage focus node --import tsx --test src/tournament-battle.test.ts src/tournament-duos-battle.test.ts src/tournament-replay.test.ts src/tournament-stats.test.ts src/game/original-assets.test.ts src/game/original-scenes.test.ts src/game/snapshot.test.ts src/netcode.test.ts
    stage typecheck node node_modules/typescript/bin/tsc --noEmit
  else
    stage logic node scripts/check-batch-b.mjs --logic
    stage typecheck node node_modules/typescript/bin/tsc --noEmit
    stage build node node_modules/vite/bin/vite.js build --configLoader runner
    node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/server.log 2>&1 &
    server=$!
    trap 'kill "$server" 2>/dev/null || true' EXIT HUP INT TERM
    stage readiness node --input-type=module -e 'for(let n=0;n<100;n++){try{if((await fetch("http://127.0.0.1:5173/")).ok)process.exit(0)}catch{}await new Promise(r=>setTimeout(r,100))}process.exit(1)'
    if [ "$(cat artifacts/stages/readiness.status)" = 0 ]; then stage browser node scripts/check-batch-b.mjs; fi
  fi
  ARENA_BATCH_B_MODE="${2:-all}" node scripts/check-batch-b.mjs --receipt
  exit "$status"
fi
mode=${1:-all}
case "$mode" in all|focus|logic) ;; *) printf '%s\n' 'Usage: run-batch-b-isolated.sh [all|focus|logic]' >&2; exit 2 ;; esac
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
r=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-tactics-env-xdmiXd}
test -x "$r/runtime/bin/node" && test -x "$r/manual-browser/chrome-headless-shell-linux64/chrome-headless-shell" && test -d "$r/project/node_modules/tsx" && test -d "$r/project/node_modules/@playwright/test" || { printf '%s\n' 'Missing offline isolation runtime' >&2; exit 2; }
w=$(mktemp -d /var/tmp/glorton-batch-b-XXXXXX)
mkdir -p "$w/project/artifacts"
# Copy current inputs once; no source mounts, saved state, credentials or live services.
(cd "$source_dir" && tar --exclude='.env*' --exclude='.dev.vars*' --exclude='*.pem' --exclude='*.key' --exclude='node_modules' --exclude='.local' --exclude='.wrangler' -cf "$w/inputs.tar" src worker scripts public migrations tests index.html package.json package-lock.json tsconfig.json vite.config.ts wrangler.jsonc)
(cd "$w/project" && tar -xf "$w/inputs.tar")
status=0
bwrap --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin \
  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$r/fonts" /usr/local/share/fonts \
  --ro-bind "$r/runtime" /runtime --ro-bind "$r/manual-browser" /manual-browser \
  --bind "$w/project" /work --ro-bind "$r/project/node_modules" /work/node_modules \
  --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home \
  --setenv HOME /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv CI 1 \
  --setenv WRANGLER_SEND_METRICS false --setenv ARENA_BATCH_B_ISOLATED 1 \
  --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell \
  --chdir /work /bin/sh scripts/run-performance-isolated.sh --inside "$mode" > "$w/project/artifacts/runner.log" 2>&1 || status=$?
out="$source_dir/artifacts/batch-b-runs/$(basename "$w")"
mkdir -p "$out"
cp -R "$w/project/artifacts/." "$out/"
printf 'Evidence: %s\nIsolated copy: %s/project\nExit: %s\n' "$out" "$w" "$status"
for log in focus logic typecheck build browser runner; do [ ! -f "$out/$log.log" ] || tail -n 12 "$out/$log.log"; done
exit "$status"