@echo off
setlocal
cd /d "%~dp0"
title Jimamet - 9Router (20128)

if not exist "node_modules" (
    echo [9Router] Menginstall dependencies pertama kali...
    call npm install --no-audit --no-fund
    if errorlevel 1 (
        echo [ERROR] Gagal install 9router. Pastikan Node.js & npm tersedia.
        pause
        exit /b 1
    )
)

echo ==================================================
echo   9Router AI Gateway - Jimamet 2.0
echo ==================================================
echo   Dashboard : http://127.0.0.1:20128/dashboard
echo   Password  : 123456 ^(default awal - segera ganti^)
echo   API Base  : http://127.0.0.1:20128/v1
echo ==================================================

:: Gunakan --tray tanpa -l karena di Windows console -l (stdio inherit + detached)
:: bisa membuat child server 9router exit code=1 berulang.
npx --no-install 9router -H 127.0.0.1 -p 20128 --tray --skip-update %*
