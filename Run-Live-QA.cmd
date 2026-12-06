@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Run-Local.ps1" -LiveSandbox
if errorlevel 1 pause
