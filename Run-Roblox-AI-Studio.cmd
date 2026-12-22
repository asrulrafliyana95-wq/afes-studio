@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules\@modelcontextprotocol\client\package.json" (
  echo Memasang dependency pertama kali...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto install_failed
)

start "AFES STUDIO Server" /D "%~dp0" node server.mjs
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:4317/"
echo AFES STUDIO terbuka di browser. Biarkan jendela server tetap berjalan.
exit /b 0

:install_failed
echo Instalasi dependency gagal. Periksa koneksi internet lalu coba lagi.
pause
exit /b 1
