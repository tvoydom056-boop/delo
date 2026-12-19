@echo off
setlocal
echo Restarting Lichnoe Delo background tracker...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*personal-rpg*serve.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 1 /nobreak >nul
wscript.exe "c:\Users\daatva\Desktop\psyho\sites\personal-rpg\start-tracker-silent.vbs"
timeout /t 1 /nobreak >nul
echo Done! Tracker is running at http://127.0.0.1:4173/
endlocal
