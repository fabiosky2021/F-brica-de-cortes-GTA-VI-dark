import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type { CaptionSegment, CutRecord, RightsAuditStatus, SystemDiagnostics, VideoRecord } from './src/types.ts';
import {
  analyzeVideoOnly,
  approveAgentUpgradeHuman,
  createAutonomousAgent,
  evaluateAntiDuplication,
  handleHermesChat,
  orchestrateFactoryFlow,
  proposeAgentImprovement,
  renderAndReviewCut,
  runRadarDiscovery,
  runThreeCutPipeline,
  testAgentUpgradeIsolated,
} from './server/agents.ts';
import {
  auditSourceRights,
  executeAutonomousRadarCycle,
  generateAndSendContactInquiry,
  processContactReply,
} from './server/contactAgent.ts';
import { checkFfmpegDiagnostics, extractThumbnail, probeVideo } from './server/ffmpeg.ts';
import {
  formatGeminiError,
  isGeminiConfigured,
  listAvailableModels,
  resolveTtsModel,
  transcribeAudioFile,
} from './server/gemini.ts';
import { isYouTubeConfigured } from './server/radar.ts';
import {
  ensureDirectories,
  OUTPUTS_DIR,
  storage,
  THUMBS_DIR,
  TMP_DIR,
  UPLOADS_DIR,
} from './server/storage.ts';

ensureDirectories();

const app = express();
app.use(express.json({ limit: '10mb' }));

// Configure Multer disk storage for videos, images, and voice recordings
const diskStorage = multer.diskStorage({
  destination: (_req, file, cb) => {
    if (file.fieldname === 'video') {
      cb(null, UPLOADS_DIR);
    } else if (file.fieldname === 'image') {
      cb(null, THUMBS_DIR);
    } else {
      cb(null, TMP_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});

const uploadVideo = multer({
  storage: diskStorage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska'];
    if (allowed.includes(file.mimetype) || /\.(mp4|mov|webm|mkv)$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Formato inválido. Envie vídeos MP4, MOV, WebM ou MKV.'));
    }
  },
});

const uploadHermesMedia = multer({
  storage: diskStorage,
  limits: { fileSize: 30 * 1024 * 1024 },
});

function resolveConfinedPath(baseDir: string, filename: string): string | null {
  const cleanName = path.basename(filename);
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

async function getDiagnostics(): Promise<SystemDiagnostics> {
  const ff = await checkFfmpegDiagnostics();
  let availableModels: string[] = [];
  let ttsAvailable = false;
  if (isGeminiConfigured()) {
    try {
      const models = await listAvailableModels();
      availableModels = models.map((m) => m.name);
      ttsAvailable = Boolean(await resolveTtsModel());
    } catch {
      availableModels = [];
    }
  }
  return {
    ...ff,
    geminiConfigured: isGeminiConfigured(),
    youtubeConfigured: isYouTubeConfigured(),
    availableModels,
    ttsAvailable,
    storageDriver: 'local-json-firebase-ready',
    diskUsageBytes: storage.getDiskUsageBytes(),
  };
}

// Serve confined media files (supports HTTP Range requests for video seeking)
app.get('/api/media/:bucket/:filename', (req, res) => {
  const { bucket, filename } = req.params;
  const bucketMap: Record<string, string> = {
    uploads: UPLOADS_DIR,
    outputs: OUTPUTS_DIR,
    thumbs: THUMBS_DIR,
  };
  const baseDir = bucketMap[bucket];
  if (!baseDir) {
    res.status(404).json({ error: 'Bucket inválido.' });
    return;
  }
  const target = resolveConfinedPath(baseDir, filename);
  if (!target || !fs.existsSync(target)) {
    res.status(404).json({ error: 'Arquivo de mídia não encontrado.' });
    return;
  }
  if (req.query.download === '1') {
    res.download(target, path.basename(target));
    return;
  }
  res.sendFile(target);
});

app.get('/api/state', async (_req, res) => {
  try {
    const diagnostics = await getDiagnostics();
    res.json({ db: storage.getState(), diagnostics });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro interno.' });
  }
});

app.get('/api/diagnostics', async (_req, res) => {
  const diagnostics = await getDiagnostics();
  res.json(diagnostics);
});

app.get('/api/models', async (_req, res) => {
  try {
    const models = await listAvailableModels();
    res.json({ models });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar modelos.' });
  }
});

// ETAPA 1 — RECEBER VÍDEO
app.post('/api/videos/upload', uploadVideo.single('video'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Nenhum arquivo de vídeo enviado.' });
      return;
    }

    const authorized = req.body?.authorizedByUser === 'true' || req.body?.authorizedByUser === true;
    if (!authorized) {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      res.status(400).json({
        error: 'É obrigatório confirmar que o vídeo de gameplay é autorizado para edição.',
      });
      return;
    }

    const sha256 = crypto
      .createHash('sha256')
      .update(fs.readFileSync(file.path))
      .digest('hex');

    const probe = await probeVideo(file.path);
    if (probe.durationSec <= 0.5) {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      res.status(400).json({ error: 'O arquivo de vídeo não possui duração válida.' });
      return;
    }

    const videoId = `vid-${crypto.randomUUID().slice(0, 10)}`;
    const thumbFilename = `${videoId}.jpg`;
    const thumbPath = path.join(THUMBS_DIR, thumbFilename);
    const thumbOk = await extractThumbnail(
      file.path,
      thumbPath,
      Math.min(probe.durationSec * 0.25, 3)
    );

    const ext = path.extname(file.originalname || file.filename).toLowerCase();
    const extMimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.webm': 'video/webm',
      '.mkv': 'video/x-matroska',
    };
    const normalizedMime =
      file.mimetype && file.mimetype.startsWith('video/')
        ? file.mimetype
        : extMimeMap[ext] ?? 'video/mp4';

    const record: VideoRecord = {
      id: videoId,
      originalName: file.originalname,
      filename: file.filename,
      mimeType: normalizedMime,
      sizeBytes: file.size,
      durationSec: probe.durationSec,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      hasAudio: probe.hasAudio,
      sha256,
      authorizedByUser: true,
      uploadedAt: new Date().toISOString(),
      thumbnailUrl: thumbOk ? `/api/media/thumbs/${thumbFilename}` : null,
      status: 'uploaded',
    };

    storage.addVideo(record);
    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: 'HERMES',
      taskId: `upload-${videoId}`,
      action: 'VIDEO_RECEBIDO',
      payloadSummary: `${record.originalName} (${record.width}x${record.height}, ${record.durationSec.toFixed(1)}s, SHA256 ${sha256.slice(0, 8)})`,
      status: 'ok',
      latencyMs: 0,
    });

    res.json({ video: record });
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Falha ao processar upload de vídeo.',
    });
  }
});

app.post('/api/videos/:id/analyze', async (req, res) => {
  try {
    const analysis = await analyzeVideoOnly(req.params.id);
    res.json({ analysis, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

app.post('/api/videos/:id/pipeline', async (req, res) => {
  try {
    const enableNarration = Boolean(req.body?.enableNarration);
    const result = await runThreeCutPipeline(req.params.id, { enableNarration });
    res.json({ ...result, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

app.delete('/api/videos/:id', (req, res) => {
  const video = storage.getVideo(req.params.id);
  if (!video) {
    res.status(404).json({ error: 'Vídeo não encontrado.' });
    return;
  }
  const fileTarget = resolveConfinedPath(UPLOADS_DIR, video.filename);
  if (fileTarget && fs.existsSync(fileTarget)) {
    fs.unlinkSync(fileTarget);
  }
  const db = storage.getState();
  db.videos = db.videos.filter((v) => v.id !== video.id);
  db.analyses = db.analyses.filter((a) => a.videoId !== video.id);
  storage.updateSettings({}); // persist
  res.json({ ok: true, db: storage.getState() });
});

// Create & edit cuts
app.post('/api/cuts', async (req, res) => {
  try {
    const { videoId, title, category, startSec, endSec, transcript, visualSummary, captions } =
      req.body as {
        videoId: string;
        title?: string;
        category?: string;
        startSec: number;
        endSec: number;
        transcript?: string;
        visualSummary?: string;
        captions?: CaptionSegment[];
      };

    const video = storage.getVideo(videoId);
    if (!video) {
      res.status(404).json({ error: 'Vídeo de origem não encontrado.' });
      return;
    }

    const s = Math.max(0, Math.min(video.durationSec - 0.5, Number(startSec) || 0));
    const e = Math.max(s + 0.5, Math.min(video.durationSec, Number(endSec) || video.durationSec));
    const cutId = `${video.id.slice(0, 6)}-${crypto.randomUUID().slice(0, 6)}`;

    const safeCaptions: CaptionSegment[] =
      Array.isArray(captions) && captions.length > 0
        ? captions
        : [
            {
              id: `cap-${crypto.randomUUID().slice(0, 6)}`,
              startSec: 0,
              endSec: Math.min(e - s, 3.5),
              text: title || 'Momento selecionado',
            },
          ];

    const cut: CutRecord = {
      id: cutId,
      videoId: video.id,
      videoName: video.originalName,
      videoSha256: video.sha256,
      title: title?.trim() || `Corte ${cutId}`,
      category: category || 'acao',
      startSec: Math.round(s * 100) / 100,
      endSec: Math.round(e * 100) / 100,
      durationSec: Math.round((e - s) * 100) / 100,
      cropPan: 0,
      transcript: transcript || '',
      visualSummary: visualSummary || '',
      captions: safeCaptions,
      narrationEnabled: false,
      narrationText: '',
      narrationVoice: storage.getState().settings.defaultNarratorVoice,
      narrationAudioUrl: null,
      outputUrl: null,
      srtUrl: null,
      thumbnailUrl: video.thumbnailUrl,
      outputSizeBytes: 0,
      width: 1080,
      height: 1920,
      frameSignature: [],
      status: 'draft',
      deduplicationReport: null,
      reviewNotes: '',
      createdAt: new Date().toISOString(),
      renderedAt: null,
      approvedAt: null,
    };

    storage.addCut(cut);
    res.json({ cut, db: storage.getState() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao criar corte.' });
  }
});

app.patch('/api/cuts/:id', (req, res) => {
  const existing = storage.getCut(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Corte não encontrado.' });
    return;
  }
  const video = storage.getVideo(existing.videoId);
  const maxDur = video ? video.durationSec : existing.endSec;

  const patch: Partial<CutRecord> = {};
  if (typeof req.body.title === 'string') patch.title = req.body.title.trim();
  if (typeof req.body.startSec === 'number') {
    patch.startSec = Math.max(0, Math.min(maxDur - 0.5, req.body.startSec));
  }
  if (typeof req.body.endSec === 'number') {
    const startRef = patch.startSec ?? existing.startSec;
    patch.endSec = Math.max(startRef + 0.5, Math.min(maxDur, req.body.endSec));
  }
  if (patch.startSec !== undefined || patch.endSec !== undefined) {
    patch.durationSec =
      Math.round(((patch.endSec ?? existing.endSec) - (patch.startSec ?? existing.startSec)) * 100) /
      100;
  }
  if (typeof req.body.cropPan === 'number') {
    patch.cropPan = Math.max(-1, Math.min(1, req.body.cropPan));
  }
  if (Array.isArray(req.body.captions)) {
    patch.captions = req.body.captions;
  }
  if (typeof req.body.narrationEnabled === 'boolean') {
    patch.narrationEnabled = req.body.narrationEnabled;
  }
  if (typeof req.body.narrationText === 'string') {
    patch.narrationText = req.body.narrationText;
  }
  if (typeof req.body.narrationVoice === 'string') {
    patch.narrationVoice = req.body.narrationVoice;
  }
  if (typeof req.body.transcript === 'string') {
    patch.transcript = req.body.transcript;
  }

  const updated = storage.updateCut(existing.id, patch);
  res.json({ cut: updated, db: storage.getState() });
});

app.post('/api/cuts/:id/render', async (req, res) => {
  try {
    const updated = await renderAndReviewCut({ cutId: req.params.id });
    res.json({ cut: updated, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

app.post('/api/cuts/:id/review', (req, res) => {
  const cut = storage.getCut(req.params.id);
  if (!cut) {
    res.status(404).json({ error: 'Corte não encontrado.' });
    return;
  }
  const decision = req.body?.decision as 'approved' | 'rejected';
  if (decision !== 'approved' && decision !== 'rejected') {
    res.status(400).json({ error: 'Decisão inválida.' });
    return;
  }

  if (decision === 'approved') {
    if (!cut.outputUrl || cut.outputSizeBytes <= 4096) {
      res.status(400).json({
        error: 'Não é possível aprovar um corte sem MP4 real renderizado e verificado.',
      });
      return;
    }
    const dedup = evaluateAntiDuplication(
      cut,
      storage.getState().cuts,
      storage.getState().settings
    );
    if (!dedup.passed) {
      const rejected = storage.updateCut(cut.id, {
        status: 'rejected',
        deduplicationReport: dedup,
        reviewNotes: `Bloqueado pelo sistema anti-duplicação: ${dedup.reason}`,
      });
      res.status(409).json({
        error: `Anti-duplicação bloqueou a aprovação: ${dedup.reason}`,
        cut: rejected,
        db: storage.getState(),
      });
      return;
    }
    const approved = storage.updateCut(cut.id, {
      status: 'approved',
      deduplicationReport: dedup,
      approvedAt: new Date().toISOString(),
      reviewNotes: req.body?.notes || 'Aprovado pelo operador após revisão.',
    });
    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: 'EXPORTADOR',
      taskId: `approve-${cut.id}`,
      action: 'APROVAR_CORTE',
      payloadSummary: `Corte "${cut.title}" aprovado e registrado no histórico anti-duplicação.`,
      status: 'ok',
      latencyMs: 0,
    });
    res.json({ cut: approved, db: storage.getState() });
    return;
  }

  const rejected = storage.updateCut(cut.id, {
    status: 'rejected',
    reviewNotes: req.body?.notes || 'Rejeitado pelo operador.',
  });
  res.json({ cut: rejected, db: storage.getState() });
});

app.delete('/api/cuts/:id', (req, res) => {
  const cut = storage.getCut(req.params.id);
  if (!cut) {
    res.status(404).json({ error: 'Corte não encontrado.' });
    return;
  }
  for (const maybeUrl of [cut.outputUrl, cut.srtUrl, cut.narrationAudioUrl]) {
    if (!maybeUrl) continue;
    const fname = path.basename(maybeUrl);
    const p = resolveConfinedPath(OUTPUTS_DIR, fname);
    if (p && fs.existsSync(p)) fs.unlinkSync(p);
  }
  storage.deleteCut(cut.id);
  res.json({ ok: true, db: storage.getState() });
});

// Multimodal Hermes Studio Chat
app.post(
  '/api/hermes/chat',
  uploadHermesMedia.fields([
    { name: 'image', maxCount: 1 },
    { name: 'audio', maxCount: 1 },
  ]),
  async (req, res) => {
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const imageFile = files?.image?.[0];
    const audioFile = files?.audio?.[0];

    try {
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      if (!text.trim() && !imageFile && !audioFile) {
        res.status(400).json({ error: 'Envie texto, áudio de microfone ou imagem.' });
        return;
      }

      const result = await handleHermesChat({
        text,
        imageFile: imageFile
          ? {
              path: imageFile.path,
              mimeType: imageFile.mimetype || 'image/jpeg',
              publicUrl: `/api/media/thumbs/${imageFile.filename}`,
            }
          : null,
        audioFile: audioFile
          ? {
              path: audioFile.path,
              mimeType: audioFile.mimetype || 'audio/webm',
            }
          : null,
      });

      res.json({ ...result, db: storage.getState() });
    } catch (err) {
      res.status(500).json({
        error: formatGeminiError(err),
      });
    } finally {
      if (audioFile && fs.existsSync(audioFile.path)) {
        fs.unlinkSync(audioFile.path);
      }
    }
  }
);

app.post(
  '/api/hermes/voice-transcribe',
  uploadHermesMedia.single('audio'),
  async (req, res) => {
    const audioFile = req.file;
    try {
      if (!audioFile) {
        res.status(400).json({ error: 'Nenhum áudio gravado recebido.' });
        return;
      }
      const transcript = await transcribeAudioFile(
        audioFile.path,
        audioFile.mimetype || 'audio/webm',
        'Transcreva o áudio gravado pelo microfone em português brasileiro natural, corrigindo pontuação.'
      );
      res.json({ transcript });
    } catch (err) {
      res.status(500).json({
        error: formatGeminiError(err),
      });
    } finally {
      if (audioFile && fs.existsSync(audioFile.path)) {
        fs.unlinkSync(audioFile.path);
      }
    }
  }
);

app.post('/api/hermes/clear', (_req, res) => {
  storage.clearHermesMessages();
  res.json({ db: storage.getState() });
});

// RADAR: YouTube Data API v3 Search
app.post('/api/radar/search', async (req, res) => {
  try {
    const query = typeof req.body?.query === 'string' ? req.body.query : undefined;
    const result = await runRadarDiscovery(query);
    res.json({ ...result, db: storage.getState() });
  } catch (err) {
    res.status(isYouTubeConfigured() ? 500 : 400).json({
      error: err instanceof Error ? err.message : 'Falha na pesquisa do RADAR.',
      youtubeConfigured: isYouTubeConfigured(),
      db: storage.getState(),
    });
  }
});

// RADAR & CONTATO: Consultar fontes descobertas com filtro opcional por status de auditoria
app.get('/api/radar/sources', (req, res) => {
  try {
    const status = typeof req.query?.status === 'string' ? (req.query.status as RightsAuditStatus) : undefined;
    const sources = status ? storage.getRadarSourcesByStatus(status) : (storage.getState().radarResults ?? []);
    res.json({ sources, count: sources.length, db: storage.getState() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Falha ao consultar fontes.' });
  }
});

// RADAR & CONTATO: Obter detalhes e histórico de uma fonte específica
app.get('/api/radar/sources/:id', (req, res) => {
  const source = storage.getRadarSource(req.params.id);
  if (!source) {
    res.status(404).json({ error: `Fonte "${req.params.id}" não encontrada no histórico do RADAR.` });
    return;
  }
  res.json({ source, db: storage.getState() });
});

// RADAR & CONTATO: Auditoria rigorosa de direitos de uma fonte
app.post('/api/radar/sources/:id/audit', async (req, res) => {
  try {
    const manualEvidence = req.body?.manualEvidence;
    const result = await auditSourceRights(req.params.id, manualEvidence);
    res.json({
      source: result.source,
      evidence: result.evidence,
      db: storage.getState(),
    });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

// CONTATO: Gerar e registrar/enviar solicitação de autorização comercial personalizada
app.post('/api/radar/sources/:id/contact', async (req, res) => {
  try {
    const { channelUrl, creatorEmail, customMessage, language } = req.body ?? {};
    const result = await generateAndSendContactInquiry(req.params.id, {
      manualRecipient: creatorEmail || channelUrl,
      manualMessage: customMessage,
      language,
    });
    res.json({
      source: result.source,
      contact: result.contact,
      db: storage.getState(),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Falha ao registrar contato com o criador.',
    });
  }
});

// CONTATO: Monitoramento e interpretação de respostas de criadores
app.post('/api/radar/sources/:id/reply', async (req, res) => {
  try {
    const replyText = typeof req.body?.replyText === 'string' ? req.body.replyText.trim() : '';
    if (!replyText) {
      res.status(400).json({ error: 'Envie o texto real da resposta recebida do criador.' });
      return;
    }
    const result = await processContactReply(req.params.id, replyText);
    res.json({
      source: result.source,
      contact: result.contact,
      interpretation: result.interpretation,
      db: storage.getState(),
    });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

// RADAR + CONTATO: Ciclo Autônomo Completo (Pesquisa contínua -> Auditoria -> Contato com anti-spam)
app.post('/api/radar/autonomous-cycle', async (req, res) => {
  try {
    const { query, autoContactCandidates } = req.body ?? {};
    const report = await executeAutonomousRadarCycle({
      query,
      maxContactsToDispatch: autoContactCandidates ? 3 : 1,
    });
    res.json({ report, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

// HERMES Single-Command Central Orchestration (PROCURAR -> ANALISAR -> CORTAR -> ENTREGAR)
app.post('/api/hermes/orchestrate', async (req, res) => {
  try {
    const { command, videoId, radarQuery, enableNarration, skipRadar } = req.body as {
      command?: string;
      videoId?: string;
      radarQuery?: string;
      enableNarration?: boolean;
      skipRadar?: boolean;
    };
    const result = await orchestrateFactoryFlow({
      command,
      videoId,
      radarQuery,
      enableNarration,
      skipRadar,
    });
    res.json({ ...result, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
      db: storage.getState(),
    });
  }
});

// Autonomous Agents & Sandbox Self-Improvement
app.post('/api/agents', async (req, res) => {
  try {
    const { name, role, objective } = req.body as {
      name: string;
      role: string;
      objective: string;
    };
    if (!name?.trim() || !role?.trim() || !objective?.trim()) {
      res.status(400).json({ error: 'Preencha nome, papel e objetivo do novo agente.' });
      return;
    }
    const agent = await createAutonomousAgent({ name, role, objective });
    res.json({ agent, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

app.post('/api/agents/:id/propose-upgrade', async (req, res) => {
  try {
    const agent = await proposeAgentImprovement(req.params.id);
    res.json({ agent, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

app.post('/api/agents/:id/test-upgrade', async (req, res) => {
  try {
    const agent = await testAgentUpgradeIsolated(req.params.id, req.body?.scenario);
    res.json({ agent, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: formatGeminiError(err),
    });
  }
});

app.post('/api/agents/:id/approve-upgrade', (req, res) => {
  try {
    const approve = Boolean(req.body?.approve);
    const agent = approveAgentUpgradeHuman(req.params.id, approve);
    res.json({ agent, db: storage.getState() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Falha ao processar aprovação.',
    });
  }
});

app.patch('/api/settings', (req, res) => {
  const updated = storage.updateSettings(req.body ?? {});
  res.json({ settings: updated, db: storage.getState() });
});

// Multer error handler
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const message = err instanceof Error ? err.message : 'Erro no servidor.';
    res.status(400).json({ error: message });
  }
);

async function startServer() {
  const PORT = 3000;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`FÁBRICA DE CORTES GTA 6 DARK server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 10 * 60 * 1000;
  httpServer.headersTimeout = 10 * 60 * 1000;
}

startServer();
