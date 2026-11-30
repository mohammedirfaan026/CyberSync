# Launch PharmaLead API (port 8000) and Next.js Web Prototype (port 3000)
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

$pythonExe = if (Test-Path "$RepoRoot\.venv\Scripts\python.exe") {
    "$RepoRoot\.venv\Scripts\python.exe"
} else {
    "python"
}

Write-Host "Starting PharmaLead AI API on http://localhost:8000 using $pythonExe ..."
$apiProc = Start-Process -FilePath $pythonExe -ArgumentList "-m", "uvicorn", "apps.api.main:app", "--port", "8000" -WorkingDirectory $RepoRoot -PassThru

Write-Host "Starting PharmaLead Web Prototype on http://localhost:3000 ..."
$webDir = Join-Path $RepoRoot "apps\web"
$npmCmd = if (Get-Command "npm.cmd" -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }
$webProc = Start-Process -FilePath $npmCmd -ArgumentList "run", "dev" -WorkingDirectory $webDir -PassThru

Write-Host "Running! Press Ctrl+C or close this window to stop both servers."
Write-Host "API PID: $($apiProc.Id) | Web PID: $($webProc.Id)"
try {
    Wait-Process -Id $apiProc.Id, $webProc.Id
} finally {
    if (!$apiProc.HasExited) { Stop-Process -Id $apiProc.Id -Force }
    if (!$webProc.HasExited) { Stop-Process -Id $webProc.Id -Force }
}
