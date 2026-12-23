@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22+ belum terpasang di PC Anda.
  echo Silakan unduh dan pasang Node.js LTS dari: https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\@modelcontextprotocol\client\package.json" (
  echo Memasang dependency pertama kali...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto install_failed
)

set "HOST=127.0.0.1"
set "PORT=4317"
start "AFES STUDIO Server" /D "%~dp0" cmd /c "set HOST=127.0.0.1 && set PORT=4317 && node server.mjs"
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:4317/"
echo AFES STUDIO terbuka di browser (http://127.0.0.1:4317/). Biarkan jendela server tetap berjalan.
exit /b 0

:install_failed
echo Instalasi dependency gagal. Periksa koneksi internet lalu coba lagi.
pause
exit /b 1
