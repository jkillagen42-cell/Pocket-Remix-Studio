#!/usr/bin/env bash
# One-time Linux setup for Pocket Remix Studio's optional local Demucs server.
# Requires Python 3.10–3.12 (python3-venv) and an NVIDIA driver/current CUDA runtime.
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 not found. Install Python 3.10–3.12 and python3-venv." >&2
  exit 1
fi

if [ ! -x ".venv/bin/python" ]; then
  echo "Creating virtual environment..."
  python3 -m venv .venv
fi

.venv/bin/python -m pip install --upgrade pip

# RTX 3060 Ti and RTX 2070 are supported by the CUDA 12.1 wheels.
# Change cu121 to cu124/cu126 if your region's PyTorch index differs.
echo "Installing PyTorch with CUDA 12.1..."
if ! .venv/bin/python -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu121; then
  echo "CUDA index failed; trying default PyPI wheels..."
  .venv/bin/python -m pip install torch torchaudio
fi

echo "Installing Demucs + FastAPI..."
.venv/bin/python -m pip install -r requirements.txt

echo
echo "Done. Next:"
echo "  sudo apt install ffmpeg   # recommended (Debian/Ubuntu)"
echo "  export PRS_MUSIC_DIR=\$HOME/Music"
echo "  ./run_linux.sh"
