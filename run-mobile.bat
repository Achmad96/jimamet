@echo off
title Menjalankan Jimamet Mobile (Expo)
echo ==============================================
echo       Memulai Expo Mobile Server (Jimamet 2.0)
echo ==============================================
echo.
echo Pastikan Backend Django (Port 8000) sudah berjalan terlebih dahulu.
echo Buka aplikasi Expo Go di smartphone Anda dan scan QR code yang muncul.
echo.
cd mobile
call npx expo start -c

