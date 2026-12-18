# Start the local Demucs server on Windows.
# Run from PowerShell in this folder:
#   powershell -ExecutionPolicy Bypass -File .\run_windows.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) {
  Write-Host 'No virtual environment found. Run install_windows.ps1 first.' -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}

if (-not $env:PRS_MUSIC_DIR) { $env:PRS_MUSIC_DIR = Join-Path $PSScriptRoot 'Music' }
New-Item -ItemType Directory -Force -Path $env:PRS_MUSIC_DIR | Out-Null

Write-Host 'Starting Pocket Remix Studio server...'
Write-Host "Music folder: $env:PRS_MUSIC_DIR"
Write-Host 'Press Ctrl+C to stop.'
& $python main.py
Read-Host 'Server stopped. Press Enter to close'
