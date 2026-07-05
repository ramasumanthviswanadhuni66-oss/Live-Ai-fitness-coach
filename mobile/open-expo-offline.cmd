@echo off
cd /d "%~dp0"
set "EXPO_OFFLINE=1"
"C:\Program Files\nodejs\node.exe" ".\node_modules\expo\bin\cli" start --lan --clear
pause
