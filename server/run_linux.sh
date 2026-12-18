#!/usr/bin/env bash
# Start the local Demucs server on Linux.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x ".venv/bin/python" ]; then
  echo "No virtual environment found. Run ./install_linux.sh first." >&2
  exit 1
fi

export PRS_MUSIC_DIR="${PRS_MUSIC_DIR:-$PWD/Music}"
mkdir -p "$PRS_MUSIC_DIR"

echo "Starting Pocket Remix Studio server..."
echo "Music folder: $PRS_MUSIC_DIR"
exec .venv/bin/python main.py
