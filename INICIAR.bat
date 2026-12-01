@echo off
cd /d "%~dp0"
echo Revisando dependencias...
call npm install --no-audit --no-fund --loglevel=error
start "" http://localhost:3000
node server.js
pause
