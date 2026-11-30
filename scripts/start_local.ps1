# Launch PharmaLead API (port 8000) and Next.js Web Prototype (port 3000)
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

Write-Host "Starting PharmaLead AI API on http://localhost:8000 ..."
$apiProc = Start-Process -FilePath "python" -ArgumentList "-m", "uvicorn", "apps.api.main:app", "--port", "8000" -WorkingDirectory $RepoRoot -PassThru

Write-Host "Starting PharmaLead Web Prototype on http://localhost:3000 ..."
$webDir = Join-Path $RepoRoot "apps\web"
$webProc = Start-Process -FilePath "npm" -ArgumentList "run", "dev" -WorkingDirectory $webDir -PassThru

Write-Host "Running! Press Ctrl+C or close this window to stop both servers."
Write-Host "API PID: $($apiProc.Id) | Web PID: $($webProc.Id)"
try {
    Wait-Process -Id $apiProc.Id, $webProc.Id
} finally {
    if (!$apiProc.HasExited) { Stop-Process -Id $apiProc.Id -Force }
    if (!$webProc.HasExited) { Stop-Process -Id $webProc.Id -Force }
}
