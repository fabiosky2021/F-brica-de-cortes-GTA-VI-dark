$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  FABRICA DE CORTES GTA 6 DARK - Instalador Local (Windows)" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# 1. Verificar Node.js >= 20
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "Node.js nao encontrado. Tentando instalar via winget..." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install -e --id OpenJS.NodeJS.LTS
        Write-Host "Reabra o terminal apos instalar o Node.js e execute instalar.bat novamente." -ForegroundColor Yellow
        exit 1
    } else {
        Write-Host "Erro: Instale o Node.js 20+ em https://nodejs.org/ e execute novamente." -ForegroundColor Red
        exit 1
    }
}

$nodeMajor = [int](node -p "Number(process.versions.node.split('.')[0])")
if ($nodeMajor -lt 20) {
    Write-Host "Erro: Node.js 20+ e obrigatorio. Versao atual: $(node -v)" -ForegroundColor Red
    exit 1
}
Write-Host "OK: Node.js $(node -v)" -ForegroundColor Green

# 2. Verificar FFmpeg
$ffmpegCmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
$ffprobeCmd = Get-Command ffprobe -ErrorAction SilentlyContinue
if (-not $ffmpegCmd -or -not $ffprobeCmd) {
    Write-Host "FFmpeg nao encontrado. Tentando instalar via winget (Gyan.FFmpeg)..." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install -e --id Gyan.FFmpeg
        $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
    } else {
        Write-Host "Erro: Instale o FFmpeg manualmente e adicione ao PATH do Windows." -ForegroundColor Red
        exit 1
    }
}
Write-Host "OK: FFmpeg disponivel." -ForegroundColor Green

# 3. Instalar dependencias npm
Write-Host "`nInstalando dependencias (npm install)..." -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. Configurar .env e pasta data/
Write-Host ""
node scripts/setup-env.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 5. Compilar projeto
Write-Host "`nCompilando aplicacao (npm run build)..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 6. Criar atalhos com icone do projeto (Area de Trabalho e Menu Iniciar)
$iconPath = Join-Path $PSScriptRoot "public\icons\app-icon.ico"
$launcherPath = Join-Path $PSScriptRoot "iniciar-estudio.bat"
if ((Test-Path $iconPath) -and (Test-Path $launcherPath)) {
    try {
        $wsh = New-Object -ComObject WScript.Shell
        $desktopDir = [Environment]::GetFolderPath("Desktop")
        $startMenuDir = Join-Path ([Environment]::GetFolderPath("Programs")) ""
        foreach ($dir in @($desktopDir, $startMenuDir)) {
            if ($dir -and (Test-Path $dir)) {
                $lnkPath = Join-Path $dir "Fabrica GTA 6 Dark.lnk"
                $shortcut = $wsh.CreateShortcut($lnkPath)
                $shortcut.TargetPath = $launcherPath
                $shortcut.WorkingDirectory = $PSScriptRoot
                $shortcut.IconLocation = "$iconPath,0"
                $shortcut.Description = "Fábrica de Cortes GTA 6 Dark — Estúdio Multimodal"
                $shortcut.Save()
            }
        }
        Write-Host "OK: Atalhos criados na Area de Trabalho e Menu Iniciar com o icone do projeto." -ForegroundColor Green
    } catch {
        Write-Host "Aviso: Nao foi possivel criar o atalho automatico ($($_.Exception.Message))." -ForegroundColor Yellow
    }
}

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  Instalacao concluida com sucesso!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "Para iniciar o estudio:"
Write-Host "  npm run dev   (ou npm start para producao)"
Write-Host "Acesse no navegador: http://localhost:3000"
Write-Host "============================================================" -ForegroundColor Green
