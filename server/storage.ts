import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AgentLogEntry,
  AgentProfile,
  AuditEvidence,
  AutomationRuntimeState,
  ContactRecord,
  CutRecord,
  FactoryDatabaseState,
  HermesMessage,
  ProductionJob,
  PublicationQueueItem,
  RadarResult,
  RightsAuditStatus,
  StudioSettings,
  VideoAnalysis,
  VideoRecord,
} from '../src/types.ts';

export function resolveDataDir(): string {
  const override = process.env.FACTORY_DATA_DIR?.trim();
  return override ? path.resolve(override) : path.resolve(process.cwd(), 'data');
}

export const DATA_DIR = resolveDataDir();
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const OUTPUTS_DIR = path.join(DATA_DIR, 'outputs');
export const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
export const AUDIT_FRAMES_DIR = path.join(DATA_DIR, 'audit_frames');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const VOICE_DIR = path.join(DATA_DIR, 'voice');
export const DB_FILE = path.join(DATA_DIR, 'factory-db.json');

export function ensureDirectories() {
  for (const dir of [
    DATA_DIR,
    UPLOADS_DIR,
    OUTPUTS_DIR,
    THUMBS_DIR,
    AUDIT_FRAMES_DIR,
    TMP_DIR,
    VOICE_DIR,
  ]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // Ignore if filesystem forbids chmod
    }
  }
}

export function createDefaultAgents(): AgentProfile[] {
  return [
    {
      id: 'HERMES',
      name: 'ATHENA',
      role: 'Diretora Criativa e Coordenadora Central Autônoma',
      description:
        'Orquestra o pipeline completo, distribui tarefas entre agentes, gerencia memória compartilhada e propõe melhorias isoladas com aprovação humana.',
      systemInstruction:
        'Você é ATHENA, diretora criativa e coordenadora central do estúdio FÁBRICA DE CORTES GTA 6 DARK. Responda sempre em português brasileiro natural, acolhedor e profissional com voz de diretora. Nunca invente cortes, timestamps ou métricas fictícias. Coordene RADAR, ANALISTA, TRANSCRITOR, SELETOR, EDITOR, NARRADOR, LEGENDADOR, REVISOR, ENTREGADOR e EXPORTADOR no fluxo PROCURAR → ANALISAR → CORTAR → ENTREGAR.',
      model: 'gemini-3.5-flash',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'RADAR',
      name: 'RADAR',
      role: 'Monitor Contínuo Multi-Jogo & Live-Action (GTA 6, Wolverine, DS2, Phantom Blade Zero, Street Fighter)',
      description:
        'Monitora continuamente transmissões, tendências e picos de engajamento exclusivamente para GTA 6, Marvel\'s Wolverine, Death Stranding 2, Phantom Blade Zero e o live-action de Street Fighter, automatizando a captura de insights para roteiros sem incluir jogos antigos ou não listados.',
      systemInstruction:
        'Monitore continuamente transmissões, tendências, momentos de alta relevância e picos de engajamento para automatizar a captura de insights e roteiros. RESTRIÇÃO ESTRITA: monitore exclusivamente GTA 6, Marvel\'s Wolverine, Death Stranding 2, Phantom Blade Zero e o live-action de Street Fighter. NUNCA inclua jogos antigos ou títulos não listados. Nunca invente metadados e nunca contorne DRM.',
      model: 'open-repos+youtube-api',
      status: 'idle',
      version: '1.2.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'VERIFICADOR',
      name: 'VERIFICADOR',
      role: 'Validador Jurídico e Documental de Licenças Abertas',
      description:
        'Audita metadados oficiais de licença (CC BY, CC BY-SA, CC0, Domínio Público), rejeita ND/NC ou alegações sem prova e gera registro criptográfico SHA-256.',
      systemInstruction:
        'Valide estritamente licenças via APIs oficiais permitidas. Rejeite ND (sem derivação), NC sem permissão, alegações informais ("No Copyright") e falhas de proveniência.',
      model: 'deterministic-license-verifier',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'AQUISICAO',
      name: 'AQUISICAO',
      role: 'Conector Seguro de Download Legal de Fontes Verificadas',
      description:
        'Baixa automaticamente exclusivamente mídias de fontes rights_verified com licença aberta validada, verificando cota de disco, assinatura binária e ffprobe.',
      systemInstruction:
        'Baixe exclusivamente URLs HTTPS em hosts abertos autorizados com rights_verified e prova SHA-256 ativa. Nunca contorne DRM ou baixe streams sem licença comprovada.',
      model: 'https-verified-connector',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'CONTATO',
      name: 'CONTATO',
      role: 'Agente de Licenciamento e Contato com Criadores',
      description:
        'Localiza canais oficiais de criadores, prepara solicitações personalizadas de autorização e interpreta respostas recebidas sem gerar spam.',
      systemInstruction:
        'Conduza solicitações personalizadas e profissionais de autorização comercial para gameplay de GTA 6. Registre todas as tentativas e respostas com fidelidade. Nunca invente permissões e nunca considere silêncio como autorização.',
      model: 'gemini-3.5-flash',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'ANALISTA',
      name: 'ANALISTA',
      role: 'Analista Audiovisual & Uso Aceitável (Fair Use)',
      description:
        'Assiste ao vídeo fonte com Gemini multimodal, valida enquadramento em uso aceitável para comentário ou reação evitando republicação integral sem autorização e detecta picos de tensão e relevância.',
      systemInstruction:
        'Analise o vídeo fonte frame a frame para garantir que o trecho selecionado se enquadre estritamente em uso aceitável para comentários ou reação, evitando republicação integral sem autorização expressa do criador. Registre timestamps exatos dentro da duração real do vídeo e avalie tensão e relevância. Nunca invente acontecimentos.',
      model: 'gemini-4-hydrogen',
      status: 'idle',
      version: '1.1.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'TRANSCRITOR',
      name: 'TRANSCRITOR',
      role: 'Reconhecimento de Falas e Diálogos',
      description:
        'Extrai falas reais do áudio do gameplay com timestamps para legendagem e verificação anti-duplicação.',
      systemInstruction:
        'Transcreva com fidelidade todas as falas audíveis do vídeo ou áudio extraído, preservando termos do jogo e registrando início e fim em segundos.',
      model: 'gemini-4-hydrogen',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'SELETOR',
      name: 'SELETOR',
      role: 'Curador de Clipes Independentes',
      description:
        'Seleciona os 3 melhores trechos independentes sem sobreposição temporal nem corte abrupto de falas importantes.',
      systemInstruction:
        'Selecione no mínimo 3 momentos independentes e não sobrepostos quando a duração permitir, garantindo início e fim limpos sem cortar diálogos essenciais.',
      model: 'gemini-4-hydrogen',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'EDITOR',
      name: 'EDITOR',
      role: 'Polimento FFmpeg 9:16, Zoom Dinâmico & Trilha Rítmica',
      description:
        'Executa cortes rápidos via FFmpeg para formato vertical 9:16 (1080x1920), aplica zooms dinâmicos em momentos de tensão e mixa trilhas rítmicas intensas (phonk/eletrônica).',
      systemInstruction:
        'Execute cortes rápidos e dinâmicos via FFmpeg 9:16 (1080x1920) com zooms dinâmicos nos momentos de tensão, preservando nitidez, sincronia de voz IA e trilha rítmica intensa de fundo livre de direitos.',
      model: 'ffmpeg-4.4',
      status: 'idle',
      version: '1.1.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'NARRADOR',
      name: 'NARRADOR',
      role: 'Narração por Voz de IA Consistente (PT-BR)',
      description:
        'Gera roteiro de comentário/reação e síntese de voz por IA em PT-BR como diretriz padrão da edição, garantindo consistência editorial e proteção contra interrupções por direitos autorais.',
      systemInstruction:
        'DIRETRIZ OBRIGATÓRIA DE EDIÇÃO: Utilize narração por voz de IA em português brasileiro em cada corte como camada transformativa de comentário/reação, mantendo padrão consistente e evitando dúvidas ou retenções de direitos autorais.',
      model: 'gemini-3.8-flash-lite-tts',
      status: 'idle',
      version: '1.1.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'LEGENDADOR',
      name: 'LEGENDADOR',
      role: 'Legendas Coloridas & Destacadas (PT-BR)',
      description:
        'Converte falas, reações e ganchos em legendas coloridas e destacadas de alto contraste (.ass / .srt) para manter o foco visual em 9:16.',
      systemInstruction:
        'Produza legendas em português brasileiro divididas em blocos curtos, coloridos e destacados para manter foco visual máximo e retenção.',
      model: 'gemini-4-hydrogen',
      status: 'idle',
      version: '1.1.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'REVISOR',
      name: 'REVISOR',
      role: 'Auditoria de Qualidade e Anti-Duplicação',
      description:
        'Compara timestamps, transcrições e assinaturas visuais contra todo o histórico aprovado antes de liberar qualquer vídeo.',
      systemInstruction:
        'Verifique integridade do MP4, sincronia, legibilidade das legendas e execute comparação anti-duplicação contra o histórico aprovado. Rejeite qualquer repetição.',
      model: 'deterministic+gemini-4-hydrogen',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'EXPORTADOR',
      name: 'EXPORTADOR',
      role: 'Empacotamento e Entrega Final',
      description:
        'Valida tamanho não-nulo, streams de vídeo/áudio via ffprobe e disponibiliza MP4 e SRT apenas após aprovação humana.',
      systemInstruction:
        'Valide o arquivo final via ffprobe, nunca entregue arquivos vazios e aguarde aprovação humana explícita para liberação final.',
      model: 'ffprobe-verifier',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'ENTREGADOR',
      name: 'ENTREGADOR',
      role: 'Disponibilização de Prévia e Downloads dos 3 Shorts',
      description:
        'Verifica os três MP4 9:16 gerados pelo EDITOR/REVISOR, disponibiliza pré-visualização imediata e gera links de download MP4 individuais.',
      systemInstruction:
        'Só libere a entrega após verificar existência, resolução 1080x1920, áudio sincronizado e tamanho válido dos MP4 produzidos.',
      model: 'express-media-delivery',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
  ];
}

export function createDefaultAutomationState(): AutomationRuntimeState {
  return {
    mode: 'stopped',
    pauseReason: null,
    blockedReason: null,
    consecutiveFailures: 0,
    maxConsecutiveFailures: 3,
    pollIntervalMs: 60000,
    lastTickAt: null,
    nextTickAt: null,
    lastRadarScanAt: null,
    lastAcquisitionAt: null,
    lastDiscoverySummary: null,
    activeJobId: null,
    activeVideoId: null,
    totalCycles: 0,
    totalSourcesAcquired: 0,
    totalJobsCompleted: 0,
    totalJobsFailed: 0,
    lastCycleSummary: null,
    startedAt: null,
    stoppedAt: null,
  };
}

export function createDefaultSettings(): StudioSettings {
  return {
    maxTimestampOverlap: 0.2,
    maxTranscriptSimilarity: 0.65,
    maxSceneSimilarity: 0.85,
    defaultNarratorVoice: 'Kore',
    subtitleFontSize: 62,
    autoRunReview: true,
    autonomousPipeline24h: false,
    targetShortDurationSec: 60,
    productionStrategy: 'mix_inteligente',
    alwaysUseAiNarration: true,
    defaultSoundtrackMood: 'phonk_intense',
    virtualMemoryAuthorized: true,
    studioTimezone: 'America/Sao_Paulo',
    firebaseConfig: {
      enabled: false,
      projectId: '',
      storageBucket: '',
      firestoreCollections: {
        videos: 'dark_factory_videos',
        analyses: 'dark_factory_analyses',
        cuts: 'dark_factory_cuts',
        agents: 'dark_factory_agents',
        agentLogs: 'dark_factory_agent_logs',
      },
    },
  };
}

function createInitialHermesMessages(): HermesMessage[] {
  return [
    {
      id: crypto.randomUUID(),
      role: 'hermes',
      timestamp: new Date().toISOString(),
      text: 'Painel FÁBRICA DE CORTES GTA 6 DARK operacional. Envie um vídeo de gameplay autorizado, fale pelo microfone ou anexe uma imagem de cena para iniciarmos a análise multimodal e a produção de cortes verticais 9:16 reais.',
      inputModality: 'text',
      suggestedActions: [
        {
          id: 'act-upload',
          label: 'Enviar vídeo de gameplay',
          actionType: 'navigate',
          targetView: 'upload',
        },
        {
          id: 'act-agents',
          label: 'Inspecionar equipe de agentes',
          actionType: 'navigate',
          targetView: 'agents',
        },
        {
          id: 'act-history',
          label: 'Consultar histórico anti-duplicação',
          actionType: 'navigate',
          targetView: 'history',
        },
      ],
    },
  ];
}

/**
 * Firebase-Ready Repository Interface.
 * Currently backed by atomic LocalJsonStore (zero paid services activated),
 * with schema mapping prepared for drop-in Firestore + Cloud Storage adapter.
 */
export class FactoryStorage {
  private state: FactoryDatabaseState;

  constructor() {
    ensureDirectories();
    this.state = this.load();
  }

  private load(): FactoryDatabaseState {
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<FactoryDatabaseState>;
        const defaultAgents = createDefaultAgents();
        const existingAgents = Array.isArray(parsed.agents) ? parsed.agents : [];
        const mergedAgents = [
          ...defaultAgents.map((def) => {
            const found = existingAgents.find((a) => a.id === def.id);
            if (!found) return def;
            const fixedModel =
              found.model === 'gemini-3.5-transcribe' || found.model === 'gemini-3.8-flash-lite-tts'
                ? def.model
                : found.model;
            const fixedInstruction =
              def.id === 'HERMES'
                ? def.systemInstruction
                : typeof found.systemInstruction === 'string'
                  ? found.systemInstruction.replace(/GTA 6 DARK FACTORY/g, 'FÁBRICA DE CORTES GTA 6 DARK')
                  : found.systemInstruction;
            return {
              ...found,
              name: def.id === 'HERMES' ? 'ATHENA' : found.name,
              role: def.id === 'HERMES' ? def.role : found.role,
              status: found.status === 'active' || found.status === 'testing' ? 'idle' : found.status,
              model: fixedModel,
              systemInstruction: fixedInstruction,
            };
          }),
          ...existingAgents.filter((a) => !defaultAgents.some((d) => d.id === a.id)),
        ];
        const migratedMessages =
          Array.isArray(parsed.hermesMessages) && parsed.hermesMessages.length > 0
            ? parsed.hermesMessages.map((m) => ({
                ...m,
                text:
                  typeof m.text === 'string'
                    ? m.text.replace(/GTA 6 DARK FACTORY|GTA Dark Factory/g, 'FÁBRICA DE CORTES GTA 6 DARK')
                    : m.text,
              }))
            : createInitialHermesMessages();
        const rawQueue = Array.isArray(parsed.productionQueue) ? parsed.productionQueue : [];
        const normalizedQueue: ProductionJob[] = rawQueue.map((j) =>
          j.status === 'analyzing' || j.status === 'rendering'
            ? {
                ...j,
                status: 'queued',
                stage: 'REENFILEIRADO_APOS_REINICIO',
                updatedAt: new Date().toISOString(),
              }
            : j
        );
        const rawAutomation = {
          ...createDefaultAutomationState(),
          ...(parsed.automationState ?? {}),
          activeJobId: null,
          activeVideoId: null,
        };
        return {
          videos: Array.isArray(parsed.videos) ? parsed.videos : [],
          analyses: Array.isArray(parsed.analyses) ? parsed.analyses : [],
          cuts: Array.isArray(parsed.cuts) ? parsed.cuts : [],
          radarResults: Array.isArray(parsed.radarResults) ? parsed.radarResults : [],
          agents: mergedAgents,
          agentLogs: Array.isArray(parsed.agentLogs) ? parsed.agentLogs : [],
          hermesMessages: migratedMessages,
          productionQueue: normalizedQueue,
          publicationQueue: Array.isArray(parsed.publicationQueue) ? parsed.publicationQueue : [],
          automationState: rawAutomation,
          settings: { ...createDefaultSettings(), ...(parsed.settings ?? {}) },
        };
      } catch {
        // Backup corrupt DB before initializing clean state
        try {
          const backupCorrupt = path.join(DATA_DIR, `factory-db.corrupt.${Date.now()}.json`);
          fs.copyFileSync(DB_FILE, backupCorrupt);
        } catch {
          // Ignore backup error
        }
      }
    }
    const fresh: FactoryDatabaseState = {
      videos: [],
      analyses: [],
      cuts: [],
      radarResults: [],
      agents: createDefaultAgents(),
      agentLogs: [],
      hermesMessages: createInitialHermesMessages(),
      productionQueue: [],
      publicationQueue: [],
      automationState: createDefaultAutomationState(),
      settings: createDefaultSettings(),
    };
    this.persist(fresh);
    return fresh;
  }

  private persist(nextState?: FactoryDatabaseState) {
    if (nextState) {
      this.state = nextState;
    }
    ensureDirectories();
    const tmpPath = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, DB_FILE);
    try {
      fs.chmodSync(DB_FILE, 0o600);
    } catch {
      // Ignore on unsupported filesystems
    }
  }

  getState(): FactoryDatabaseState {
    return this.state;
  }

  // Videos
  addVideo(video: VideoRecord) {
    this.state.videos.unshift(video);
    this.persist();
  }

  updateVideo(videoId: string, patch: Partial<VideoRecord>): VideoRecord | null {
    const idx = this.state.videos.findIndex((v) => v.id === videoId);
    if (idx === -1) return null;
    this.state.videos[idx] = { ...this.state.videos[idx], ...patch };
    this.persist();
    return this.state.videos[idx];
  }

  getVideo(videoId: string): VideoRecord | undefined {
    return this.state.videos.find((v) => v.id === videoId);
  }

  // Analyses
  saveAnalysis(analysis: VideoAnalysis) {
    const idx = this.state.analyses.findIndex((a) => a.videoId === analysis.videoId);
    if (idx >= 0) {
      this.state.analyses[idx] = analysis;
    } else {
      this.state.analyses.unshift(analysis);
    }
    this.persist();
  }

  getAnalysisByVideo(videoId: string): VideoAnalysis | undefined {
    return this.state.analyses.find((a) => a.videoId === videoId);
  }

  // Cuts
  addCut(cut: CutRecord) {
    this.state.cuts.unshift(cut);
    this.persist();
  }

  updateCut(cutId: string, patch: Partial<CutRecord>): CutRecord | null {
    const idx = this.state.cuts.findIndex((c) => c.id === cutId);
    if (idx === -1) return null;
    this.state.cuts[idx] = { ...this.state.cuts[idx], ...patch };
    this.persist();
    return this.state.cuts[idx];
  }

  getCut(cutId: string): CutRecord | undefined {
    return this.state.cuts.find((c) => c.id === cutId);
  }

  deleteCut(cutId: string): boolean {
    const before = this.state.cuts.length;
    this.state.cuts = this.state.cuts.filter((c) => c.id !== cutId);
    if (this.state.cuts.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  // Agents & Logs
  getAgent(agentId: string): AgentProfile | undefined {
    const q = agentId.trim().toUpperCase();
    return this.state.agents.find(
      (a) => a.id.toUpperCase() === q || a.name.toUpperCase() === q || (q === 'ATHENA' && a.id === 'HERMES')
    );
  }

  upsertAgent(agent: AgentProfile) {
    const idx = this.state.agents.findIndex((a) => a.id === agent.id);
    if (idx >= 0) {
      this.state.agents[idx] = agent;
    } else {
      this.state.agents.push(agent);
    }
    this.persist();
  }

  recordAgentRun(
    agentId: string,
    taskId: string,
    summary: string,
    latencyMs: number,
    success: boolean,
    data?: Record<string, unknown>
  ) {
    const agent = this.getAgent(agentId);
    if (!agent) return;
    const totalDone = agent.metrics.tasksCompleted + agent.metrics.tasksFailed;
    const newAvg =
      totalDone === 0
        ? latencyMs
        : Math.round((agent.metrics.avgLatencyMs * totalDone + latencyMs) / (totalDone + 1));

    agent.status = success ? 'idle' : 'error';
    agent.metrics = {
      tasksCompleted: agent.metrics.tasksCompleted + (success ? 1 : 0),
      tasksFailed: agent.metrics.tasksFailed + (success ? 0 : 1),
      avgLatencyMs: newAvg,
      lastRunAt: new Date().toISOString(),
    };
    agent.workingMemory.unshift({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      taskId,
      summary,
      data,
    });
    agent.workingMemory = agent.workingMemory.slice(0, 25);
    this.persist();
  }

  setAgentStatus(agentId: string, status: AgentProfile['status']) {
    const agent = this.getAgent(agentId);
    if (!agent) return;
    agent.status = status;
    this.persist();
  }

  addAgentLog(entry: Omit<AgentLogEntry, 'id' | 'timestamp'>) {
    this.state.agentLogs.unshift({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...entry,
    });
    this.state.agentLogs = this.state.agentLogs.slice(0, 150);
    this.persist();
  }

  // Hermes messages
  addHermesMessage(msg: Omit<HermesMessage, 'id' | 'timestamp'>): HermesMessage {
    const full: HermesMessage = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...msg,
    };
    this.state.hermesMessages.push(full);
    this.state.hermesMessages = this.state.hermesMessages.slice(-80);
    this.persist();
    return full;
  }

  clearHermesMessages() {
    this.state.hermesMessages = createInitialHermesMessages();
    try {
      if (fs.existsSync(VOICE_DIR)) {
        for (const f of fs.readdirSync(VOICE_DIR)) {
          const p = path.join(VOICE_DIR, f);
          if (fs.statSync(p).isFile()) {
            fs.unlinkSync(p);
          }
        }
      }
    } catch {
      // Best-effort cleanup
    }
    this.persist();
  }

  // Radar Results (deduplicated by YouTube videoId, preserving audit evidence and contacted history)
  saveRadarResults(incoming: RadarResult[]): RadarResult[] {
    const existingMap = new Map<string, RadarResult>();
    for (const prev of this.state.radarResults) {
      existingMap.set(prev.id, prev);
    }
    const byId = new Map<string, RadarResult>();
    for (const r of incoming) {
      const prev = existingMap.get(r.id);
      if (prev) {
        byId.set(r.id, {
          ...r,
          rightsAuditStatus: prev.rightsAuditStatus ?? 'pending_review',
          contactRecord: prev.contactRecord ?? null,
          auditEvidence: prev.auditEvidence ?? [],
          acquisitionStatus: prev.acquisitionStatus ?? r.acquisitionStatus,
          acquiredVideoId: prev.acquiredVideoId ?? r.acquiredVideoId,
          acquisitionError: prev.acquisitionError ?? r.acquisitionError,
        });
      } else {
        byId.set(r.id, {
          ...r,
          rightsAuditStatus: r.rightsAuditStatus ?? 'pending_review',
          contactRecord: r.contactRecord ?? null,
          auditEvidence: r.auditEvidence ?? [],
        });
      }
    }
    for (const prev of this.state.radarResults) {
      if (!byId.has(prev.id)) {
        byId.set(prev.id, prev);
      }
    }
    const all = Array.from(byId.values());
    // Never evict sources that have been audited, contacted, or explicitly decided
    const preserved = all.filter(
      (r) =>
        (r.rightsAuditStatus && r.rightsAuditStatus !== 'pending_review') ||
        Boolean(r.contactRecord) ||
        (r.auditEvidence && r.auditEvidence.length > 0)
    );
    const pendingOnly = all
      .filter((r) => !preserved.includes(r))
      .slice(0, 60);
    this.state.radarResults = [...preserved.slice(0, 200), ...pendingOnly];
    this.persist();
    return incoming;
  }

  findRecentContactForChannelOrRecipient(channelTitle: string, recipient: string): ContactRecord | null {
    const normChannel = channelTitle.trim().toLowerCase();
    const normRecipient = recipient.trim().toLowerCase();
    const now = Date.now();
    for (const item of this.state.radarResults) {
      const c = item.contactRecord;
      if (!c || !c.sentAt) continue;
      const isSent = c.status === 'sent';
      const isActiveReservation = c.reservationState === 'reserved';
      if (!isSent && !isActiveReservation) continue;
      const ageHours = (now - new Date(c.sentAt).getTime()) / (1000 * 60 * 60);
      if (ageHours >= 24) continue;
      if (
        item.channelTitle.trim().toLowerCase() === normChannel ||
        c.recipient.trim().toLowerCase() === normRecipient
      ) {
        return c;
      }
    }
    return null;
  }

  getRadarSource(id: string): RadarResult | undefined {
    return this.state.radarResults.find((r) => r.id === id);
  }

  updateRadarSource(id: string, patch: Partial<RadarResult>): RadarResult | undefined {
    const idx = this.state.radarResults.findIndex((r) => r.id === id);
    if (idx === -1) return undefined;
    const current = this.state.radarResults[idx];
    const updated: RadarResult = {
      ...current,
      ...patch,
      auditEvidence: patch.auditEvidence ?? current.auditEvidence ?? [],
    };
    this.state.radarResults[idx] = updated;
    this.persist();
    return updated;
  }

  addAuditEvidence(
    sourceId: string,
    evidence: Omit<AuditEvidence, 'id' | 'timestamp'>
  ): RadarResult | undefined {
    const source = this.getRadarSource(sourceId);
    if (!source) return undefined;
    const fullEvidence: AuditEvidence = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...evidence,
    };
    const evidenceList = [...(source.auditEvidence ?? []), fullEvidence];
    return this.updateRadarSource(sourceId, {
      auditEvidence: evidenceList,
      rightsAuditStatus: evidence.decision,
    });
  }

  updateContactRecord(sourceId: string, contact: ContactRecord): RadarResult | undefined {
    return this.updateRadarSource(sourceId, {
      contactRecord: contact,
    });
  }

  getRadarSourcesByStatus(status: RightsAuditStatus): RadarResult[] {
    return this.state.radarResults.filter((r) => r.rightsAuditStatus === status);
  }

  // Settings
  updateSettings(patch: Partial<StudioSettings>): StudioSettings {
    this.state.settings = {
      ...this.state.settings,
      ...patch,
      firebaseConfig: {
        ...this.state.settings.firebaseConfig,
        ...(patch.firebaseConfig ?? {}),
      },
    };
    this.persist();
    return this.state.settings;
  }

  getMaxStorageBytes(): number {
    const fromSettings = this.state.settings.maxStorageBytes;
    if (typeof fromSettings === 'number' && Number.isFinite(fromSettings) && fromSettings >= 1024 * 1024) {
      return fromSettings;
    }
    const fromEnv = Number(process.env.MAX_STORAGE_BYTES);
    if (Number.isFinite(fromEnv) && fromEnv >= 1024 * 1024) {
      return fromEnv;
    }
    return 2 * 1024 * 1024 * 1024; // 2 GiB
  }

  getDiskUsageBytes(): number {
    let total = 0;
    for (const dir of [UPLOADS_DIR, OUTPUTS_DIR, THUMBS_DIR]) {
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir)) {
        const stat = fs.statSync(path.join(dir, file));
        if (stat.isFile()) total += stat.size;
      }
    }
    return total;
  }

  // Automation State
  getAutomationState(): AutomationRuntimeState {
    return this.state.automationState;
  }

  updateAutomationState(patch: Partial<AutomationRuntimeState>): AutomationRuntimeState {
    this.state.automationState = {
      ...this.state.automationState,
      ...patch,
    };
    this.persist();
    return this.state.automationState;
  }

  // Production Queue
  getProductionQueue(): ProductionJob[] {
    return this.state.productionQueue;
  }

  getProductionJob(jobId: string): ProductionJob | undefined {
    return this.state.productionQueue.find((j) => j.id === jobId);
  }

  upsertProductionJob(job: ProductionJob): ProductionJob {
    const idx = this.state.productionQueue.findIndex((j) => j.id === job.id);
    if (idx >= 0) {
      this.state.productionQueue[idx] = job;
    } else {
      this.state.productionQueue.unshift(job);
    }
    this.state.productionQueue = this.state.productionQueue.slice(0, 120);
    this.persist();
    return job;
  }

  updateProductionJob(jobId: string, patch: Partial<ProductionJob>): ProductionJob | null {
    const idx = this.state.productionQueue.findIndex((j) => j.id === jobId);
    if (idx === -1) return null;
    this.state.productionQueue[idx] = {
      ...this.state.productionQueue[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.state.productionQueue[idx];
  }

  deleteProductionJob(jobId: string): boolean {
    const before = this.state.productionQueue.length;
    this.state.productionQueue = this.state.productionQueue.filter((j) => j.id !== jobId);
    if (this.state.productionQueue.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  // YouTube Shorts Publication Queue
  getPublicationQueue(): PublicationQueueItem[] {
    return this.state.publicationQueue;
  }

  getPublicationItem(id: string): PublicationQueueItem | undefined {
    return this.state.publicationQueue.find((p) => p.id === id);
  }

  getPublicationByCutId(cutId: string): PublicationQueueItem | undefined {
    return this.state.publicationQueue.find((p) => p.cutId === cutId);
  }

  upsertPublicationItem(item: PublicationQueueItem): PublicationQueueItem {
    const idx = this.state.publicationQueue.findIndex(
      (p) => p.id === item.id || p.cutId === item.cutId
    );
    if (idx >= 0) {
      this.state.publicationQueue[idx] = item;
    } else {
      this.state.publicationQueue.unshift(item);
    }
    this.state.publicationQueue = this.state.publicationQueue.slice(0, 200);
    this.persist();
    return item;
  }

  updatePublicationItem(
    id: string,
    patch: Partial<PublicationQueueItem>
  ): PublicationQueueItem | null {
    const idx = this.state.publicationQueue.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    this.state.publicationQueue[idx] = {
      ...this.state.publicationQueue[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.state.publicationQueue[idx];
  }

  deletePublicationByCutId(cutId: string): boolean {
    const before = this.state.publicationQueue.length;
    this.state.publicationQueue = this.state.publicationQueue.filter((p) => p.cutId !== cutId);
    if (this.state.publicationQueue.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }
}

export const storage = new FactoryStorage();
