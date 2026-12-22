@echo off
setlocal
cd /d "%~dp0"
python run_local.py
if errorlevel 1 pause
