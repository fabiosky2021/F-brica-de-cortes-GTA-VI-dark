@echo off
title FABRICA DE CORTES GTA 6 DARK
cd /d "%~dp0"
echo Iniciando FABRICA DE CORTES GTA 6 DARK em http://localhost:3000 ...
start "" "http://localhost:3000"
if exist "server.js" (
  npm start
) else (
  npm run dev
)
pause
