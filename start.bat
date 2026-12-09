@echo off
rem Serpentine — launch the dev server and open the game in the default browser.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required but was not found on PATH.
  pause
  exit /b 1
)
start "" http://localhost:8080/
node tools/serve.js