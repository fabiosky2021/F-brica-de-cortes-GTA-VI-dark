@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ============================================================
echo   FABRICA DE CORTES GTA 6 DARK - Atualizador Seguro (Windows)
echo ============================================================
echo.
echo [INFO] Seus arquivos .env (chaves) e pasta data\ (videos/cortes)
echo        serao totalmente preservados durante a atualizacao.
echo.

if exist ".git" (
  where git >nul 2>nul
  if not errorlevel 1 (
    echo [1/4] Baixando atualizacoes do GitHub (git pull --ff-only)...
    git pull --ff-only
    if errorlevel 1 (
      echo [AVISO] git pull direto encontrou alteracoes locais.
      echo         Fazendo backup rapido com git stash e atualizando...
      git stash push -u -m "backup-antes-atualizar"
      git pull --rebase
      if errorlevel 1 (
        echo [ERRO] Nao foi possivel atualizar via Git automaticamente.
        echo        Baixe o ZIP atualizado e extraia nesta pasta sem apagar .env e data\.
        pause
        exit /b 1
      )
    )
  ) else (
    echo [1/4] Git nao encontrado; usando os arquivos ja extraidos na pasta.
  )
) else (
  echo [1/4] Pasta sem .git (modo ZIP): usando os arquivos extraidos nesta pasta.
)

echo.
echo [2/4] Atualizando dependencias Node (npm install)...
call npm.cmd install
if errorlevel 1 (
  echo Tentando novamente com --legacy-peer-deps...
  call npm.cmd install --legacy-peer-deps
  if errorlevel 1 (
    echo [ERRO] Falha no npm install. Feche o iniciar-estudio.bat se estiver aberto e tente de novo.
    pause
    exit /b 1
  )
)

echo.
echo [3/4] Verificando .env e pastas data\* sem sobrescrever suas chaves...
node scripts\setup-env.mjs
if errorlevel 1 (
  echo [ERRO] Falha ao verificar .env/data.
  pause
  exit /b 1
)

echo.
echo [4/4] Recompilando painel e servidor (npm run build)...
call npm.cmd run build
if errorlevel 1 (
  echo [ERRO] Falha no build. Feche qualquer janela aberta do estudio e execute atualizar.bat novamente.
  pause
  exit /b 1
)

if exist "data\outputs" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $w = New-Object -ComObject WScript.Shell; $s = $w.CreateShortcut((Join-Path '%~dp0' 'Pasta de Videos Cortados.lnk')); $s.TargetPath = (Join-Path '%~dp0' 'data\outputs'); $s.Save() } catch {}" >nul 2>nul
)

echo.
echo ============================================================
echo   Atualizacao concluida com sucesso!
echo   Inicie o estudio clicando em: iniciar-estudio.bat
echo   Videos cortados (.mp4 e .srt): data\outputs\
echo   Atalho criado na pasta: Pasta de Videos Cortados
echo ============================================================
pause
