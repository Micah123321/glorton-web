#!/bin/sh
set -eu
if [ "${1:-}" = --inside ]; then
  test "$PWD" = /work && test "$HOME" = /tmp/home
  test ! -e /mnt && test ! -e /home && test ! -e /etc/resolv.conf
  test -z "${DATABASE_URL:-}${CLOUDFLARE_API_TOKEN:-}${NODE_OPTIONS:-}"
  node --input-type=module -e '
    import assert from "node:assert/strict";
    import {readlinkSync,writeFileSync,readdirSync,existsSync} from "node:fs";
    import {networkInterfaces} from "node:os";
    import {createConnection} from "node:net";
    const network=networkInterfaces();
    assert.ok(Object.keys(network).every(name=>name==="lo"));
    assert.ok(!readdirSync("/proc/self/fd").some(fd=>{try{return /socket:/.test(readlinkSync("/proc/self/fd/"+fd))}catch{return false}}));
    assert.equal(process.cwd(),"/work");
    assert.ok(!existsSync("/mnt")&&!existsSync("/home")&&!existsSync("/etc/resolv.conf"));
    const socket=createConnection({host:"1.1.1.1",port:443});
    const error=await new Promise((resolve,reject)=>{socket.once("connect",()=>reject(new Error("Unexpected network access")));socket.once("error",e=>resolve(e.code));socket.setTimeout(500,()=>{socket.destroy();reject(new Error("Network check inconclusive"))})});
    assert.ok(["ENETUNREACH","EHOSTUNREACH","EACCES","EPERM"].includes(error));
    writeFileSync("artifacts/isolation.json",JSON.stringify({cwd:process.cwd(),home:process.env.HOME,network,networkProbe:error,namespace:readlinkSync("/proc/self/ns/net"),hostMountsAbsent:true,environmentCleared:true,source:"private temporary copy",dependencies:"read-only offline cache"},null,2));
  '
  node --import tsx scripts/measure-cpu-tempo.ts "${2:?variant}" > artifacts/metrics.json
  exit 0
fi
variant=${1:-}
case "$variant" in baseline|new) ;; *) printf '%s\n' 'Usage: run-cpu-tempo-isolated.sh baseline [original-directory] | new' >&2; exit 2 ;; esac
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
r=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-tactics-env-xdmiXd}
test -x "$r/runtime/bin/node" && test -d "$r/project/node_modules/tsx" || { printf '%s\n' 'Missing offline isolation runtime' >&2; exit 2; }
canonical=/mnt/c/Users/Administrator/AppData/Local/Temp/glorton-cpu-tempo-be67cfc6-c841-4822-a186-e8464c744105
baseline=${2:-$canonical}
if [ "$variant" = baseline ]; then
  for name in engine.ts skill-runtime.ts batch-b-ai.ts; do
    test -r "$canonical/$name" && test -r "$baseline/$name" || { printf 'Baseline unavailable: %s\n' "$baseline/$name" >&2; exit 2; }
    test "$canonical/$name" -ef "$baseline/$name" || { printf 'Unexpected baseline origin: %s\n' "$baseline/$name" >&2; exit 2; }
  done
elif [ "$#" -ne 1 ]; then printf '%s\n' 'new accepts no baseline directory' >&2; exit 2
fi
w=$(mktemp -d /var/tmp/glorton-cpu-tempo-XXXXXX)
mkdir -p "$w/project/scripts" "$w/project/src" "$w/project/artifacts"
# Copy engine inputs only; never mount live source, credentials or persistent state.
cp -R "$source_dir/src/game" "$w/project/src/"
cp "$source_dir/package.json" "$source_dir/tsconfig.json" "$w/project/"
cp "$source_dir/scripts/measure-cpu-tempo.ts" "$source_dir/scripts/run-cpu-tempo-isolated.sh" "$w/project/scripts/"
if [ "$variant" = baseline ]; then
  for name in engine.ts skill-runtime.ts batch-b-ai.ts; do
    cp "$baseline/$name" "$w/project/src/game/$name"
    cmp "$baseline/$name" "$w/project/src/game/$name"
  done
  (cd "$baseline" && sha256sum engine.ts skill-runtime.ts batch-b-ai.ts) > "$w/project/artifacts/baseline-original-sha256.txt"
fi
(cd "$w/project" && sha256sum src/game/*.ts scripts/measure-cpu-tempo.ts scripts/run-cpu-tempo-isolated.sh package.json tsconfig.json) > "$w/project/artifacts/source-sha256.txt"
printf '%s\n' "$variant" > "$w/project/artifacts/variant.txt"
status=0
bwrap --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin \
  --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$r/runtime" /runtime \
  --bind "$w/project" /work --ro-bind "$r/project/node_modules" /work/node_modules \
  --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home \
  --setenv HOME /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin \
  --setenv CI 1 --setenv TSX_DISABLE_CACHE 1 --setenv ARENA_CPU_TEMPO_ISOLATED 1 \
  --chdir /work /bin/sh scripts/run-cpu-tempo-isolated.sh --inside "$variant" > "$w/project/artifacts/runner.log" 2>&1 || status=$?
out="$source_dir/artifacts/cpu-tempo-runs/$(basename "$w")-$variant"
mkdir -p "$out"
cp -R "$w/project/artifacts/." "$out/"
printf 'Evidence: %s\nIsolated copy: %s/project\nExit: %s\n' "$out" "$w" "$status"
if [ "$status" -ne 0 ]; then tail -n 30 "$out/runner.log"; fi
exit "$status"
