@echo off
setlocal
cd /d "%~dp0"
echo ========================================================
echo   Azur Lane All-in-One Viewer - Code Updater
echo   (Your downloaded skins in assets\ will NOT be touched)
echo ========================================================
echo.

if exist ".git" (
    where git >nul 2>nul
    if %errorlevel%==0 (
        echo [Git] Pulling latest updates from GitHub...
        git pull
        echo.
        echo Done! Restart or reload the wallpaper in Wallpaper Engine.
        pause
        exit /b 0
    )
)

echo [ZIP] Downloading latest viewer files from GitHub...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $zip=Join-Path $env:TEMP 'azl_viewer_update.zip'; $tmp=Join-Path $env:TEMP 'azl_viewer_update_dir'; if(Test-Path $tmp){Remove-Item $tmp -Recurse -Force}; Invoke-WebRequest 'https://https://github.comMurselovic/Azur-Lane-L2D-Viewer-for-Wallpaper-engine/archive/refs/heads/main.zip' -OutFile $zip; Expand-Archive -Path $zip -DestinationPath $tmp -Force; $src=(Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName; Get-ChildItem $src -Force | Where-Object { $_.Name -ne 'assets' -and $_.Name -ne '.git' } | Copy-Item -Destination '.' -Recurse -Force; Remove-Item $zip -Force -ErrorAction SilentlyContinue; Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue;"

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Update failed. Please check your internet connection.
    pause
    exit /b 1
)

echo.
echo [OK] Viewer updated successfully!
echo Next step: Run update.bat (or py get_all_skins.py) if you want to download new skins,
echo and reload the wallpaper in Wallpaper Engine.
pause