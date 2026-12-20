# One-time setup on Windows: saves keys (encrypted for this Windows user),
# downloads the updater and registers a daily task in Task Scheduler.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Repo = 'readmalone/exam-schedule'
$Dir  = Join-Path $env:LOCALAPPDATA 'exam-schedule'
New-Item -ItemType Directory -Force -Path $Dir | Out-Null

Write-Host ''
Write-Host '== Exam schedule updater setup ==' -ForegroundColor Cyan
$k = Read-Host 'Paste data.go.kr service key (Decoding key)' -AsSecureString
$t = Read-Host 'Paste GitHub token (github_pat_...)' -AsSecureString
@{ serviceKey = ($k | ConvertFrom-SecureString); githubToken = ($t | ConvertFrom-SecureString) } |
  ConvertTo-Json | Set-Content -Path (Join-Path $Dir 'config.json') -Encoding UTF8

$script = Join-Path $Dir 'fetch-upload.ps1'
Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/$Repo/main/scripts/pc/fetch-upload.ps1" -OutFile $script

$action   = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$trigger  = New-ScheduledTaskTrigger -Daily -At 9am
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName 'ExamScheduleUpdater' -Action $action -Trigger $trigger -Settings $settings -Description 'Daily exam schedule update for readmalone/exam-schedule' -Force | Out-Null
Write-Host 'Task "ExamScheduleUpdater" registered (daily 9:00, runs later if the PC was off).' -ForegroundColor Green

Write-Host 'Running once now...' -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script
Write-Host ''
Write-Host "Log file: $(Join-Path $Dir 'update.log')"
Write-Host 'Done. You can close this window.' -ForegroundColor Green
