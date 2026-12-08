@echo off
title SMARAN.AI — Self-Hosted VPS Admin Tunnel
echo.
echo ===============================================================
echo   SMARAN.AI — Self-Hosted VPS Secure Admin Dashboards
echo ===============================================================
echo   Your Self-Hosted VPS runs 24/7 automatically — you do NOT
echo   need to keep this window open for your website or app!
echo.
echo   Opening private encrypted tunnel for:
echo     - Uptime Kuma : http://localhost:3001
echo     - Umami       : http://localhost:3000
echo.
echo   Keep this window open only while viewing the dashboards.
echo   Close this window anytime to safely lock them again.
echo ===============================================================
echo.

start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3001 && start http://localhost:3000"
if "%SMARAN_VPS_HOST%"=="" set SMARAN_VPS_HOST=root@YOUR_VPS_IP
ssh -i "%USERPROFILE%\.ssh\smaran_vps_ed25519" -o StrictHostKeyChecking=accept-new -N -L 3001:127.0.0.1:3001 -L 3000:127.0.0.1:3000 %SMARAN_VPS_HOST%
pause
