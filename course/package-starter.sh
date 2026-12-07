#!/usr/bin/env bash
# Builds the repo students clone: starter app + harness + scripts. Nothing from course/ or server/.
# usage: course/package-starter.sh <out-dir> <server-url>
set -euo pipefail
out=${1:?out dir}; server=${2:?server url}
root=$(cd "$(dirname "$0")/.." && pwd)
rm -rf "$out" && mkdir -p "$out"
cp -R "$root/starter/." "$out/"
cp "$root/client/harness.js" "$root/client/WORKSHOP.md" "$root/client/"*.sh "$root/client/"*.cmd "$out/"
case "$(uname -s)-$(uname -m)" in Darwin-arm64) t=darwin-arm64 ;; Darwin-x86_64) t=darwin-x64 ;; Linux-x86_64) t=linux-x64 ;; *) t=linux-arm64 ;; esac
cp "$root/dist/tram-agent-$t" "$out/tram-agent"
printf 'WORKSHOP_SERVER=%s\n' "$server" > "$out/.env"
printf '.workshop.json\n*.log\n' > "$out/.gitignore"
grep -rqE "hidden|BUGS-ANSWERS" "$out" --include='*.lua' && { echo "leak check failed"; exit 1; }
echo "student repo ready in $out (students put the code from the slide after WORKSHOP=)"
