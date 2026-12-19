@echo off
setlocal
set "DST=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\LichnoeDelo-Tracker.vbs"
if exist "%DST%" (
  del /F /Q "%DST%"
  echo Autostart DISABLED.
) else (
  echo Autostart was already disabled.
)
endlocal
