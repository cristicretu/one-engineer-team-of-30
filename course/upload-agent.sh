#!/usr/bin/env bash
# Uploads the built binaries in dist/ to the Worker's R2 bucket.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root/worker"
for f in "$root"/dist/*.gz; do wrangler r2 object put "tram-workshop-dl/$(basename "$f")" --file "$f" --content-type application/gzip --remote | tail -1; done
