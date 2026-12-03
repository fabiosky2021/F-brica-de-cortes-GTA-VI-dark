#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "============================================================"
echo "  FÁBRICA DE CORTES GTA 6 DARK — Atualizador Seguro (Linux/Mac)"
echo "============================================================"
echo "Seus arquivos .env e pasta data/ serão preservados."
echo ""

if [ -d ".git" ] && command -v git >/dev/null 2>&1; then
  echo "[1/4] Baixando atualizações do GitHub..."
  if ! git pull --ff-only; then
    echo "Aviso: salvando alterações locais temporariamente (git stash) e sincronizando..."
    git stash push -u -m "backup-antes-atualizar" || true
    git pull --rebase
  fi
else
  echo "[1/4] Modo ZIP / pasta local: usando os arquivos presentes na pasta."
fi

echo ""
echo "[2/4] Atualizando dependências..."
if ! npm install; then
  npm install --legacy-peer-deps
fi

echo ""
echo "[3/4] Verificando .env e diretórios data/* (preservando chaves)..."
node scripts/setup-env.mjs

echo ""
echo "[4/4] Recompilando aplicação (npm run build)..."
npm run build

echo ""
echo "============================================================"
echo "  Atualização concluída! Execute ./iniciar-estudio.sh ou npm start"
echo "============================================================"
