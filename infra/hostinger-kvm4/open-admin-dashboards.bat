@echo off
title SMARAN.AI — Hostinger KVM 4 Admin Tunnel
echo.
echo ===============================================================
echo   SMARAN.AI — Hostinger KVM 4 Secure Admin Dashboards
echo ===============================================================
echo   Your Hostinger VPS runs 24/7 automatically — you do NOT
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
ssh -i "%USERPROFILE%\.ssh\smaran_kvm4_ed25519" -o StrictHostKeyChecking=accept-new -N -L 3001:127.0.0.1:3001 -L 3000:127.0.0.1:3000 root@189.72.177.3
pause
