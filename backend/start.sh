#!/usr/bin/env bash
# Start the StonkBot local backend.
# Uses the existing venv (no extra packages to install).
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="${KUMO_PYTHON:-$HOME/kumo-env/bin/python}"
PORT="${1:-8000}"

if [ ! -x "$PY" ]; then
  echo "venv python not found at $PY - set KUMO_PYTHON=/path/to/python"
  exit 1
fi

echo "StonkBot backend: http://127.0.0.1:$PORT  (storage: ~/TradingData, models: ~/TradingData/models)"
exec "$PY" "$DIR/backend/server.py" --port "$PORT"