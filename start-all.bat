@echo off
setlocal
cd /d "%~dp0"
title Jimamet 2.0 - Start All

set "WEB_CMD=npm run dev -- -H 0.0.0.0"
set "WEB_PROTO=http"
if /i "%~1"=="https" (
    set "WEB_CMD=npm run dev:https"
    set "WEB_PROTO=https"
)

echo ==================================================
echo   Jimamet 2.0 - Menjalankan Semua Server
echo ==================================================

:: Hentikan proses lama beserta turunannya di port 8000, 3000, 8081 serta sisa worker postcss.js jika ada
:: (Port 20128 dihentikan otomatis oleh launcher 9Router via launcher.pid agar tidak terjadi restart loop)
powershell -NoProfile -Command "foreach ($p in 8000,3000,8081) { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /F /T /PID $_ 2>$null | Out-Null } }; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'frontend\\\.next\\dev\\build\\postcss\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 1 /nobreak >nul
if exist "frontend\.next\dev\lock" del /f /q "frontend\.next\dev\lock" >nul 2>&1

:: Deteksi IP Wi-Fi aktif saat ini
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$s = New-Object System.Net.Sockets.UdpClient; try { $s.Connect('8.8.8.8', 80); $s.Client.LocalEndPoint.Address.IPAddressToString } catch { '127.0.0.1' } finally { $s.Close() }"`) do set "LAN_IP=%%I"

:: 1. 9Router AI Gateway (Port 20128) - dijalankan duluan agar stopPreviousInstance selesai sebelum Next.js start
if exist "9router\run-9router.bat" (
    start "Jimamet - 9Router (20128)" cmd /k "cd /d ""%~dp09router"" && call run-9router.bat"
    timeout /t 2 /nobreak >nul
)

:: 2. Backend Django + Daphne (Port 8000)
if exist "backend\venv\Scripts\python.exe" (
    start "Jimamet - Backend (8000)" cmd /k "cd /d ""%~dp0backend"" && venv\Scripts\python.exe -m daphne -b 0.0.0.0 -p 8000 config.asgi:application"
) else (
    start "Jimamet - Backend (8000)" cmd /k "cd /d ""%~dp0backend"" && python -m daphne -b 0.0.0.0 -p 8000 config.asgi:application"
)

:: 3. Frontend Next.js (Port 3000)
start "Jimamet - Frontend (3000)" cmd /k "cd /d ""%~dp0frontend"" && %WEB_CMD%"

:: 4. Mobile Expo Metro (Port 8081)
start "Jimamet - Mobile (8081)" cmd /k "cd /d ""%~dp0mobile"" && npx expo start --lan"

echo.
echo Semua server sedang berjalan di jendela terpisah:
echo   9Router  : http://127.0.0.1:20128   ^| API: http://127.0.0.1:20128/v1
echo   Backend  : http://localhost:8000      ^| http://%LAN_IP%:8000
echo   Frontend : %WEB_PROTO%://localhost:3000      ^| %WEB_PROTO%://%LAN_IP%:3000
echo   Mobile   : exp://%LAN_IP%:8081 (atau scan QR di jendela Mobile)
echo.
echo Tip: Jalankan "start-all.bat https" jika ingin mode HTTPS untuk kamera browser HP.
echo ==================================================
pause
