#!/usr/bin/env bash
# No Lua or Node on your machine? This opens a shell with everything installed.
set -euo pipefail
docker build -q -t tram-workshop . >/dev/null
exec docker run --rm -it -v "$(pwd)/..:/workspace" -w "/workspace/$(basename "$(pwd)")" tram-workshop bash
