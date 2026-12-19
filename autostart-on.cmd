@echo off
setlocal
set "SRC=c:\Users\daatva\Desktop\psyho\sites\personal-rpg\start-tracker-silent.vbs"
set "DST=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\LichnoeDelo-Tracker.vbs"
copy /Y "%SRC%" "%DST%" >nul
if exist "%DST%" (
  echo Autostart ENABLED: %DST%
) else (
  echo Autostart FAILED.
)
endlocal
