# PROJECT_CHANGELOG.md — Histórico Permanente de Alterações e Decisões

## [2026-11-30] — Consolidação da Memória Permanente e Auditoria Forense
- **Criação dos Arquivos de Memória:** Implementação de `PROJECT_MEMORY.md`, `OPERATIONS_STATUS.md`, `PROJECT_CHANGELOG.md` e `AGENT_RULES.md` para garantir continuidade completa entre sessões.
- **Correção da UI & Preview:** Ajuste na Content Security Policy (CSP) do servidor Express e preenchimento de rotas estáticas (`/api/media/audit/*`) para garantir que o preview do AI Studio carregue perfeitamente sem telas brancas.
- **Painel de Auditoria de Conformidade:** Adicionada a view dedicada de compliance com confrontação visual lado a lado (original vs. corte 9:16), matriz de direitos comerciais em 4 pilares e livro-razão de fontes.
- **Auditoria de Conteúdo (Thanksgiving):** Confirmação de rejeição da fonte `videopump-2026-11-26-gta-loading-thanksgiving` como `rejected_content_mismatch` (paródia de IA).
- **Preservação do Faturamento e Fila de Publicação:** Retenção do corte de Jet Ski (`pub-vid-43-6e6043`) e novos cortes em `awaiting_approval` por exigência de liberação comercial de IP da Rockstar/Take-Two.
- **Instaladores Locais Multiplataforma:** Adicionados `install.sh` (Linux/macOS), `install.ps1`, `instalar.bat` (Windows) e `scripts/setup-env.mjs` para verificar Node/FFmpeg, instalar dependências, gerar `.env` com `SESSION_SECRET` automático e preparar `data/*` sem expor os scripts via HTTP.
- **Ícone Oficial e Atalhos de Instalação:** Gerado ícone oficial do projeto (`app-icon.ico` multi-resolução para Windows, `icon-512.png`, `icon-192.png` e `favicon-32.png`), vinculado ao `index.html` e integrado aos atalhos criados por `install.ps1` (`iniciar-estudio.bat`) e `install.sh` (`iniciar-estudio.sh`).

## [2026-12-01] — Correção do Instalador Automático e Resolução de Dependências
- **Correção de Conflito `ERESOLVE` (`package.json`):** Atualizado `esbuild` de `^0.25.0` para `^0.28.0` para alinhar com `vite@8.4` (`peerOptional esbuild@"^0.27.0 || ^0.28.0"`) e `tsx`, além de restaurar `vite build && esbuild ...` no script `build` e adicionar `npm run setup`.
- **Blindagem do Instalador Windows (`install.ps1` e `instalar.bat`):** Alterado `$ErrorActionPreference` para `Continue` (evitando aborto por warnings em stderr no PowerShell 5.1), uso direto de `npm.cmd` (evitando bloqueios de `npm.ps1`), busca automática de FFmpeg/WinGet no `PATH`, fallback automático para `--legacy-peer-deps` e fallback em CMD caso o PowerShell falhe.
- **Correção de CSP Dev e Suíte de Testes (15/15):** Removido `'unsafe-eval'` da CSP de desenvolvimento em `server.ts` e atualizado `tests/automation.activation.test.ts` para o comportamento determinístico de `MODO HEURÍSTICA LOCAL`, zerando todas as falhas (`tsc --noEmit`, `npm run build` e 15/15 testes passando).

## [2026-12-02] — Memória `CONTEXTO.MD`, VoiceStudio Pro e PWA Mobile
- **Criação do `CONTEXTO.MD`:** Arquivo de memória permanente integrado ao Hermes para diretrizes de tradução de lives (incluindo vozes femininas e masculinas), adaptação cultural e autonomia completa.
- **VoiceStudio Pro & Gerador de Capas:** Módulos de locução neural (`VoiceStudioPanel.tsx`) e capas 9:16 estilo GTA VI (`ThumbnailGenerator.tsx`).
- **Versão Celular (PWA Instalável):** Integrado `vite-plugin-pwa`, manifesto standalone (`GTA6 Cortes`), `apple-touch-icon.png` (180x180), `pwa-maskable-512.png`, `PWAInstallButton` (Android/Desktop/iOS Safari) e indicador offline.
- **Atualizadores Seguros (`atualizar.bat` / `atualizar.sh`):** Scripts locais que atualizam código/dependências e recompilam preservando `.env` e `data/`.

## [2026-12-03] — Galeria Dedicada de Cortes e Atalho Local da Pasta de Saída
- **Galeria de Cortes (`CutsGallery.tsx` / `'gallery'`):** Adicionada view dedicada no menu lateral com grade responsiva 9:16, player de vídeo integrado, filtros por status, busca, revisão rápida (Aprovar/Reprovar), download direto de `.mp4` e `.srt`, e exibição do caminho físico exato onde os cortes são salvos (`data/outputs/`).
- **Diagnóstico de Pastas (`server.ts` / `types.ts`):** Expostos `storagePaths.outputsDir` e `storagePaths.uploadsDir` em `SystemDiagnostics` para exibição fiel no painel.
- **Atalho Local no Windows (`install.ps1` / `atualizar.bat`):** Criação automática do atalho `Pasta de Videos Cortados.lnk` na raiz do projeto apontando para `data\outputs\` (ignorado pelo `.gitignore`).
- **Roteamento Multi-Provedor e Timeout Controlado (`server/gemini.ts`):** Mantido Gemini como motor principal multimodal e adicionado `fastTextMode` (`gemini-2.5-flash` / `gemini-3.5-flash` sem re-listar modelos), timeout padrão `TEXT_TIMEOUT_MS = 25000` (`AI_REQUEST_TIMEOUT_MS`) e fallback automático para APIs compatíveis com OpenAI (`Groq` com descoberta `/v1/models` em cache 5min + `llama-3.1-8b-instant` / `openai/gpt-oss-120b` / `qwen/qwen3-32b` → `NVIDIA` com descoberta `/v1/models` + `meta/llama-3.1-8b-instruct` / `mistralai/mistral-small-24b-instruct` / `qwen/qwen2.5-72b-instruct` → `OpenRouter openrouter/free`) com rotação automática em HTTP 404/410.
- **Configuração de Ambiente (`.env` / `.env.example`):** Documentadas e suportadas as chaves opcionais `GROQ_API_KEY`, `NVIDIA_API_KEY`, `OPENROUTER_API_KEY`, `YOUTUBE_API_KEY` e `AI_REQUEST_TIMEOUT_MS="25000"`, preservando `MAX_CONCURRENT_FFMPEG_JOBS="1"` e `FFMPEG_RENDER_TIMEOUT_MS="600000"`.
