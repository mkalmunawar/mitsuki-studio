#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -d ".venv" ]; then
  echo "[mitsuki-tts] Virtualenv belum ada. Jalankan instalasi terlebih dahulu."
  exit 1
fi

export PATH="$SCRIPT_DIR/.venv/bin:$PATH"
export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-8765}"

exec .venv/bin/python -m uvicorn server:app --host "$HOST" --port "$PORT"
