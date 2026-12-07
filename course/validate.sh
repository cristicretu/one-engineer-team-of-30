#!/usr/bin/env bash
# Proves starter/, fixed/, fixes/ and hidden/ are consistent:
#   - core passes on starter and on fixed
#   - every bugNN fails on starter and passes on fixed
#   - for each N, starter + only bugNN.patch: bugNN passes, core passes, all other bugs still fail
#   - all 20 patches applied together reproduce fixed/ exactly
# Every test run is repeated REPEAT times (default 3) and must give the same result.
# App copies are made read-only, and tests run with cwd = hidden/, like in the workshop.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LUA="${LUA:-/opt/homebrew/opt/lua@5.4/bin/lua5.4}"
STARTER="${STARTER:-$HERE/../starter}"
FIXED="$HERE/fixed"
HIDDEN="$HERE/hidden"
FIXES="$HERE/fixes"
REPEAT="${REPEAT:-3}"
JOBS="${JOBS:-4}"

command -v "$LUA" >/dev/null 2>&1 || { echo "validate: Lua not found at $LUA (set LUA=...)" >&2; exit 2; }
"$LUA" -v 2>&1 | grep -q "Lua 5\.4" || { echo "validate: $LUA is not Lua 5.4" >&2; exit 2; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/tram-validate.XXXXXX")"
cleanup() { chmod -R u+w "$WORK" 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT

PROBLEMS="$WORK/problems"
: > "$PROBLEMS"
problem() { echo "$*" >> "$PROBLEMS"; }

BUGS=""
for n in $(seq 1 20); do BUGS="$BUGS $(printf 'bug%02d' "$n")"; done

# result <appdir> <test>: prints PASS, FAIL or FLAKY(...)
result() {
  local dir="$1" name="$2" seen="" r line i out
  for i in $(seq 1 "$REPEAT"); do
    if out="$(cd "$HIDDEN" && "$LUA" run.lua "$dir" "$name" 2>/dev/null)"; then r=PASS; else r=FAIL; fi
    line="$(printf '%s\n' "$out" | tail -n 1)"
    case "$r:$line" in
      "PASS:PASS $name") ;;
      "FAIL:FAIL $name: "*) ;;
      *) r="BADOUTPUT" ;;
    esac
    if [ -z "$seen" ]; then seen="$r"; elif [ "$seen" != "$r" ]; then seen="FLAKY"; fi
  done
  echo "$seen"
}

readonly_copy() { cp -R "$1" "$2" && chmod -R a-w "$2"; }

echo "validate: lua=$LUA repeat=$REPEAT"

# --- static checks on the starter -----------------------------------------
if grep -rnE "BUG|FIXME|TODO|XXX" "$STARTER/src" >/dev/null; then problem "starter/src contains BUG/FIXME/TODO/XXX markers"; fi
for n in $(seq 1 20); do
  grep -q "^## Bug $n: " "$STARTER/BUGS.md" || problem "BUGS.md has no heading '## Bug $n: '"
done
grep -q "^Hint for your AGENTS.md:" "$STARTER/BUGS.md" || problem "BUGS.md has no 'Hint for your AGENTS.md:' line"
[ -e "$STARTER/hidden" ] && problem "starter contains hidden tests"

# --- build the copies -------------------------------------------------------
readonly_copy "$STARTER" "$WORK/starter"
readonly_copy "$FIXED" "$WORK/fixed"
for n in $(seq 1 20); do
  b=$(printf 'bug%02d' "$n")
  cp -R "$STARTER" "$WORK/$b"
  if ! (cd "$WORK/$b" && patch -s -p1 --dry-run < "$FIXES/$b.patch" >/dev/null && patch -s -p1 < "$FIXES/$b.patch" >/dev/null); then
    problem "$b.patch does not apply cleanly to starter"
  fi
  find "$WORK/$b" \( -name '*.orig' -o -name '*.rej' \) -delete
  chmod -R a-w "$WORK/$b"
done
cp -R "$STARTER" "$WORK/all"
for n in $(seq 1 20); do
  (cd "$WORK/all" && patch -s -p1 < "$FIXES/$(printf 'bug%02d' "$n").patch" >/dev/null) || problem "patches do not stack (bug $n)"
done
find "$WORK/all" \( -name '*.orig' -o -name '*.rej' \) -delete
diff -r "$WORK/all" "$FIXED" >/dev/null || problem "starter + all patches != fixed/"

# --- run every check (in parallel, JOBS at a time) --------------------------
mkdir -p "$WORK/res"
jobs_file="$WORK/jobs"
: > "$jobs_file"
for t in core $BUGS; do
  echo "starter $t" >> "$jobs_file"
  echo "fixed $t" >> "$jobs_file"
done
for b in $BUGS; do
  for t in core $BUGS; do echo "$b $t" >> "$jobs_file"; done
done

export -f result
export HIDDEN LUA REPEAT
total=$(wc -l < "$jobs_file" | tr -d ' ')
echo "validate: $total checks x $REPEAT runs ..."
xargs -P "$JOBS" -L 1 bash -c 'result "'"$WORK"'/$0" "$1" > "'"$WORK"'/res/$0.$1"' < "$jobs_file"

get() { cat "$WORK/res/$1.$2" 2>/dev/null || echo MISSING; }

# --- report -----------------------------------------------------------------
c_s=$(get starter core); c_f=$(get fixed core)
[ "$c_s" = PASS ] || problem "core on starter: $c_s"
[ "$c_f" = PASS ] || problem "core on fixed: $c_f"

echo
printf '%-6s %-9s %-9s %-11s %-11s %s\n' "bug" "starter" "fixed" "own patch" "core" "other bugs still failing"
printf '%-6s %-9s %-9s %-11s %-11s %s\n' "------" "-------" "-----" "---------" "----" "------------------------"
for b in $BUGS; do
  s=$(get starter "$b"); f=$(get fixed "$b"); own=$(get "$b" "$b"); core=$(get "$b" core)
  [ "$s" = FAIL ] || problem "$b on starter: expected FAIL, got $s"
  [ "$f" = PASS ] || problem "$b on fixed: expected PASS, got $f"
  [ "$own" = PASS ] || problem "$b with only its patch: expected PASS, got $own"
  [ "$core" = PASS ] || problem "core with only $b.patch: expected PASS, got $core"
  still=0; bad=""
  for o in $BUGS; do
    [ "$o" = "$b" ] && continue
    r=$(get "$b" "$o")
    if [ "$r" = FAIL ]; then still=$((still + 1)); else bad="$bad $o=$r"; problem "$o with only $b.patch: expected FAIL, got $r"; fi
  done
  printf '%-6s %-9s %-9s %-11s %-11s %s\n' "$b" "$s" "$f" "$own" "$core" "$still/19$bad"
done
echo
printf 'core: starter %s, fixed %s\n' "$c_s" "$c_f"

if [ -s "$PROBLEMS" ]; then
  echo
  echo "PROBLEMS ($(wc -l < "$PROBLEMS" | tr -d ' ')):"
  sed 's/^/  - /' "$PROBLEMS"
  exit 1
fi
echo "ALL GREEN: $total checks x $REPEAT runs, all consistent."
