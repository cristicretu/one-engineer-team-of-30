#!/usr/bin/env bash
# Two agents, two folders, two bugs at once.
set -euo pipefail
a=${1:?usage: ./two-agents.sh <bug> <bug>}
b=${2:?usage: ./two-agents.sh <bug> <bug>}
here=$(pwd)
for x in a b; do
  dir="$here/../tram-agent-$x"
  rm -rf "$dir"
  node harness.js fork "$dir" >/dev/null
  cp harness.js AGENTS.md REVIEWER.md "$dir"/ 2>/dev/null || true
  [ -f .env ] && cp .env "$dir"/
done
(cd "$here/../tram-agent-a" && node harness.js fix "$a" > "$here/agent-a.log" 2>&1 &)
(cd "$here/../tram-agent-b" && node harness.js fix "$b" > "$here/agent-b.log" 2>&1 &)
echo "Agent A is fixing bug $a in ../tram-agent-a (log: agent-a.log)"
echo "Agent B is fixing bug $b in ../tram-agent-b (log: agent-b.log)"
echo "Don't watch them. Look back at the slides."
