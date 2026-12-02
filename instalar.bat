@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS_EXE%" set "PS_EXE=powershell"

"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
set "INSTALL_EXIT=%ERRORLEVEL%"

if not "%INSTALL_EXIT%"=="0" (
  echo.
  echo [AVISO] O instalador PowerShell retornou codigo %INSTALL_EXIT%.
  echo Tentando instalacao direta via CMD/Node...
  call npm.cmd install --legacy-peer-deps
  if errorlevel 1 (
    echo [ERRO] Falha no npm install. Verifique se o Node.js 20+ esta instalado e no PATH.
    pause
    exit /b 1
  )
  node scripts\setup-env.mjs
  if errorlevel 1 (
    echo [ERRO] Falha ao configurar .env.
    pause
    exit /b 1
  )
  call npm.cmd run build
  if errorlevel 1 (
    echo [ERRO] Falha ao compilar o projeto.
    pause
    exit /b 1
  )
  echo.
  echo Instalacao concluida via fallback! Execute iniciar-estudio.bat para abrir.
)

echo.
pause
