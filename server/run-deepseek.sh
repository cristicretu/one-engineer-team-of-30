#!/usr/bin/env bash
# Starts the workshop server on DeepSeek via OpenRouter, with the key from the gitignored .secrets.env.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.secrets.env; set +a
export PROVIDER=openai MODEL=${MODEL:-deepseek/deepseek-v4.1-flash}
: "${ADMIN_TOKEN:?set ADMIN_TOKEN in .secrets.env}"
exec node server.js
