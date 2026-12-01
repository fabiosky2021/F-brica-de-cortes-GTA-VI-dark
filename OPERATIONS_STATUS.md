# OPERATIONS_STATUS.md — Estado Operacional da Fábrica GTA 6 Dark

## 1. ESTADO DOS AGENTES E DO WORKER
- **Worker Principal:** Ativo em segundo plano com intervalo de verificação de 60 segundos.
- **Modo de Operação:** Autônomo com aprovação humana obrigatória para publicações externas (`awaiting_approval`).
- **Conectores:** Internet Archive (Ativo), Wikimedia Commons (Ativo), YouTube Data API (Configurado).

## 2. FILAS E PRODUÇÃO ATUAL
- **Fontes Descobertas:** Múltiplas fontes mapeadas no RADAR (Internet Archive & YouTube).
- **Fontes Validadas / Gameplay Real:**
  - `ia:videopump-2026-11-23b-shorts` — Gameplay real em Vice City (Jet Ski).
  - `ia:videopump-2026-11-23b-gta6-boats-and-jet-skis` — Vídeo de barcos e jet skis em alta resolução (231 MB, processando cortes).
  - `ia:gta-vi-o-dia-que-a-terra-parou` — Gameplay imersivo (272 MB, processando cortes).
- **Fontes Rejeitadas (Auditoria Forense):**
  - `ia:videopump-2026-11-26-gta-loading-thanksgiving` — Classificada como `rejected_content_mismatch` (paródia ilustrada por IA, sem gameplay 3D real).
- **Fila de Publicação / Aprovação:**
  - `pub-vid-43-6e6043` (Corte de 26.60s do Jet Ski) — Retido em `awaiting_approval` aguardando liberação de IP da Take-Two / Rockstar.
  - Vários cortes em lote gerados a partir de `vid-ff3dfbfe-d` retidos na fila de aprovação (`awaiting_approval`).

## 3. CONFIGURAÇÕES OPERACIONAIS VERIFICADAS
- `TRUST_PROXY=1`
- `MAX_STORAGE_BYTES=1073741824`
- `MAX_VIDEO_DURATION_SEC=1800`
- `MAX_ACQUISITION_FILE_BYTES=367001600`
- `MAX_CONCURRENT_FFMPEG_JOBS=1`
- `FFMPEG_RENDER_TIMEOUT_MS=240000`
- Limites de taxa (`RATE_LIMIT_*`) ativos no Express.
- Chaves de segurança e sessões (`SESSION_SECRET` com 256 bits) preservadas e validadas sem exposição no código-fonte.
