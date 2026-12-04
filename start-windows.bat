@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Установи Node.js 18 или новее: https://nodejs.org
  pause
  exit /b 1
)
rem Для доступа с другого ПК раскомментируй две строки и задай свой токен:
rem set HOST=0.0.0.0
rem set ADMIN_TOKEN=придумай-пароль
node server.js
pause
