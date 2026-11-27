import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AgentLogEntry,
  AgentProfile,
  AuditEvidence,
  ContactRecord,
  CutRecord,
  FactoryDatabaseState,
  HermesMessage,
  RadarResult,
  RightsAuditStatus,
  StudioSettings,
  VideoAnalysis,
  VideoRecord,
} from '../src/types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const OUTPUTS_DIR = path.join(DATA_DIR, 'outputs');
export const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const DB_FILE = path.join(DATA_DIR, 'factory-db.json');

export function ensureDirectories() {
  for (const dir of [DATA_DIR, UPLOADS_DIR, OUTPUTS_DIR, THUMBS_DIR, TMP_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function createDefaultAgents(): AgentProfile[] {
  return [
    {
      id: 'HERMES',
      name: 'HERMES',
      role: 'Coordenador Central Autônomo',
      description:
        'Orquestra o pipeline completo, distribui tarefas entre agentes, gerencia memória compartilhada e propõe melhorias isoladas com aprovação humana.',
      systemInstruction:
        'Você é HERMES, diretor técnico e coordenador central do estúdio FÁBRICA DE CORTES GTA 6 DARK. Responda sempre em português brasileiro técnico e direto. Nunca invente cortes, timestamps ou métricas fictícias. Coordene RADAR, ANALISTA, TRANSCRITOR, SELETOR, EDITOR, NARRADOR, LEGENDADOR, REVISOR, ENTREGADOR e EXPORTADOR no fluxo PROCURAR → ANALISAR → CORTAR → ENTREGAR.',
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
      role: 'Pesquisador de Lives e Gameplays (YouTube Data API v3)',
      description:
        'Pesquisa lives e gameplays de GTA 6 via YouTube Data API v3, exibe metadados reais, evita duplicados e orienta sobre autorização de mídia.',
      systemInstruction:
        'Pesquise exclusivamente via YouTube Data API v3. Nunca invente links ou metadados e nunca contorne DRM; quando não houver mídia autorizada, oriente o upload manual.',
      model: 'youtube-data-api-v3',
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
      role: 'Analista Visual e Sonoro de Gameplay',
      description:
        'Assiste ao vídeo real com Gemini multimodal, detectando ações, diálogos, descobertas e momentos engraçados com timestamps exatos.',
      systemInstruction:
        'Analise exclusivamente o conteúdo visual e sonoro real do vídeo enviado. Registre timestamps exatos dentro da duração real do vídeo. Nunca invente acontecimentos.',
      model: 'gemini-4-hydrogen',
      status: 'idle',
      version: '1.0.0',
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
      role: 'Processamento Real FFmpeg 9:16',
      description:
        'Executa cortes precisos via FFmpeg para formato vertical 9:16 (1080x1920), preservando áudio original sem desfoque artificial.',
      systemInstruction:
        'Execute cortes reais via FFmpeg com enquadramento nítido 9:16 (crop limpo sem blur artificial), preservando sincronia de áudio e vídeo.',
      model: 'ffmpeg-4.4',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'NARRADOR',
      name: 'NARRADOR',
      role: 'Narração Opcional em Português Brasileiro',
      description:
        'Gera roteiro curto de contexto e síntese de voz natural em PT-BR quando habilitado pelo operador.',
      systemInstruction:
        'Crie narrações curtas, naturais e envolventes em português brasileiro que complementem a cena sem encobrir diálogos essenciais.',
      model: 'tts-opcional',
      status: 'idle',
      version: '1.0.0',
      isCustom: false,
      workingMemory: [],
      metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
      stagingUpgrade: null,
    },
    {
      id: 'LEGENDADOR',
      name: 'LEGENDADOR',
      role: 'Sincronizador de Legendas PT-BR',
      description:
        'Converte falas e ganchos em segmentos curtos legíveis (.ass / .srt) sincronizados ao corte vertical.',
      systemInstruction:
        'Produza legendas em português brasileiro divididas em blocos curtos de fácil leitura, sincronizadas com precisão ao áudio do corte.',
      model: 'gemini-4-hydrogen',
      status: 'idle',
      version: '1.0.0',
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

export function createDefaultSettings(): StudioSettings {
  return {
    maxTimestampOverlap: 0.2,
    maxTranscriptSimilarity: 0.65,
    maxSceneSimilarity: 0.85,
    defaultNarratorVoice: 'Kore',
    subtitleFontSize: 54,
    autoRunReview: true,
    autonomousPipeline24h: false,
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
              typeof found.systemInstruction === 'string'
                ? found.systemInstruction.replace(/GTA 6 DARK FACTORY/g, 'FÁBRICA DE CORTES GTA 6 DARK')
                : found.systemInstruction;
            return { ...found, model: fixedModel, systemInstruction: fixedInstruction };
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
        return {
          videos: Array.isArray(parsed.videos) ? parsed.videos : [],
          analyses: Array.isArray(parsed.analyses) ? parsed.analyses : [],
          cuts: Array.isArray(parsed.cuts) ? parsed.cuts : [],
          radarResults: Array.isArray(parsed.radarResults) ? parsed.radarResults : [],
          agents: mergedAgents,
          agentLogs: Array.isArray(parsed.agentLogs) ? parsed.agentLogs : [],
          hermesMessages: migratedMessages,
          settings: { ...createDefaultSettings(), ...(parsed.settings ?? {}) },
        };
      } catch {
        // Fallback to clean state if JSON is corrupted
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
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_FILE);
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
    return this.state.agents.find((a) => a.id === agentId);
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
    this.persist();
  }

  // Radar Results (deduplicated by YouTube videoId)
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
        });
      } else {
        byId.set(r.id, {
          ...r,
          rightsAuditStatus: r.rightsAuditStatus ?? 'pending_review',
          contactRecord: r.contactRecord ?? null,
        });
      }
    }
    for (const prev of this.state.radarResults) {
      if (!byId.has(prev.id)) {
        byId.set(prev.id, prev);
      }
    }
    this.state.radarResults = Array.from(byId.values()).slice(0, 30);
    this.persist();
    return incoming;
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
}

export const storage = new FactoryStorage();
