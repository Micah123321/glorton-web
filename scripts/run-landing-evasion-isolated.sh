#!/bin/sh
set -eu
captured_engine=/mnt/c/Users/Administrator/AppData/Local/Temp/glorton-landing-evasion-captured-d8a000b61fdc49abb8cee69a97d2aa99/engine.captured-before-test-work.ts
captured_sha=2aaaf9a3fa42acac454115296d55fc9fb228309846a427765ab020a4fd75f585

if [ "${1:-}" = --inside ]; then
  test "$PWD" = /work && test "$HOME" = /tmp/home
  variant=${2:?variant}
  case "$variant" in baseline|new) ;; *) exit 2 ;; esac
  test ! -e /mnt && test ! -e /home && test ! -e /etc/resolv.conf
  test ! -e /work/.env && test ! -e /work/.local && test ! -e /work/.wrangler
  test -z "${DATABASE_URL:-}${CLOUDFLARE_API_TOKEN:-}${NODE_OPTIONS:-}"
  node --input-type=module -e '
    import assert from "node:assert/strict";
    import {readlinkSync,writeFileSync,readdirSync,existsSync,readFileSync} from "node:fs";
    import {networkInterfaces} from "node:os";
    import {createConnection} from "node:net";
    const network=networkInterfaces();
    assert.ok(Object.keys(network).every(name=>name==="lo"));
    assert.ok(!readdirSync("/proc/self/fd").some(fd=>{try{return /socket:/.test(readlinkSync("/proc/self/fd/"+fd))}catch{return false}}));
    assert.equal(process.cwd(),"/work");
    for(const path of ["/mnt","/home","/etc/resolv.conf","/work/.env","/work/.local","/work/.wrangler"])
      assert.ok(!existsSync(path),"Unexpected host/state mount: "+path);
    assert.ok(!Object.keys(process.env).some(name=>/(TOKEN|PASSWORD|SECRET|DATABASE|CREDENTIAL|API_KEY|PROXY)/i.test(name)));
    const socket=createConnection({host:"1.1.1.1",port:443});
    const error=await new Promise((resolve,reject)=>{socket.once("connect",()=>reject(new Error("Unexpected network access")));socket.once("error",e=>resolve(e.code));socket.setTimeout(500,()=>{socket.destroy();reject(new Error("Network check inconclusive"))})});
    assert.ok(["ENETUNREACH","EHOSTUNREACH","EACCES","EPERM"].includes(error));
    const files=readdirSync("src/game");
    assert.ok(files.every(name=>!/^(\.env|\.local|\.wrangler|.*\.(db|sqlite|pem|key))$/i.test(name)));
    writeFileSync("artifacts/isolation.json",JSON.stringify({cwd:process.cwd(),home:process.env.HOME,network,
      networkProbe:error,namespace:readlinkSync("/proc/self/ns/net"),hostMountsAbsent:true,environmentCleared:true,
      source:"private temporary engine-only copy",dependencies:"read-only offline cache",
      provenance:JSON.parse(readFileSync("artifacts/provenance.json","utf8"))},null,2));
  '
  # Always retain measurements, even when the regression assertions expose a failure.
  measure_status=0
  node --import tsx scripts/measure-landing-evasion.ts "$variant" > artifacts/metrics.json || measure_status=$?
  test_status=0
  node --import tsx --test src/game/ai-landing-evasion.test.ts > artifacts/tests.tap 2>&1 || test_status=$?
  printf '{"measurementExit":%s,"testExit":%s}\n' "$measure_status" "$test_status" > artifacts/status.json
  test "$measure_status" -eq 0 && test "$test_status" -eq 0
  exit $?
fi

mode=${1:-compare}
case "$mode" in compare|baseline|new) ;; *) printf '%s\n' 'Usage: sh scripts/run-landing-evasion-isolated.sh [compare|baseline|new]' >&2; exit 2 ;; esac
test "$#" -le 1 || exit 2
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
r=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-tactics-env-xdmiXd}
test -x "$r/runtime/bin/node" && test -d "$r/project/node_modules/tsx" || { printf '%s\n' 'Missing offline isolation runtime' >&2; exit 2; }
command -v bwrap >/dev/null || { printf '%s\n' 'bubblewrap is required' >&2; exit 2; }
test -r "$captured_engine" || { printf 'Captured historical engine missing: %s\n' "$captured_engine" >&2; exit 2; }
printf '%s  %s\n' "$captured_sha" "$captured_engine" | sha256sum -c - >/dev/null
if grep -q 'cpuLandingEvasion' "$captured_engine"; then
  printf '%s\n' 'Captured engine already contains cpuLandingEvasion; it is not a pre-feature baseline' >&2; exit 2
fi
w=$(mktemp -d /var/tmp/glorton-landing-evasion-XXXXXX)
mkdir -p "$w/captured/src/game" "$w/captured/scripts"
# Explicit allowlist: no server entrypoints, credentials, databases or persistent state.
for file in "$source_dir"/src/game/*.ts "$source_dir"/src/game/*.json; do
  test -f "$file" && cp "$file" "$w/captured/src/game/"
done
cp "$source_dir/package.json" "$w/captured/"
cp "$source_dir/scripts/measure-landing-evasion.ts" "$source_dir/scripts/run-landing-evasion-isolated.sh" "$w/captured/scripts/"
# Capture once so both variants use identical dependencies, tests and measurement code.
cp "$captured_engine" "$w/engine.historical.ts"
printf '%s  %s\n' "$captured_sha" "$w/engine.historical.ts" | sha256sum -c - >/dev/null
cp -R "$w/captured" "$w/baseline"
cp -R "$w/captured" "$w/new"
cp "$w/engine.historical.ts" "$w/baseline/src/game/engine.ts"
for variant in baseline new; do
  mkdir -p "$w/$variant/artifacts"
  engine_sha=$(sha256sum "$w/$variant/src/game/engine.ts" | cut -d ' ' -f 1)
  printf '{"variant":"%s","capturedBaselineSha256":"%s","engineSha256":"%s","baselineContainsCpuLandingEvasion":false,"comparison":"historical engine plus identical current direct dependencies"}\n' "$variant" "$captured_sha" "$engine_sha" > "$w/$variant/artifacts/provenance.json"
  (cd "$w/$variant" && sha256sum src/game/*.ts src/game/*.json scripts/*.ts scripts/*.sh package.json) > "$w/$variant/artifacts/source-sha256.txt"
done
if [ "$mode" = compare ]; then variants='baseline new'; else variants=$mode; fi
status=0
for variant in $variants; do
  variant_status=0
  bwrap --unshare-all --die-with-parent --new-session --clearenv \
    --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin \
    --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$r/runtime" /runtime \
    --bind "$w/$variant" /work --ro-bind "$r/project/node_modules" /work/node_modules \
    --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home \
    --setenv HOME /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin \
    --setenv CI 1 --setenv TSX_DISABLE_CACHE 1 --setenv ARENA_LANDING_EVASION_ISOLATED 1 \
    --setenv ARENA_LANDING_EVASION_VARIANT "$variant" \
    --chdir /work /bin/sh scripts/run-landing-evasion-isolated.sh --inside "$variant" > "$w/$variant/artifacts/runner.log" 2>&1 || variant_status=$?
  printf '%s\n' "$variant_status" > "$w/$variant/artifacts/runner-exit.txt"
  if [ "$variant_status" -ne 0 ]; then status=1; fi
  out="$source_dir/artifacts/landing-evasion-runs/$(basename "$w")/$variant"
  mkdir -p "$out"
  cp -R "$w/$variant/artifacts/." "$out/"
  printf 'Variant: %s\nEvidence: %s\nIsolated copy: %s\nExit: %s\n' "$variant" "$out" "$w/$variant" "$variant_status"
  if [ "$variant_status" -ne 0 ]; then tail -n 20 "$out/runner.log"; test ! -e "$out/tests.tap" || tail -n 25 "$out/tests.tap"; fi
done
exit "$status"
