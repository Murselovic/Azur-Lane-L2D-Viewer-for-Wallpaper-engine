@echo off
setlocal
set "DEFAULT_ASSETS=%~dp0..\AzurLaneResearch\extracted\nabulesi_3"
set "DEFAULT_VOICES=%~dp0..\AzurLaneLocalData\JP\Napoli\cue_extracted"
set /p "LOCAL_ASSETS=Path to ALR extracted\nabulesi_3 [%DEFAULT_ASSETS%]: "
if "%LOCAL_ASSETS%"=="" set "LOCAL_ASSETS=%DEFAULT_ASSETS%"
set /p "VOICE_ROOT=Path to local JP Napoli cue_extracted [%DEFAULT_VOICES%]: "
if "%VOICE_ROOT%"=="" set "VOICE_ROOT=%DEFAULT_VOICES%"
python setup_napoli.py --local-assets "%LOCAL_ASSETS%" --voice-root "%VOICE_ROOT%"
if errorlevel 1 (
  echo Setup failed. Review the message above and verify the supplied local paths.
  pause
  exit /b 1
)
pause
