#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
MODE=${1:-focused}
CONFIG=wrangler.jsonc
if [ "$#" -gt 1 ]; then
 if [ "$#" -ne 3 ] || [ "$2" != --config ]; then printf '%s\n' 'Usage: run-online-isolated.sh [MODE] [--config wrangler.jsonc|wrangler.local.jsonc]' >&2; exit 1; fi
 CONFIG=$3
fi
case "$MODE" in focused|smooth|all|logic|jitter|mobile|remote) ;; *) printf '%s\n' 'Unknown online verification mode' >&2; exit 1 ;; esac
case "$CONFIG" in wrangler.jsonc|wrangler.local.jsonc) ;; *) printf '%s\n' 'Unsupported verification config' >&2; exit 1 ;; esac
TASK_ROOT=$(mktemp -d /var/tmp/glorton-online-XXXXXX)
RUN_ID=$(basename "$TASK_ROOT")
ARTIFACT_DIR="$SOURCE/artifacts/online-verification/$MODE"
RUN_DIR="$ARTIFACT_DIR/runs/$RUN_ID"
mkdir -p "$TASK_ROOT/project/node_modules" "$RUN_DIR"
# Invalidate the previous run before copying or executing anything.
printf '{"schemaVersion":1,"runId":"%s","status":"running","exitCode":null}\n' "$RUN_ID" > "$RUN_DIR/current.json"
exec 9>"$ARTIFACT_DIR/.current.lock"
flock 9
mv "$RUN_DIR/current.json" "$ARTIFACT_DIR/current.json"
flock -u 9
if [ -n "${ARENA_DEPENDENCIES:-}" ]; then
 DEPENDENCIES=$ARENA_DEPENDENCIES
else
 TOOL_ROOT=$(cat "$SOURCE/.verification/leaderboard-tool-root.txt")
 DEPENDENCIES="$TOOL_ROOT/project/node_modules"
fi
test -d "$DEPENDENCIES"
BASE_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
# Snapshot current files, including uncommitted inputs, while excluding local state and secrets.
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude=wrangler.local.json --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=dist --exclude=artifacts --exclude=.verification --exclude=.reference --exclude=test-results --exclude=playwright-report -cf - .) | (cd "$TASK_ROOT/project" && tar -xf -)
# A real local config is copied only when explicitly requested; default runs attest only to the placeholder.
if [ "$CONFIG" = wrangler.local.jsonc ]; then cp "$SOURCE/$CONFIG" "$TASK_ROOT/project/$CONFIG"; fi
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ssl/certs /etc/ssl/certs --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$BASE_ROOT/fonts" /usr/local/share/fonts --ro-bind "$BASE_ROOT/runtime" /runtime --ro-bind "$BASE_ROOT/manual-browser" /manual-browser --bind "$TASK_ROOT/project" /work --ro-bind "$DEPENDENCIES" /work/node_modules --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv XDG_CONFIG_HOME /tmp/home/.config --setenv WRANGLER_SEND_METRICS false --setenv CI 1 --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --chdir /work /bin/sh scripts/inside-online-isolation.sh "$MODE" "$CONFIG" "$RUN_ID" > "$TASK_ROOT/verification.log" 2>&1
RESULT=$?
set -e
cp "$TASK_ROOT/verification.log" "$RUN_DIR/verification.log"
if [ -d "$TASK_ROOT/project/artifacts" ]; then cp -r "$TASK_ROOT/project/artifacts/." "$RUN_DIR/"; fi
if [ -d "$TASK_ROOT/project/test-results" ]; then cp -r "$TASK_ROOT/project/test-results" "$RUN_DIR/"; fi
if [ "$RESULT" -eq 0 ] && [ -f "$RUN_DIR/verification-evidence/receipt.json" ]; then
 RECEIPT_HASH=$(sha256sum "$RUN_DIR/verification-evidence/receipt.json" | cut -d ' ' -f 1)
 LOG_HASH=$(sha256sum "$RUN_DIR/verification.log" | cut -d ' ' -f 1)
 printf '{"schemaVersion":1,"runId":"%s","status":"passed","exitCode":0,"receiptSha256":"%s","logSha256":"%s"}\n' "$RUN_ID" "$RECEIPT_HASH" "$LOG_HASH" > "$RUN_DIR/current.json"
else
 if [ "$RESULT" -eq 0 ]; then RESULT=1; fi
 printf '{"schemaVersion":1,"runId":"%s","status":"failed","exitCode":%s}\n' "$RUN_ID" "$RESULT" > "$RUN_DIR/current.json"
fi
# Concurrent runs cannot replace the pointer belonging to a newer attempt.
flock 9
if grep -Fq '"runId":"'"$RUN_ID"'"' "$ARTIFACT_DIR/current.json"; then mv "$RUN_DIR/current.json" "$ARTIFACT_DIR/current.json"; fi
flock -u 9
printf 'Online snapshot: %s\nEvidence: %s\n' "$TASK_ROOT" "$RUN_DIR"
tail -n 70 "$TASK_ROOT/verification.log"
exit "$RESULT"
