@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8081
title Designing Lusory Attitude - Local Server

rem If the server is already running on this port, just open the browser
netstat -ano | findstr /R /C:":%PORT% .*LISTENING" >nul
if %errorlevel%==0 (
  start "" "http://127.0.0.1:%PORT%/"
  exit /b
)

rem Open the browser a moment after the server starts
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start "" http://127.0.0.1:%PORT%/"

echo Local server: http://127.0.0.1:%PORT%/
echo Close this window to stop the server.
python editor_server.py --port %PORT%
if errorlevel 1 (
  echo.
  echo Failed to start. Make sure Python is installed and port %PORT% is free.
  pause
)
