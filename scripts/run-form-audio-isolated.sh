#!/bin/sh
set -eu
if [ "${1:-}" = --inside ]; then
  test "$PWD" = /work && test ! -e /mnt/e && test ! -e /home && test ! -e /etc/resolv.conf && test "$HOME" = /tmp/home || exit 2
  test -z "${DATABASE_URL:-}${CLOUDFLARE_API_TOKEN:-}${CLOUDFLARE_ACCOUNT_ID:-}"
  test -z "$(ls -A "$HOME")" && test ! -e .local && test ! -e .wrangler && test ! -e .env || exit 2
  test "$(readlink /proc/self/ns/net)" != "$HOST_NET_NS"
  node -e 'const net=require("node:os").networkInterfaces();const names=Object.keys(net);if(names.length!==1||names[0]!=="lo"||!net.lo.length||net.lo.some(a=>!a.internal))process.exit(2)'
  test "$(findmnt -n -o FSTYPE -T "$HOME")" = tmpfs
  case ,$(findmnt -n -o OPTIONS -T /work/node_modules), in *,ro,*) ;; *) exit 2 ;; esac
  export ARENA_FORM_AUDIO_ISOLATED=1
  exec node scripts/check-form-audio.mjs "$2"
fi
mode=${1:-b}; case "$mode" in b|all) ;; *) exit 2 ;; esac
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
r=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-tactics-env-xdmiXd}
test -x "$r/runtime/bin/node" && test -x "$r/manual-browser/chrome-headless-shell-linux64/chrome-headless-shell" && test -d "$r/project/node_modules/tsx" && test -d "$r/project/node_modules/@playwright/test" || { printf '%s\n' 'Missing offline isolation runtime' >&2; exit 2; }
w=$(mktemp -d /var/tmp/glorton-form-audio-XXXXXX)
mkdir -p "$w/project/artifacts"
# Copy current inputs once; no source mounts, saved state, credentials or live services.
(cd "$source_dir" && tar --exclude='.env*' --exclude='.dev.vars*' --exclude='*.pem' --exclude='*.key' --exclude='node_modules' --exclude='.local' --exclude='.wrangler' -cf "$w/inputs.tar" src public scripts/check-form-audio.mjs scripts/run-form-audio-isolated.sh index.html package.json tsconfig.json)
(cd "$w/project" && tar -xf "$w/inputs.tar")
status=0
bwrap --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin \
  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$r/fonts" /usr/local/share/fonts \
  --ro-bind "$r/runtime" /runtime --ro-bind "$r/manual-browser" /manual-browser \
  --bind "$w/project" /work --ro-bind "$r/project/node_modules" /work/node_modules \
  --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home \
  --setenv HOME /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv CI 1 \
  --setenv HOST_NET_NS "$(readlink /proc/self/ns/net)" \
  --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell \
  --chdir /work /bin/sh scripts/run-form-audio-isolated.sh --inside "$mode" > "$w/project/artifacts/runner.log" 2>&1 || status=$?
out="$source_dir/artifacts/form-audio-runs/$(basename "$w")"
mkdir -p "$out"
cp -R "$w/project/artifacts/." "$out/"
printf 'Evidence: %s\nIsolated copy: %s/project\nExit: %s\n' "$out" "$w" "$status"
tail -n 8 "$out/runner.log"
exit "$status"
