@echo off
chcp 65001 >nul
title FABRICA DE CORTES GTA 6 DARK
cd /d "%~dp0"

if not exist "node_modules" (
  echo [AVISO] Dependencias ainda nao instaladas. Execute instalar.bat primeiro.
  pause
  exit /b 1
)

echo Iniciando FABRICA DE CORTES GTA 6 DARK em http://localhost:3000 ...
start "" "http://localhost:3000"
if exist "server.js" (
  call npm.cmd start
) else (
  call npm.cmd run dev
)
pause
