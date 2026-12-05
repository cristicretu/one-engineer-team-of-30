#!/usr/bin/env bash
# Scores every workspace you used with the hidden tests on the server.
set -euo pipefail
node harness.js report
