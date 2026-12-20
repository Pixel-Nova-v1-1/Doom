$ErrorActionPreference = "Stop"

Set-Location $PSScriptRoot

Write-Host "Building HAVEN frontend..." -ForegroundColor Cyan
Set-Location frontend
npm run build
Set-Location ..

Write-Host "Starting HAVEN API and frontend on http://127.0.0.1:8000" -ForegroundColor Green
Set-Location backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
