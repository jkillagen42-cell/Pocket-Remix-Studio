# One-time Windows setup for Pocket Remix Studio's optional local Demucs server.
# Run from PowerShell in this folder:
#   powershell -ExecutionPolicy Bypass -File .\install_windows.ps1
# The desktop app runs this script with -NoPause so no terminal input is needed.
# Requires Python 3.10–3.12 (64-bit) and a current NVIDIA driver.
param([switch]$NoPause)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Pause-IfNeeded {
  if (-not $NoPause) { Read-Host 'Press Enter to close' }
}

$launcher = Get-Command py -ErrorAction SilentlyContinue
if (-not $launcher) {
  Write-Host 'The Python launcher "py" was not found. Install Python 3.11 64-bit from python.org and enable "Add python.exe to PATH".' -ForegroundColor Red
  Pause-IfNeeded
  exit 1
}

if (-not (Test-Path '.venv\Scripts\python.exe')) {
  Write-Host 'Creating virtual environment...'
  & py -3.11 -m venv .venv
  if ($LASTEXITCODE -ne 0) { & py -3 -m venv .venv }
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Could not create the virtual environment. Install Python 3.10, 3.11 or 3.12.' -ForegroundColor Red
    Pause-IfNeeded
    exit 1
  }
}

$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'

Write-Host 'Upgrading pip...'
& $python -m pip install --upgrade pip

# RTX 3060 Ti and RTX 2070 are supported by the CUDA 12.1 wheels.
# Change cu121 to cu124/cu126 if this index is unavailable in your region.
Write-Host 'Installing PyTorch with CUDA 12.1...'
& $python -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu121
if ($LASTEXITCODE -ne 0) {
  Write-Host 'CUDA wheel install failed. Trying the default PyPI wheels...' -ForegroundColor Yellow
  & $python -m pip install torch torchaudio
}

Write-Host 'Installing Demucs + FastAPI...'
& $python -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Dependency installation failed. Check the messages above.' -ForegroundColor Red
  Pause-IfNeeded
  exit 1
}

Write-Host ''
Write-Host 'Done. Next:' -ForegroundColor Green
Write-Host '  1. Install FFmpeg (recommended): winget install Gyan.FFmpeg'
Write-Host '  2. Run: powershell -ExecutionPolicy Bypass -File .\run_windows.ps1'
Pause-IfNeeded
