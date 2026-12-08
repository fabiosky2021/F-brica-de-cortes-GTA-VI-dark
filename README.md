# 🎬 FÁBRICA DE CORTES GTA 6 DARK · Autonomous AI Video Production Studio

> **Plataforma autônoma de inteligência artificial multi-agente** para monitoramento contínuo de tendências, auditoria documental de direitos autorais e produção automatizada de **Shorts verticais 9:16 de alta conversão** (focados em *GTA 6*, *Marvel's Wolverine*, *Death Stranding 2*, *Phantom Blade Zero* e *Street Fighter (Live-Action)*).

---

## 🚀 O Problema & A Solução

Criar vídeos verticais virais para Shorts, Reels e TikTok exige monitoramento constante de transmissões, análise exata de picos de tensão e ritmo, edição precisa em formato vertical (9:16), legendas coloridas e dinâmicas, narração por voz de IA e estrita conformidade com diretrizes de direitos autorais (*fair use*) e monetização.

O **Fábrica de Cortes GTA 6 Dark** resolve esse desafio ao implementar um **Orquestrador Central autônomo (ATHENA)** acompanhado de uma equipe especializada de **14 agentes de IA especializados**, operando em um ciclo contínuo 24h com segurança garantida por isolamento em sandbox, verificação anti-duplicação de cortes e respeito absoluto a limites estritos de hardware (`MAX_CONCURRENT_FFMPEG_JOBS=1`).

---

## 🤖 Como a IA e os Agentes Funcionam

O sistema combina modelos avançados da API Gemini com ferramentas locais em Node.js e FFmpeg:

1. **ATHENA (Coordenadora Central):** Coordena toda a esteira por texto ou **Voz ao Vivo em Tempo Real** (com interrupção natural e suporte a tool calling encadeado).
2. **RADAR & VERIFICADOR:** Monitoram repositórios abertos e canais autorizados, garantindo que apenas conteúdos com licença aberta verificada (*Creative Commons* ou contratos diretos) entrem na fila.
3. **ANALISTA & TRANSCRITOR:** Realizam transcrição fiel em Português Brasileiro e detectam momentos de alta tensão (pontos de ebulição, perseguições e revelações).
4. **SELETOR & EDITOR (FFmpeg):** Selecionam trechos independentes (45–60s), aplicando zoom dinâmico de tensão nos picos e enquadramento vertical 9:16 perfeito.
5. **NARRADOR, LEGENDADOR & REVISOR:** Sintetizam narração em áudio natural (WAV), geram legendas ASS destacadas e avaliam conformidade de monetização antes de encaminhar para a Fila de Publicação.

---

## ✨ Funcionalidades Principais

- **Voz ao Vivo Bidirecional em Tempo Real:** Converse por áudio com a ATHENA com interrupção instantânea (*barge-in*).
- **Orquestração 100% Autônoma:** Comande por voz ou texto ("fazer tudo sozinha", "rodar o fluxo completo", "cuidar da fábrica") para executar a esteira de ponta a ponta sem perguntas intermediárias.
- **Memória Virtual Diária:** Consulta em tempo real a hora exata do estúdio, eventos realizados no dia, destaques de fontes e estado de staging dos agentes.
- **Autorecuperação e Refinamento em Sandbox:** Teste comparativo A/B de instruções de agentes em ambiente isolado antes de promover para a produção.
- **Gestão Automática de Armazenamento:** Limpeza inteligente de arquivos temporários e órfãos com retomada automática da fábrica em caso de bloqueio de cota.
- **Segurança Robusta:** Proteção contra path traversal, validação estrita de assinaturas de arquivos (*magic bytes*) e barreiras estritas contra reuploads integrais sem valor transformativo.

---

## 📦 Instruções de Instalação

### Pré-requisitos
- Node.js (versão 18 ou superior)
- FFmpeg instalado no sistema (com suporte a bibliotecas de vídeo e áudio)
- Chave da API Gemini (`GEMINI_API_KEY`)

### Passo a Passo

1. **Clone o repositório:**
   ```bash
   git clone https://github.com/seu-usuario/fabrica-de-cortes-gta-6-dark.git
   cd fabrica-de-cortes-gta-6-dark
   ```

2. **Instale as dependências:**
   ```bash
   npm install
   ```

3. **Configure as variáveis de ambiente:**
   Crie um arquivo `.env` na raiz do projeto (baseado em `.env.example`):
   ```env
   GEMINI_API_KEY=sua_chave_gemini_aqui
   ADMIN_PASSCODE=sua_senha_administrativa
   SESSION_SECRET=sua_chave_secreta_de_sessao
   MAX_CONCURRENT_FFMPEG_JOBS=1
   ```

4. **Execute o projeto em modo de desenvolvimento:**
   ```bash
   npm run dev
   ```

5. **Acesse no navegador:**
   `http://localhost:3000`

---

## 📸 Demonstração do Sistema em Ação

*(Insira abaixo os GIFs ou capturas de tela demonstrando o painel da Fábrica, o Chat com a ATHENA e a Estação de Voz ao Vivo)*

| Painel de Controle da Fábrica | Chat Multimodal com ATHENA |
| :---------------------------: | :------------------------: |
| ![Demonstração do Painel](path/to/placeholder-dashboard.gif) | ![Demonstração do Chat](path/to/placeholder-chat.gif) |

| Estação de Voz ao Vivo (Live Voice) | Central de Agentes & Sandbox |
| :---------------------------------: | :--------------------------: |
| ![Demonstração de Voz](path/to/placeholder-voice.gif) | ![Central de Agentes](path/to/placeholder-agents.gif) |

---

## 🛠️ Instruções para Desenvolvedores e IAs (AI Studio / LLMs)

Ao interagir com este código-base ou planejar expansões:
- **Respeite sempre o limite de concorrência do FFmpeg:** Mantenha `MAX_CONCURRENT_FFMPEG_JOBS=1` para evitar estouro de memória em servidores leves.
- **Preserve as travas de direitos autorais:** Nenhuma mídia comercial protegida por DRM ou sem licença aberta verificada pode ser enfileirada para corte automático sem autorização explícita registrada em `ContactRecord` ou upload direto do operador.
- **Siga a arquitetura modular:** As rotas principais ficam em `server.ts`, a persistência atômica em `server/storage.ts`, e a orquestração autônoma em `server/athenaOrchestration.ts`.
