@echo off
cd /d "%~dp0"
"C:\Python314\python.exe" serve.py > preview-runtime.log 2>&1
