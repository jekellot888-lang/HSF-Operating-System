@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this again. & pause & exit /b 1)
if not exist node_modules (echo Installing packages, first run only... & call npm install || (pause & exit /b 1))
if not exist .wrangler\state (call npm run db:reset:local || (pause & exit /b 1))
echo.
echo Opening http://localhost:5173  (close this window to stop)
start "" http://localhost:5173
call npm run dev
