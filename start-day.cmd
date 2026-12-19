@echo off
chcp 65001 >nul
setlocal

echo Запуск «Личного дела» и «Рядом 2D»...

powershell -NoProfile -Command "if (-not (Test-NetConnection -ComputerName 127.0.0.1 -Port 4173 -InformationLevel Quiet -WarningAction SilentlyContinue)) { Start-Process -FilePath 'wscript.exe' -ArgumentList 'c:\Users\daatva\Desktop\psyho\sites\personal-rpg\start-tracker-silent.vbs' }"
timeout /t 1 /nobreak >nul

start "" "http://127.0.0.1:4173/"
if exist "C:\Users\daatva\Desktop\gogins\release\StudyWindow\Рядом.exe" (
  start "" "C:\Users\daatva\Desktop\gogins\release\StudyWindow\Рядом.exe"
)

endlocal
