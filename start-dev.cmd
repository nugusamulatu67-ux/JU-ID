@echo off
REM JU-SmartID dev server launcher (Windows). Double-click to start.
REM Always runs from this project's own folder, wherever it was launched from.
cd /d "%~dp0"
title JU-SmartID dev server - keep this window open

where node >nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js was not found on PATH. Install Node.js 20+ from https://nodejs.org then run this again.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo First run: installing dependencies ...
  call npm install
  if errorlevel 1 (
    echo ERROR: npm install failed. See the message above.
    pause
    exit /b 1
  )
)

echo Starting JU-SmartID at http://localhost:3000  (fallback: http://127.0.0.1:3000)
echo Keep this window open. Press Ctrl+C to stop.
call npm run dev
echo.
echo Dev server stopped. If it failed to start, read the error above.
echo Common fix: another server may already use port 3000 - open http://localhost:3000 first.
pause
