$ErrorActionPreference = "Continue"
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {}

Set-Location $PSScriptRoot

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  FABRICA DE CORTES GTA 6 DARK - Instalador Local (Windows)" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# 0. Detectar execucao dentro de ZIP nao extraido (Temp)
if ($PSScriptRoot -match '\\AppData\\Local\\Temp\\' -and $PSScriptRoot -match '\.zip') {
    Write-Host "Erro: Extraia o arquivo ZIP antes de executar o instalador!" -ForegroundColor Red
    Write-Host "Pasta atual: $PSScriptRoot" -ForegroundColor Yellow
    exit 1
}

function Refresh-SessionPath {
    $machinePath = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $combined = @($machinePath, $userPath, $env:Path) | Where-Object { $_ } | ForEach-Object { $_.Split(';') } | Where-Object { $_ } | Select-Object -Unique
    $env:Path = ($combined -join ';')
}

function Add-DirToPathIfExists([string]$dirPath) {
    if ($dirPath -and (Test-Path $dirPath)) {
        if ($env:Path -notlike "*$dirPath*") {
            $env:Path = "$dirPath;$env:Path"
        }
    }
}

Refresh-SessionPath
Add-DirToPathIfExists "$env:ProgramFiles\nodejs"
Add-DirToPathIfExists "$env:LOCALAPPDATA\Programs\nodejs"
Add-DirToPathIfExists "$env:APPDATA\npm"

# 1. Verificar Node.js >= 20 e npm
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "Node.js nao encontrado no PATH. Tentando instalar via winget..." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        & winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
        Refresh-SessionPath
        Add-DirToPathIfExists "$env:ProgramFiles\nodejs"
        $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    }
    if (-not $nodeCmd) {
        Write-Host "Erro: Node.js 20+ nao encontrado. Instale em https://nodejs.org/ ou reabra o terminal." -ForegroundColor Red
        exit 1
    }
}

$nodeMajorRaw = & node -p "Number(process.versions.node.split('.')[0])" 2>$null
$nodeMajor = 0
[int]::TryParse("$nodeMajorRaw", [ref]$nodeMajor) | Out-Null
if ($nodeMajor -lt 20) {
    $nodeVer = & node -v 2>$null
    Write-Host "Erro: Node.js 20+ e obrigatorio. Versao atual: $nodeVer" -ForegroundColor Red
    exit 1
}
$nodeVerDisplay = & node -v
Write-Host "OK: Node.js $nodeVerDisplay" -ForegroundColor Green

# Preferir npm.cmd para evitar bloqueio de npm.ps1 por ExecutionPolicy
$npmCmdObj = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCmdObj) {
    $npmCmdObj = Get-Command npm -ErrorAction SilentlyContinue
}
if (-not $npmCmdObj) {
    Write-Host "Erro: npm nao encontrado junto com o Node.js. Reinstale o Node.js LTS em https://nodejs.org/." -ForegroundColor Red
    exit 1
}
$npmExe = $npmCmdObj.Source
$npmVerDisplay = & $npmExe -v
Write-Host "OK: npm $npmVerDisplay" -ForegroundColor Green

# 2. Verificar FFmpeg / FFprobe (procurando tambem pastas padrao do Windows/WinGet)
function Find-FFmpegBinaries {
    $ff = Get-Command ffmpeg -ErrorAction SilentlyContinue
    $fp = Get-Command ffprobe -ErrorAction SilentlyContinue
    if ($ff -and $fp) { return $true }

    $candidateDirs = @(
        "$env:LOCALAPPDATA\Microsoft\WinGet\Links",
        "C:\ffmpeg\bin",
        "$env:ProgramFiles\ffmpeg\bin",
        "$env:USERPROFILE\scoop\shims",
        "C:\ProgramData\chocolatey\bin"
    )
    $wingetPkgRoot = "$env:LOCALAPPDATA\Microsoft\WinGet\Packages"
    if (Test-Path $wingetPkgRoot) {
        $foundBins = Get-ChildItem -Path $wingetPkgRoot -Filter "ffmpeg.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($foundBins) {
            $candidateDirs += $foundBins.DirectoryName
        }
    }

    foreach ($dir in $candidateDirs) {
        Add-DirToPathIfExists $dir
    }

    $ff = Get-Command ffmpeg -ErrorAction SilentlyContinue
    $fp = Get-Command ffprobe -ErrorAction SilentlyContinue
    return ($null -ne $ff -and $null -ne $fp)
}

if (-not (Find-FFmpegBinaries)) {
    Write-Host "FFmpeg nao encontrado no PATH. Tentando instalar via winget (Gyan.FFmpeg)..." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        & winget install -e --id Gyan.FFmpeg --accept-package-agreements --accept-source-agreements
        Refresh-SessionPath
    }
    if (Find-FFmpegBinaries) {
        Write-Host "OK: FFmpeg disponivel." -ForegroundColor Green
    } else {
        Write-Host "Aviso: FFmpeg/FFprobe nao detectados automaticamente no PATH." -ForegroundColor Yellow
        Write-Host "O painel web funcionara normalmente, mas para renderizar cortes 9:16 instale o FFmpeg (winget install Gyan.FFmpeg) e reabra o terminal." -ForegroundColor Yellow
    }
} else {
    Write-Host "OK: FFmpeg disponivel." -ForegroundColor Green
}

# 3. Instalar dependencias npm
Write-Host "`n[1/3] Instalando dependencias Node (npm install)..." -ForegroundColor Cyan
& $npmExe install
if ($LASTEXITCODE -ne 0) {
    Write-Host "Tentando novamente com --legacy-peer-deps..." -ForegroundColor Yellow
    & $npmExe install --legacy-peer-deps
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Erro: Falha ao instalar dependencias com npm (codigo $LASTEXITCODE)." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

# 4. Configurar .env e pasta data/
Write-Host "`n[2/3] Configurando .env e diretorios data/*..." -ForegroundColor Cyan
& node scripts/setup-env.mjs
if ($LASTEXITCODE -ne 0) {
    Write-Host "Erro: Falha ao configurar .env (codigo $LASTEXITCODE)." -ForegroundColor Red
    exit $LASTEXITCODE
}

# 5. Compilar projeto
Write-Host "`n[3/3] Compilando aplicacao (npm run build)..." -ForegroundColor Cyan
& $npmExe run build
if ($LASTEXITCODE -ne 0) {
    Write-Host "Erro: Falha ao compilar a aplicacao (codigo $LASTEXITCODE)." -ForegroundColor Red
    exit $LASTEXITCODE
}

# 6. Criar atalhos com icone do projeto (Area de Trabalho, Menu Iniciar e Pasta de Videos Cortados)
$iconPath = Join-Path $PSScriptRoot "public\icons\app-icon.ico"
$launcherPath = Join-Path $PSScriptRoot "iniciar-estudio.bat"
$outputsFolderPath = Join-Path $PSScriptRoot "data\outputs"
try {
    $wsh = New-Object -ComObject WScript.Shell
    if ((Test-Path $iconPath) -and (Test-Path $launcherPath)) {
        $desktopDir = [Environment]::GetFolderPath("Desktop")
        $startMenuDir = [Environment]::GetFolderPath("Programs")
        foreach ($dir in @($desktopDir, $startMenuDir)) {
            if ($dir -and (Test-Path $dir)) {
                $lnkPath = Join-Path $dir "Fabrica GTA 6 Dark.lnk"
                $shortcut = $wsh.CreateShortcut($lnkPath)
                $shortcut.TargetPath = $launcherPath
                $shortcut.WorkingDirectory = $PSScriptRoot
                $shortcut.IconLocation = "$iconPath,0"
                $shortcut.Description = "Fabrica de Cortes GTA 6 Dark - Estudio Multimodal"
                $shortcut.Save()
            }
        }
        Write-Host "OK: Atalhos criados na Area de Trabalho e Menu Iniciar com o icone do projeto." -ForegroundColor Green
    }
    if (Test-Path $outputsFolderPath) {
        $cutsLnkPath = Join-Path $PSScriptRoot "Pasta de Videos Cortados.lnk"
        $cutsShortcut = $wsh.CreateShortcut($cutsLnkPath)
        $cutsShortcut.TargetPath = $outputsFolderPath
        $cutsShortcut.Description = "Pasta onde ficam os videos cortados MP4 e legendas SRT (data\\outputs)"
        $cutsShortcut.Save()
        Write-Host "OK: Atalho 'Pasta de Videos Cortados' criado na pasta do projeto -> data\\outputs" -ForegroundColor Green
    }
} catch {
    Write-Host "Aviso: Nao foi possivel criar os atalhos automaticos ($($_.Exception.Message))." -ForegroundColor Yellow
}

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  Instalacao concluida com sucesso!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "Para iniciar o estudio agora:"
Write-Host "  Clique duas vezes em iniciar-estudio.bat"
Write-Host "  ou execute no terminal: npm start"
Write-Host "Videos cortados (.mp4 / .srt) sao salvos em: data\\outputs"
Write-Host "Acesse no navegador: http://localhost:3000"
Write-Host "============================================================" -ForegroundColor Green
exit 0
