# PROJECT_MEMORY.md — Memória Central e Permanente da Fábrica GTA 6 Dark / Hermes

## 1. OBJETIVO ORIGINAL E DEFINITIVO
A **FÁBRICA DE CORTES GTA 6 DARK / HERMES** é um estúdio multimodal autônomo baseado em multiagentes IA (arquitetura de 14 agentes) especializado em:
- Descoberta automatizada (RADAR) de gameplay real e material autorizado de GTA VI e Vice City no Internet Archive, Wikimedia Commons e YouTube.
- Verificação rigorosa de licenças (CC BY, Domínio Público) e separação de direitos comerciais em 4 pilares.
- Processamento por IA (Gemini 2.5/3.5 Flash) para análise, transcrição e seleção de melhores trechos.
- Renderização automatizada via FFmpeg de cortes verticais (9:16, 1080×1920) de aproximadamente 60 segundos.
- Inclusão automática de legendas sincronizadas em português brasileiro (PT-BR) no terço inferior, preservando o áudio original em inglês sem distorção.
- Auditoria forense quadro a quadro com detecção de paródias geradas por IA (ex: rejeição da fonte Thanksgiving por `rejected_content_mismatch`).
- Trava rigorosa de segurança para que nenhuma publicação ocorra externamente sem autorização prévia e explícita do proprietário.

## 2. ARQUITETURA TÉCNICA
- **Runtime & Framework:** Node.js, Express (backend server.ts), React SPA com Vite (frontend).
- **Estilização:** Tailwind CSS v4 (`@import "tailwindcss";`).
- **Persistência:** Armazenamento local seguro em JSON (`/data/factory-db.json`) estruturado com suporte a migração para Firebase Firestore.
- **Porta:** 3000 (com middleware `vite.middlewares` em desenvolvimento).

## 3. OS 14 AGENTES DO SISTEMA
1. **HERMES:** Coordenador central autônomo e orquestrador do pipeline.
2. **RADAR:** Varredura contínua de fontes abertas e APIs (Internet Archive, Wikimedia Commons, YouTube).
3. **VERIFICADOR:** Verificação de integridade, hash SHA-256 e detecção de conteúdo sintético/IA.
4. **AQUISICAO:** Download seguro e confinado de mídias autorizadas.
5. **CONTATO:** Gestão de solicitações de autorização comercial e protocolo antifraude/antispam (24h).
6. **ANALISTA:** Análise semântica e estrutural do conteúdo dos vídeos via Gemini.
7. **TRANSCRITOR:** Extração e alinhamento de legendas e falas.
8. **SELETOR:** Escolha inteligente dos melhores momentos para cortes verticais (Modo Mix Inteligente).
9. **EDITOR:** Execução de comandos FFmpeg para requadramento 9:16 e normalização de áudio (LUFS).
10. **NARRADOR:** Geração opcional de voz sintética quando aplicável.
11. **LEGENDADOR:** Queima de legendas sincronizadas em PT-BR na safe-zone vertical.
12. **REVISOR:** Inspeção de qualidade visual e conformidade editorial.
13. **EXPORTADOR:** Organização dos pacotes finais e miniaturas.
14. **ENTREGADOR:** Gestão da fila de aprovação e despacho para publicação (bloqueado sem OAuth e aprovação humana).

## 4. DIRETRIZES DE CONTEÚDO E FORMATO
- **Formato:** Vídeo vertical 9:16 (1080×1920).
- **Duração:** Aproximadamente 60 segundos (sem repetição artificial ou enchimento de cenas).
- **Áudio:** Áudio original preservado, sem webcam, com legendas em PT-BR para falas em inglês.
- **Conformidade de Direitos:** Separação entre direitos de gravação do autor (ex: CC BY 4.0), propriedade intelectual da Rockstar/Take-Two, trilha sonora e trava de monetização/publicação.
