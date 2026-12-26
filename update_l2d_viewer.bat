@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Azur Lane Live 2D Viewer - Updater

echo ========================================================
echo   Azur Lane Live 2D Viewer - Engine ^& Skin Updater
echo ========================================================
echo.

py get_all_skins.py %*

echo.
echo ========================================================
echo   Update abgeschlossen.
echo ========================================================
pause