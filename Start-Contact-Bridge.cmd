@echo off
setlocal
if exist "%~dp0.local\node24\node.exe" (
  "%~dp0.local\node24\node.exe" "%~dp0stack-starter-v2\scripts\contact-bridge.mjs" start
) else (
  node "%~dp0stack-starter-v2\scripts\contact-bridge.mjs" start
)
set "BRIDGE_EXIT=%ERRORLEVEL%"
echo.
if "%BRIDGE_EXIT%"=="0" (
  echo [OK] The serial bridge is running in the background.
  echo Browser mode only: run Start-Game.cmd --web and open http://127.0.0.1:4173/
  echo The default desktop game opens USB directly and needs no bridge.
  echo In Player controls, choose Real Arduino, connect, then select the UNO port.
  echo Closing this window will NOT stop the bridge.
) else (
  echo [FAILED] The serial bridge could not start. See the error above.
  echo Keep this message when reporting the problem.
)
echo.
pause
exit /b %BRIDGE_EXIT%
