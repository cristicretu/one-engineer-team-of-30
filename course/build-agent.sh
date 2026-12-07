#!/usr/bin/env bash
# Compiles client/harness.js into one self-contained tram-agent binary per platform, in dist/.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$root/dist"
node "$root/course/build-bundle.mjs"
for t in darwin-arm64 darwin-x64 linux-x64 linux-arm64 windows-x64; do
  out="$root/dist/tram-agent-$t"; [ "$t" = windows-x64 ] && out="$out.exe"
  bun build "$root/client/harness.js" --compile --minify --target "bun-$t" --outfile "$out" >/dev/null 2>&1
  # bun leaves an invalid ad-hoc signature on Mac binaries, and macOS kills them on launch
  case "$t" in darwin-*) codesign --force --sign - "$out" 2>/dev/null; codesign -v "$out" ;; esac
  gzip -9kf "$out"
  printf '%-22s %s (%s compressed)\n' "$t" "$(du -h "$out" | cut -f1)" "$(du -h "$out.gz" | cut -f1)"
done
