@echo off
cd /d "%~dp0"
if not exist node_modules call npm ci
start "" /min cmd /c "ping -n 5 127.0.0.1 >/dev/null & start http://localhost:5188"
node toolsuild.mjs --serve
pause
