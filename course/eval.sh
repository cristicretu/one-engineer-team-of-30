#!/usr/bin/env bash
# Measures the model: each bug fixed once in a fresh workspace (AGENTS.md hint included), scored by the hidden tests.
# usage: course/eval.sh [server-url] [bugs...]   env: P=parallelism, TAG=run label
set -euo pipefail
server=${1:-http://localhost:8787}; shift || true
bugs=${*:-$(seq 1 20)}
root=$(cd "$(dirname "$0")/.." && pwd)
out=$(cd "${EVAL_DIR:-/tmp}" && pwd)/${TAG:-tram-eval}
rm -rf "$out" && mkdir -p "$out"
one() {
  n=$1; d="$out/bug$n"; mkdir -p "$d"; cp -R "$root/starter/." "$d/"; cp "$root/client/harness.js" "$d/"
  printf 'WORKSHOP=%s\nWORKSHOP_SERVER=%s\n' "${WORKSHOP_CODE:-change-me}" "$server" > "$d/.env"
  hint=$(grep '^Hint for your AGENTS.md:' "$d/BUGS.md" | sed 's/^Hint for your AGENTS.md:[[:space:]]*//')
  printf '# Rules\n- %s\n' "$hint" > "$d/AGENTS.md"
  [ -n "${AGENTS_EXTRA:-}" ] && cat "$AGENTS_EXTRA" >> "$d/AGENTS.md"
  cd "$d"
  node harness.js join "eval-$n" >/dev/null
  start=$(date +%s)
  node harness.js fix "$n" > fix.log 2>&1 || true
  node harness.js report > report.log 2>&1 || true
  ok=$(grep -q "bug$(printf %02d "$n")" report.log && echo FIXED || echo miss)
  tok=$(grep -oE '[0-9]+k tokens' report.log | head -1)
  echo "bug $n $ok $tok $(( $(date +%s) - start ))s" | tee "$d/result"
}
export -f one; export out root server AGENTS_EXTRA
printf '%s\n' $bugs | xargs -P "${P:-5}" -I{} bash -c 'one {}'
echo; sort -n -k2 "$out"/bug*/result; echo "fixed: $(grep -l FIXED "$out"/bug*/result | wc -l | tr -d ' ') / $(ls "$out"/bug*/result | wc -l | tr -d ' ')"
