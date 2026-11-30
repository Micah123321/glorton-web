#!/bin/sh
set -eu
mode=${1:-compare}
case "$mode" in compare) variants='baseline new';; baseline|new) variants="$mode";; *) exit 2;; esac
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
r=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-tactics-env-xdmiXd}
test -x "$r/runtime/bin/node" && test -d "$r/project/node_modules/tsx"
for variant in $variants; do
  w=$(mktemp -d /var/tmp/glorton-thunder-dash-XXXXXX)
  mkdir -p "$w/project/scripts" "$w/project/artifacts" "$w/project/node_modules"
  cp -R "$source_dir/src" "$w/project/src"
  cp "$source_dir/package.json" "$source_dir/tsconfig.json" "$w/project/"
  cp "$source_dir/scripts/measure-thunder-dash.ts" "$w/project/scripts/"
  if [ "$variant" = baseline ]; then cp "$source_dir/artifacts/thunder-dash-baseline/engine.ts" "$w/project/src/game/engine.ts"; fi
  sha256sum "$w/project/src/game/engine.ts" > "$w/project/artifacts/engine-sha256.txt"
  status=0
  bwrap --unshare-all --die-with-parent --new-session --clearenv \
    --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin \
    --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$r/runtime" /runtime \
    --ro-bind "$w/project" /work --ro-bind "$r/project/node_modules" /work/node_modules \
    --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home \
    --setenv HOME /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin \
    --setenv CI 1 --setenv TSX_DISABLE_CACHE 1 --setenv ARENA_THUNDER_DASH_ISOLATED 1 \
    --chdir /work node --import tsx scripts/measure-thunder-dash.ts "$variant" \
    > "$w/project/artifacts/report.json" 2> "$w/project/artifacts/runner.log" || status=$?
  out="$source_dir/artifacts/thunder-dash-runs/$(basename "$w")-$variant"
  mkdir -p "$out"
  cp "$w/project/artifacts/"* "$out/"
  printf 'Evidence: %s\nExit: %s\n' "$out" "$status"
  if [ "$status" -ne 0 ]; then cat "$out/runner.log"; exit "$status"; fi
done
