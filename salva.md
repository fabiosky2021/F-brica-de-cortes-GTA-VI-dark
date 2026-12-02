# FÁBRICA DE CORTES GTA 6 DARK — RESUMO EXECUTIVO DE MEMÓRIA E ESTADO

## 1. Identidade e Objetivo
- **Estúdio:** FÁBRICA DE CORTES GTA 6 DARK / HERMES
- **Arquitetura:** 14 agentes autônomos, Node.js + Express (backend) e React + Vite (frontend).
- **Missão:** Descoberta automatizada de gameplay real de GTA VI e Vice City, verificação forense de direitos (4 pilares), renderização FFmpeg 9:16 (1080×1920) de ~60s, legendagem PT-BR e trava de publicação segura.

## 2. Estado Operacional Atual
- **Servidor e Deploy:** Ajustado para suporte full-stack no Render (`npm install --legacy-peer-deps && npx esbuild server.ts ...`).
- **Memória Persistente:** Preservada em `PROJECT_MEMORY.md`, `OPERATIONS_STATUS.md`, `PROJECT_CHANGELOG.md` e `AGENT_RULES.md`.
- **Segurança:** Autenticação por sessões seguras com `SESSION_SECRET` (256 bits) e proteção contra CSRF/brute-force.
- **Fila de Shorts:** Cortes renderizados e validados mantidos em `awaiting_approval` até autorização expressa do proprietário.
