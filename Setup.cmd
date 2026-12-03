@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>nul
if errorlevel 1 (
    echo Install Node.js LTS first: https://nodejs.org/
    pause
    exit /b 1
)
if not exist ".env.local" (
    copy ".env.example" ".env.local" >nul
    echo Fill in the spreadsheet IDs, save the file, and run Setup.cmd again.
    start "" notepad.exe ".env.local"
    pause
    exit /b 1
)
set NEXT_TELEMETRY_DISABLED=1
call npm.cmd ci
if errorlevel 1 goto failed
call npm.cmd run build -- --webpack
if errorlevel 1 goto failed
start "" "%~dp0GradesApp.exe"
exit /b 0

:failed
echo Setup failed. See the error above.
pause
exit /b 1
