@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>&1
if %errorlevel%==0 (
    set "PY=py"
    goto :run
)

where python >nul 2>&1
if %errorlevel%==0 (
    set "PY=python"
    goto :run
)

echo [Fehler] Python 3 wurde nicht gefunden.
echo Bitte installiere Python 3 von python.org und aktiviere "Add python.exe to PATH".
pause
exit /b 1

:run
echo Starte JP-only Sync mit %PY% ...
%PY% "get_all_skins.py" --all --jp
echo.
pause
