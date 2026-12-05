#!/usr/bin/env bash
# Admin for the workshop Worker: students | level N | reset | verify. Reads the admin token from worker/.admin-token.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
url=${WORKSHOP_URL:-https://tram.cretu.dev}
tok=$(tr -d '\n' < "$root/worker/.admin-token")
call() { curl -fsS "$url/api/admin" -H content-type:application/json -d "{\"admin\":\"$tok\",\"action\":\"$1\"}"; }
case "${1:-students}" in
  students) call students | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const x of JSON.parse(s))console.log(x.name.padEnd(20),String(Math.round(x.tokens/1000)+"k").padStart(6),("$"+x.cost.toFixed(3)).padStart(8)," ",x.bugs.map(b=>+b.slice(3)).join(","))})' ;;
  reset) read -r -p "Wipe every student and the board? [y/N] " a; [ "$a" = y ] && call reset && echo ;;
  level) curl -fsS "$url/api/admin" -H content-type:application/json -d "{\"admin\":\"$tok\",\"action\":\"level\",\"level\":${2:?level 0-4}}"; echo ;;
  verify) call export > /tmp/tram-export.json && node "$root/course/verify-board.mjs" /tmp/tram-export.json ;;
  *) echo "usage: $0 students|level N|reset|verify" ;;
esac
