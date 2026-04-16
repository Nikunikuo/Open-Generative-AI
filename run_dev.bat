@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo [Open Generative AI] npm run dev  (^/studio は http://localhost:3000/studio^)
echo.
call npm run dev
if errorlevel 1 pause
