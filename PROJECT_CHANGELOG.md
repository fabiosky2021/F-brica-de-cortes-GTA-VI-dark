# PROJECT_CHANGELOG.md — Histórico Permanente de Alterações e Decisões

## [2026-11-30] — Consolidação da Memória Permanente e Auditoria Forense
- **Criação dos Arquivos de Memória:** Implementação de `PROJECT_MEMORY.md`, `OPERATIONS_STATUS.md`, `PROJECT_CHANGELOG.md` e `AGENT_RULES.md` para garantir continuidade completa entre sessões.
- **Correção da UI & Preview:** Ajuste na Content Security Policy (CSP) do servidor Express e preenchimento de rotas estáticas (`/api/media/audit/*`) para garantir que o preview do AI Studio carregue perfeitamente sem telas brancas.
- **Painel de Auditoria de Conformidade:** Adicionada a view dedicada de compliance com confrontação visual lado a lado (original vs. corte 9:16), matriz de direitos comerciais em 4 pilares e livro-razão de fontes.
- **Auditoria de Conteúdo (Thanksgiving):** Confirmação de rejeição da fonte `videopump-2026-11-26-gta-loading-thanksgiving` como `rejected_content_mismatch` (paródia de IA).
- **Preservação do Faturamento e Fila de Publicação:** Retenção do corte de Jet Ski (`pub-vid-43-6e6043`) e novos cortes em `awaiting_approval` por exigência de liberação comercial de IP da Rockstar/Take-Two.
- **Instaladores Locais Multiplataforma:** Adicionados `install.sh` (Linux/macOS), `install.ps1`, `instalar.bat` (Windows) e `scripts/setup-env.mjs` para verificar Node/FFmpeg, instalar dependências, gerar `.env` com `SESSION_SECRET` automático e preparar `data/*` sem expor os scripts via HTTP.
- **Ícone Oficial e Atalhos de Instalação:** Gerado ícone oficial do projeto (`app-icon.ico` multi-resolução para Windows, `icon-512.png`, `icon-192.png` e `favicon-32.png`), vinculado ao `index.html` e integrado aos atalhos criados por `install.ps1` (`iniciar-estudio.bat`) e `install.sh` (`iniciar-estudio.sh`).
