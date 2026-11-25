#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TOOLS=/var/tmp/glorton-verify-98DBBi
DEPS=/var/tmp/glorton-leaderboard-tools-la4L4H/project/node_modules
TASK=$(mktemp -d /var/tmp/glorton-p3-p4-XXXXXX)
OUT="$SOURCE/artifacts/p3-p4/${1:-logic}"
mkdir -p "$TASK/project/node_modules" "$OUT"
(cd "$SOURCE" && tar -cf - src public scripts tests worker migrations package.json package-lock.json tsconfig.json index.html playwright.config.ts vite.config.ts wrangler.jsonc) | (cd "$TASK/project" && tar -xf -)
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ssl/certs /etc/ssl/certs --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$TOOLS/fonts" /usr/local/share/fonts --ro-bind "$TOOLS/runtime" /runtime --ro-bind "$TOOLS/manual-browser" /manual-browser --bind "$TASK/project" /work --ro-bind "$DEPS" /work/node_modules --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv XDG_CONFIG_HOME /tmp/home/.config --setenv WRANGLER_SEND_METRICS false --setenv CI 1 --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --chdir /work /bin/sh scripts/inside-p3-p4-isolation.sh "${1:-logic}" > "$TASK/verification.log" 2>&1
RESULT=$?
set -e
cp "$TASK/verification.log" "$OUT/verification.log"
if [ -d "$TASK/project/artifacts" ]; then cp -r "$TASK/project/artifacts/." "$OUT/"; fi
printf "Isolated snapshot: %s\n" "$TASK"
tail -n 80 "$TASK/verification.log"
exit "$RESULT"
