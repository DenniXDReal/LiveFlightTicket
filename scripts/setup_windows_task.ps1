# Registers a daily Windows Scheduled Task to run update_fares.py at 08:00 local time.
param(
    [string]$TaskName = "SIA-Student-Flight-Tracker-Daily",
    [string]$RunTime = "08:00"
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$UpdaterPath = Join-Path $ScriptDir "update_fares.py"
$PythonExe = (Get-Command py -ErrorAction SilentlyContinue).Source
if (-not $PythonExe) {
    $PythonExe = (Get-Command python -ErrorAction SilentlyContinue).Source
}

if (-not $PythonExe) {
    Write-Error "Python was not found on PATH."
    exit 1
}

$Action = New-ScheduledTaskAction `
    -Execute $PythonExe `
    -Argument "`"$UpdaterPath`"" `
    -WorkingDirectory $ProjectDir

$Trigger = New-ScheduledTaskTrigger -Daily -At $RunTime
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Description "Updates Singapore Airlines (SQ) non-stop student fares daily for China, Ho Chi Minh City, and Da Nang." `
    -Force

Write-Host "Registered scheduled task '$TaskName' to run daily at $RunTime."
Write-Host "Test immediately with: Start-ScheduledTask -TaskName '$TaskName'"
