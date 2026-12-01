#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if command -v xdg-open >/dev/null 2>&1; then
  (sleep 2 && xdg-open "http://localhost:3000") >/dev/null 2>&1 &
elif command -v open >/dev/null 2>&1; then
  (sleep 2 && open "http://localhost:3000") >/dev/null 2>&1 &
fi

if [ -f "server.js" ]; then
  exec npm start
else
  exec npm run dev
fi
