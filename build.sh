#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if command -v node >/dev/null 2>&1; then
  node "$ROOT_DIR/build.mjs"
  exit 0
fi

echo "Node not found. Install Node.js and run: npm install && npm run build"
exit 1
