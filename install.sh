#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "============================================================"
echo "  FÁBRICA DE CORTES GTA 6 DARK — Instalador Local (Linux/Mac)"
echo "============================================================"

# 1. Verificar Node.js >= 20
if ! command -v node >/dev/null 2>&1; then
  echo "Erro: Node.js não encontrado. Instale o Node.js 20+ em https://nodejs.org/"
  exit 1
fi

NODE_MAJOR=$(node -p "Number(process.versions.node.split('.')[0])")
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Erro: Node.js $(node -v) detectado. É necessário Node.js 20 ou superior."
  exit 1
fi
echo "✓ Node.js $(node -v) detectado."

# 2. Verificar npm
if ! command -v npm >/dev/null 2>&1; then
  echo "Erro: npm não encontrado."
  exit 1
fi
echo "✓ npm $(npm -v) detectado."

# 3. Verificar FFmpeg e avisar/instalar se necessário
if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1; then
  echo "FFmpeg/FFprobe não encontrados. Tentando instalar..."
  if [[ "$OSTYPE" == "darwin"* ]] && command -v brew >/dev/null 2>&1; then
    brew install ffmpeg || true
  elif command -v apt-get >/dev/null 2>&1; then
    (sudo apt-get update && sudo apt-get install -y ffmpeg) || true
  elif command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y ffmpeg || true
  elif command -v pacman >/dev/null 2>&1; then
    sudo pacman -S --noconfirm ffmpeg || true
  else
    echo "Aviso: Instale o FFmpeg manualmente para renderizar cortes 9:16."
  fi
fi

if command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1; then
  echo "✓ FFmpeg disponível: $(ffmpeg -version | head -n 1)"
else
  echo "Aviso: FFmpeg não detectado. O painel abrirá, mas renderizações 9:16 exigirão FFmpeg instalado."
fi

# 4. Instalar dependências Node
echo ""
echo "Instalando dependências (npm install)..."
if ! npm install; then
  echo "Tentando novamente com --legacy-peer-deps..."
  npm install --legacy-peer-deps
fi

# 5. Configurar .env e diretórios data/*
echo ""
node scripts/setup-env.mjs

# 6. Compilar aplicação
echo ""
echo "Compilando o projeto (npm run build)..."
npm run build

# 7. Criar atalho com ícone no Linux (quando aplicável)
APP_ROOT="$(pwd)"
ICON_PNG="$APP_ROOT/public/icons/icon-512.png"
LAUNCHER_SH="$APP_ROOT/iniciar-estudio.sh"
chmod +x "$LAUNCHER_SH" 2>/dev/null || true

if [[ "$OSTYPE" == "linux"* ]] && [ -f "$ICON_PNG" ] && [ -f "$LAUNCHER_SH" ]; then
  DESKTOP_ENTRY="[Desktop Entry]
Type=Application
Name=Fábrica GTA 6 Dark
Comment=Estúdio Multimodal Multiagente para Cortes 9:16
Exec=\"$LAUNCHER_SH\"
Path=\"$APP_ROOT\"
Icon=$ICON_PNG
Terminal=true
Categories=AudioVideo;Video;
"
  APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  mkdir -p "$APPS_DIR"
  printf "%s" "$DESKTOP_ENTRY" > "$APPS_DIR/fabrica-gta6-dark.desktop"
  chmod +x "$APPS_DIR/fabrica-gta6-dark.desktop" || true
  if [ -d "$HOME/Desktop" ]; then
    printf "%s" "$DESKTOP_ENTRY" > "$HOME/Desktop/fabrica-gta6-dark.desktop"
    chmod +x "$HOME/Desktop/fabrica-gta6-dark.desktop" || true
  fi
  echo "✓ Atalho gráfico criado com o ícone oficial do projeto."
fi

echo ""
echo "============================================================"
echo "  Instalação concluída com sucesso!"
echo "============================================================"
echo "Para iniciar o estúdio em modo desenvolvimento:"
echo "  npm run dev"
echo ""
echo "Para iniciar em modo produção:"
echo "  npm start"
echo ""
echo "Acesse no navegador: http://localhost:3000"
echo "============================================================"
