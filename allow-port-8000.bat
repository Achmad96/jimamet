@echo off
net session >nul 2>&1
if %errorLevel% neq 0 (
    powershell -Command "Start-Process cmd -ArgumentList '/c """%~f0"""' -Verb RunAs"
    exit /b
)

netsh advfirewall firewall delete rule name="Jimamet Backend 8000" >nul 2>&1
netsh advfirewall firewall add rule name="Jimamet Backend 8000" dir=in action=allow protocol=TCP localport=8000 profile=any
netsh advfirewall firewall add rule name="Jimamet Metro 8081" dir=in action=allow protocol=TCP localport=8081 profile=any

echo.
echo ====================================================
echo  SUKSES! Port 8000 dan 8081 berhasil dibuka di Firewall.
echo ====================================================
echo.
pause
