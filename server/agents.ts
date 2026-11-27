import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Type } from '@google/genai';
import type {
  AgentProfile,
  CaptionSegment,
  CutRecord,
  DeduplicationReport,
  DetectedEvent,
  HermesSuggestedAction,
  PipelineStageState,
  RadarResult,
  StudioSettings,
  VideoAnalysis,
} from '../src/types.ts';
import {
  computeFrameSignature,
  extractAudioForTranscription,
  extractThumbnail,
  renderVerticalCut,
} from './ffmpeg.ts';
import {
  analyzeGameplayVideoWithGemini,
  formatGeminiError,
  generatePtBrNarrationWav,
  generateStructuredJson,
  generateText,
  transcribeAudioFile,
} from './gemini.ts';
import { isYouTubeConfigured, searchGta6YouTubeVideos } from './radar.ts';
import { executeAutonomousRadarCycle } from './contactAgent.ts';
import { OUTPUTS_DIR, storage, THUMBS_DIR, TMP_DIR, UPLOADS_DIR } from './storage.ts';

function normalizeTokens(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
  return new Set(cleaned);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function cosineVectorSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

function computeIntervalOverlapRatio(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): number {
  const overlapStart = Math.max(aStart, bStart);
  const overlapEnd = Math.min(aEnd, bEnd);
  if (overlapEnd <= overlapStart) return 0;
  const overlap = overlapEnd - overlapStart;
  const minLen = Math.max(0.1, Math.min(aEnd - aStart, bEnd - bStart));
  return Math.min(1, overlap / minLen);
}

/**
 * REVISOR Anti-Duplication Engine:
 * Compares timestamps, spoken transcripts, and perceptual frame signatures
 * against all approved & active review cuts in production history.
 */
export function evaluateAntiDuplication(
  candidate: {
    id: string;
    videoId: string;
    videoSha256: string;
    startSec: number;
    endSec: number;
    transcript: string;
    visualSummary: string;
    frameSignature: number[];
  },
  existingCuts: CutRecord[],
  settings: StudioSettings
): DeduplicationReport {
  const comparableCuts = existingCuts.filter(
    (c) => c.id !== candidate.id && (c.status === 'approved' || c.status === 'review')
  );

  let maxOverlap = 0;
  let maxTranscriptSim = 0;
  let maxSceneSim = 0;
  const conflictingIds: string[] = [];
  const reasons: string[] = [];

  const candidateTextTokens = normalizeTokens(
    `${candidate.transcript} ${candidate.visualSummary}`.trim()
  );

  for (const other of comparableCuts) {
    let conflictOnOther = false;

    if (other.videoId === candidate.videoId || other.videoSha256 === candidate.videoSha256) {
      const overlap = computeIntervalOverlapRatio(
        candidate.startSec,
        candidate.endSec,
        other.startSec,
        other.endSec
      );
      if (overlap > maxOverlap) maxOverlap = overlap;
      if (overlap > settings.maxTimestampOverlap) {
        conflictOnOther = true;
        reasons.push(
          `Sobreposição temporal de ${(overlap * 100).toFixed(0)}% com "${other.title}" (${other.startSec.toFixed(1)}s-${other.endSec.toFixed(1)}s)`
        );
      }
    }

    const otherTokens = normalizeTokens(`${other.transcript} ${other.visualSummary}`.trim());
    const tSim = jaccardSimilarity(candidateTextTokens, otherTokens);
    if (tSim > maxTranscriptSim) maxTranscriptSim = tSim;
    if (tSim > settings.maxTranscriptSimilarity && candidateTextTokens.size >= 4) {
      conflictOnOther = true;
      reasons.push(
        `Similaridade textual/transcrição de ${(tSim * 100).toFixed(0)}% com "${other.title}"`
      );
    }

    const sSim = cosineVectorSimilarity(candidate.frameSignature, other.frameSignature);
    if (sSim > maxSceneSim) maxSceneSim = sSim;
    const intervalOverlap =
      other.videoId === candidate.videoId || other.videoSha256 === candidate.videoSha256
        ? computeIntervalOverlapRatio(
            candidate.startSec,
            candidate.endSec,
            other.startSec,
            other.endSec
          )
        : 0;
    if (
      sSim > settings.maxSceneSimilarity &&
      (intervalOverlap > 0.05 || tSim > 0.45)
    ) {
      conflictOnOther = true;
      reasons.push(`Assinatura visual muito próxima (${(sSim * 100).toFixed(0)}%) de "${other.title}"`);
    }

    if (conflictOnOther) {
      conflictingIds.push(other.id);
    }
  }

  const passed = conflictingIds.length === 0;
  return {
    checkedAt: new Date().toISOString(),
    passed,
    maxTimestampOverlapRatio: Math.round(maxOverlap * 1000) / 1000,
    maxTranscriptSimilarity: Math.round(maxTranscriptSim * 1000) / 1000,
    maxSceneSimilarity: Math.round(maxSceneSim * 1000) / 1000,
    conflictingCutIds: conflictingIds,
    reason: passed
      ? 'Corte inédito aprovado na verificação anti-duplicação (timestamps, fala e cena distintos).'
      : reasons.join(' | '),
  };
}

function clampEventTimestamps(
  events: DetectedEvent[],
  durationSec: number
): DetectedEvent[] {
  return events
    .map((ev) => {
      const startSec = Math.max(0, Math.min(durationSec - 1, Number(ev.startSec) || 0));
      const endSec = Math.max(startSec + 1, Math.min(durationSec, Number(ev.endSec) || durationSec));
      return {
        ...ev,
        startSec: Math.round(startSec * 100) / 100,
        endSec: Math.round(endSec * 100) / 100,
      };
    })
    .filter((ev) => ev.endSec - ev.startSec >= 1);
}

/**
 * Selects up to 3 independent, non-overlapping highlights for vertical cuts.
 */
function selectThreeIndependentHighlights(
  events: DetectedEvent[],
  durationSec: number
): DetectedEvent[] {
  const sorted = [...events].sort((a, b) => {
    if (a.recommendedForCut !== b.recommendedForCut) {
      return a.recommendedForCut ? -1 : 1;
    }
    return a.startSec - b.startSec;
  });

  const chosen: DetectedEvent[] = [];
  for (const ev of sorted) {
    const overlaps = chosen.some(
      (c) => computeIntervalOverlapRatio(c.startSec, c.endSec, ev.startSec, ev.endSec) > 0.12
    );
    if (!overlaps) {
      chosen.push(ev);
    }
    if (chosen.length === 3) break;
  }

  // If Gemini returned fewer than 3 non-overlapping events and the video has >= 9s,
  // check remaining events with minimal trimming to keep 3 non-overlapping real moments
  if (chosen.length < 3 && sorted.length > chosen.length) {
    for (const ev of sorted) {
      if (chosen.some((c) => c.id === ev.id)) continue;
      if (chosen.length >= 3) break;
      // Only include if strictly separated by timestamp
      const overlaps = chosen.some(
        (c) => !(ev.endSec <= c.startSec + 0.1 || ev.startSec >= c.endSec - 0.1)
      );
      if (!overlaps) chosen.push(ev);
    }
  }

  // Ensure valid bounds
  return chosen
    .map((c) => ({
      ...c,
      startSec: Math.max(0, Math.min(durationSec - 1, c.startSec)),
      endSec: Math.min(durationSec, Math.max(c.startSec + 1, c.endSec)),
    }))
    .sort((a, b) => a.startSec - b.startSec);
}

async function generatePtBrCaptionsForCut(params: {
  title: string;
  startSec: number;
  endSec: number;
  dialogueTranscript: string;
  visualDescription: string;
  suggestedHook: string;
}): Promise<CaptionSegment[]> {
  const duration = Math.max(1, params.endSec - params.startSec);
  const agent = storage.getAgent('LEGENDADOR');
  const startMs = Date.now();
  storage.setAgentStatus('LEGENDADOR', 'active');

  try {
    const result = await generateStructuredJson<{
      captions: Array<{ startSec: number; endSec: number; text: string }>;
    }>({
      systemInstruction:
        agent?.systemInstruction ??
        'Gere legendas curtas em português brasileiro perfeitamente sincronizadas.',
      prompt: `Crie legendas curtas e muito legíveis em Português Brasileiro (máximo 6 palavras por bloco, linguagem natural) para um YouTube Short vertical 9:16 com duração exata de ${duration.toFixed(2)} segundos (de 0.00s até ${duration.toFixed(2)}s).
Título do momento: ${params.title}
Gancho inicial: ${params.suggestedHook}
Falas originais no trecho: ${params.dialogueTranscript || '(Sem fala verbal detectada)'}
Descrição visual real: ${params.visualDescription}

Regras obrigatórias:
- Se as falas originais estiverem em inglês ou outro idioma, TRADUZA com fidelidade para Português Brasileiro mantendo a sincronia aproximada no intervalo de 0 a ${duration.toFixed(2)}s.
- Todos os tempos devem estar estritamente entre 0 e ${duration.toFixed(2)}.
- NÃO invente diálogos que não ocorreram no vídeo. Se não houver falas verbais, gere apenas 1 legenda curta de abertura (0.0s a 3.0s) baseada estritamente na ação visual real observada.`,
      schema: {
        type: Type.OBJECT,
        properties: {
          captions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                startSec: { type: Type.NUMBER },
                endSec: { type: Type.NUMBER },
                text: { type: Type.STRING },
              },
            },
          },
        },
      },
    });

    const normalized: CaptionSegment[] = (result.captions ?? [])
      .map((c, idx) => {
        const s = Math.max(0, Math.min(duration - 0.3, Number(c.startSec) || 0));
        const e = Math.max(s + 0.3, Math.min(duration, Number(c.endSec) || duration));
        return {
          id: `cap-${idx}-${crypto.randomUUID().slice(0, 6)}`,
          startSec: Math.round(s * 100) / 100,
          endSec: Math.round(e * 100) / 100,
          text: String(c.text ?? '').trim(),
        };
      })
      .filter((c) => c.text.length > 0);

    storage.recordAgentRun(
      'LEGENDADOR',
      `cap-${Date.now()}`,
      `Sincronizou ${normalized.length} blocos de legenda PT-BR para "${params.title}".`,
      Date.now() - startMs,
      true
    );

    if (normalized.length > 0) return normalized;
  } catch (err) {
    storage.recordAgentRun(
      'LEGENDADOR',
      `cap-err-${Date.now()}`,
      `Falha ao gerar legendas via Gemini: ${err instanceof Error ? err.message : String(err)}`,
      Date.now() - startMs,
      false
    );
    throw err;
  }

  return [
    {
      id: `cap-fallback-${crypto.randomUUID().slice(0, 6)}`,
      startSec: 0,
      endSec: Math.min(duration, 3.5),
      text: params.suggestedHook || params.title,
    },
  ];
}

/**
 * Full Autonomous Pipeline:
 * ETAPA 2 (TRANSCRITOR + ANALISTA + SELETOR) -> ETAPA 3 (LEGENDADOR + EDITOR FFmpeg + NARRADOR + REVISOR + EXPORTADOR)
 */
export async function analyzeVideoOnly(videoId: string): Promise<VideoAnalysis> {
  const video = storage.getVideo(videoId);
  if (!video) throw new Error('Vídeo não encontrado.');
  const videoPath = path.join(UPLOADS_DIR, video.filename);
  if (!fs.existsSync(videoPath)) throw new Error('Arquivo de vídeo ausente no disco.');

  const taskId = `task-analyze-${videoId.slice(0, 8)}`;
  storage.updateVideo(videoId, { status: 'analyzing', errorMessage: undefined });

  // 1. HERMES dispatches TRANSCRITOR
  storage.setAgentStatus('HERMES', 'active');
  storage.addAgentLog({
    fromAgent: 'HERMES',
    toAgent: 'TRANSCRITOR',
    taskId,
    action: 'DISTRIBUIR_TRANSCRICAO',
    payloadSummary: `Extrair e transcrever áudio de ${video.originalName} (${video.durationSec.toFixed(1)}s)`,
    status: 'ok',
    latencyMs: 0,
  });

  let rawAudioTranscript = '';
  const transStart = Date.now();
  storage.setAgentStatus('TRANSCRITOR', 'active');
  const tempMp3 = path.join(TMP_DIR, `audio-${video.id}.mp3`);

  try {
    if (video.hasAudio) {
      const extracted = await extractAudioForTranscription(videoPath, tempMp3);
      if (extracted) {
        rawAudioTranscript = await transcribeAudioFile(
          tempMp3,
          'audio/mp3',
          'Transcreva todas as falas audíveis deste áudio de gameplay com precisão.'
        );
      }
    }
    storage.recordAgentRun(
      'TRANSCRITOR',
      taskId,
      rawAudioTranscript
        ? `Transcrição extraída (${rawAudioTranscript.length} caracteres).`
        : 'Vídeo sem falas audíveis detectadas.',
      Date.now() - transStart,
      true
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    storage.recordAgentRun(
      'TRANSCRITOR',
      taskId,
      `Erro na transcrição: ${msg}`,
      Date.now() - transStart,
      false
    );
    storage.updateVideo(videoId, { status: 'error', errorMessage: msg });
    storage.setAgentStatus('HERMES', 'idle');
    throw err;
  } finally {
    if (fs.existsSync(tempMp3)) fs.unlinkSync(tempMp3);
  }

  // 2. ANALISTA watches real video via Gemini Files API
  const analyst = storage.getAgent('ANALISTA');
  const analystStart = Date.now();
  storage.setAgentStatus('ANALISTA', 'active');
  storage.addAgentLog({
    fromAgent: 'TRANSCRITOR',
    toAgent: 'ANALISTA',
    taskId,
    action: 'ENVIAR_TRANSCRICAO',
    payloadSummary: `Transcrição encaminhada para cruzamento audiovisual`,
    status: 'ok',
    latencyMs: Date.now() - transStart,
  });

  let rawAnalysis;
  try {
    rawAnalysis = await analyzeGameplayVideoWithGemini({
      videoPath,
      mimeType: video.mimeType || 'video/mp4',
      durationSec: video.durationSec,
      rawAudioTranscript,
      analystInstruction:
        analyst?.systemInstruction ??
        'Analise o gameplay real sem inventar acontecimentos.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    storage.recordAgentRun('ANALISTA', taskId, `Erro na análise: ${msg}`, Date.now() - analystStart, false);
    storage.updateVideo(videoId, { status: 'error', errorMessage: msg });
    storage.setAgentStatus('HERMES', 'idle');
    throw err;
  }

  const events: DetectedEvent[] = clampEventTimestamps(
    (rawAnalysis.events ?? []).map((ev, idx) => ({
      id: `evt-${video.id.slice(0, 6)}-${idx + 1}`,
      startSec: Number(ev.startSec) || 0,
      endSec: Number(ev.endSec) || 0,
      category: (['acao', 'dialogo', 'descoberta', 'humor', 'tensao'].includes(ev.category)
        ? ev.category
        : 'acao') as DetectedEvent['category'],
      title: ev.title || `Momento ${idx + 1}`,
      visualDescription: ev.visualDescription || '',
      dialogueTranscript: ev.dialogueTranscript || '',
      whyInteresting: ev.whyInteresting || '',
      suggestedHook: ev.suggestedHook || ev.title || '',
      recommendedForCut: Boolean(ev.recommendedForCut),
    })),
    video.durationSec
  );

  storage.recordAgentRun(
    'ANALISTA',
    taskId,
    `Identificou ${events.length} eventos reais em ${video.originalName}.`,
    Date.now() - analystStart,
    true
  );

  const analysis: VideoAnalysis = {
    id: `ana-${crypto.randomUUID().slice(0, 10)}`,
    videoId: video.id,
    createdAt: new Date().toISOString(),
    summary: rawAnalysis.summary || 'Análise concluída.',
    audioLanguage: rawAnalysis.audioLanguage || 'pt-BR/en',
    transcript: (rawAnalysis.transcript ?? []).map((t) => {
      const s = Math.max(0, Math.min(video.durationSec, Number(t.startSec) || 0));
      const rawEnd = Number(t.endSec) || 0;
      const e = Math.min(video.durationSec, rawEnd > s ? rawEnd : Math.min(video.durationSec, s + 2));
      return {
        startSec: Math.round(s * 100) / 100,
        endSec: Math.round(e * 100) / 100,
        speaker: t.speaker || 'Gameplay',
        text: t.ptBrTranslation
          ? `${t.text || ''} [PT-BR: ${t.ptBrTranslation}]`.trim()
          : t.text || '',
      };
    }),
    events,
    selectedMomentsCount: Math.min(3, events.length),
    modelUsed: rawAnalysis.modelUsed || 'gemini-4-hydrogen',
  };

  storage.saveAnalysis(analysis);
  storage.updateVideo(videoId, { status: 'analyzed', analysisId: analysis.id });
  storage.setAgentStatus('HERMES', 'idle');

  return analysis;
}

export async function renderAndReviewCut(params: {
  cutId: string;
}): Promise<CutRecord> {
  const cut = storage.getCut(params.cutId);
  if (!cut) throw new Error('Corte não encontrado.');
  const video = storage.getVideo(cut.videoId);
  if (!video) throw new Error('Vídeo de origem não encontrado.');

  const sourcePath = path.join(UPLOADS_DIR, video.filename);
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Arquivo de vídeo original não existe no servidor.');
  }

  const settings = storage.getState().settings;
  const taskId = `task-cut-${cut.id.slice(0, 8)}`;

  storage.updateCut(cut.id, { status: 'rendering', errorMessage: undefined });

  // Optional Narration (NARRADOR)
  let narrationWavPath: string | null = null;
  let narrationAudioUrl: string | null = null;
  if (cut.narrationEnabled && cut.narrationText.trim().length > 0) {
    const narrStart = Date.now();
    storage.setAgentStatus('NARRADOR', 'active');
    const wavName = `narr-${cut.id}.wav`;
    const wavAbs = path.join(OUTPUTS_DIR, wavName);
    try {
      const ok = await generatePtBrNarrationWav(
        cut.narrationText,
        (cut.narrationVoice as StudioSettings['defaultNarratorVoice']) ||
          settings.defaultNarratorVoice,
        wavAbs
      );
      if (ok) {
        narrationWavPath = wavAbs;
        narrationAudioUrl = `/api/media/outputs/${wavName}`;
      }
      storage.recordAgentRun(
        'NARRADOR',
        taskId,
        `Síntese de narração PT-BR concluída (${cut.narrationVoice}).`,
        Date.now() - narrStart,
        true
      );
    } catch (err) {
      storage.recordAgentRun(
        'NARRADOR',
        taskId,
        `Erro na narração TTS: ${err instanceof Error ? err.message : String(err)}`,
        Date.now() - narrStart,
        false
      );
      throw err;
    }
  }

  // Real FFmpeg 9:16 Cut (EDITOR)
  const editorStart = Date.now();
  storage.setAgentStatus('EDITOR', 'active');
  const outMp4Name = `cut-${cut.id}.mp4`;
  const outSrtName = `cut-${cut.id}.srt`;
  const outThumbName = `cut-${cut.id}.jpg`;
  const outMp4Abs = path.join(OUTPUTS_DIR, outMp4Name);
  const outSrtAbs = path.join(OUTPUTS_DIR, outSrtName);
  const outThumbAbs = path.join(THUMBS_DIR, outThumbName);

  let renderedMeta;
  let frameSignature: number[] = [];
  try {
    renderedMeta = await renderVerticalCut({
      cutId: cut.id,
      sourcePath,
      sourceWidth: video.width,
      sourceHeight: video.height,
      sourceHasAudio: video.hasAudio,
      outputPath: outMp4Abs,
      srtPath: outSrtAbs,
      startSec: cut.startSec,
      endSec: cut.endSec,
      cropPan: cut.cropPan,
      captions: cut.captions,
      fontSize: settings.subtitleFontSize,
      narrationWavPath,
    });

    await extractThumbnail(
      sourcePath,
      outThumbAbs,
      cut.startSec + (cut.endSec - cut.startSec) * 0.35
    );
    frameSignature = await computeFrameSignature(sourcePath, cut.startSec, cut.endSec);

    storage.recordAgentRun(
      'EDITOR',
      taskId,
      `Renderizou MP4 9:16 (${renderedMeta.width}x${renderedMeta.height}, ${(renderedMeta.outputSizeBytes / 1024).toFixed(0)} KB).`,
      Date.now() - editorStart,
      true
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    storage.recordAgentRun('EDITOR', taskId, `Erro no FFmpeg: ${msg}`, Date.now() - editorStart, false);
    storage.updateCut(cut.id, { status: 'rejected', errorMessage: msg });
    throw err;
  }

  // Anti-Duplication & Quality Audit (REVISOR)
  const revisorStart = Date.now();
  storage.setAgentStatus('REVISOR', 'active');
  const dedupReport = evaluateAntiDuplication(
    {
      id: cut.id,
      videoId: cut.videoId,
      videoSha256: cut.videoSha256,
      startSec: cut.startSec,
      endSec: cut.endSec,
      transcript: cut.transcript,
      visualSummary: cut.visualSummary,
      frameSignature,
    },
    storage.getState().cuts,
    settings
  );

  storage.recordAgentRun(
    'REVISOR',
    taskId,
    dedupReport.passed
      ? `Corte "${cut.title}" aprovado na auditoria anti-duplicação.`
      : `Corte "${cut.title}" rejeitado por duplicação: ${dedupReport.reason}`,
    Date.now() - revisorStart,
    dedupReport.passed
  );

  // EXPORTADOR & ENTREGADOR verification
  const expStart = Date.now();
  storage.setAgentStatus('EXPORTADOR', 'active');
  storage.setAgentStatus('ENTREGADOR', 'active');
  const finalStatus: CutRecord['status'] = dedupReport.passed ? 'review' : 'rejected';

  const mp4Exists = fs.existsSync(outMp4Abs) && fs.statSync(outMp4Abs).size > 4096;
  const srtExists = fs.existsSync(outSrtAbs);
  if (!mp4Exists) {
    throw new Error(`Falha na verificação do arquivo MP4 de entrega para "${cut.title}".`);
  }

  storage.recordAgentRun(
    'EXPORTADOR',
    taskId,
    `Arquivo verificado (${(renderedMeta.outputSizeBytes / 1024).toFixed(0)} KB, SRT: ${srtExists ? 'sim' : 'não'}). Status: ${finalStatus}.`,
    Date.now() - expStart,
    true
  );

  storage.recordAgentRun(
    'ENTREGADOR',
    taskId,
    `Short "${cut.title}" pronto para prévia e download MP4 (${renderedMeta.width}x${renderedMeta.height}).`,
    Date.now() - expStart,
    true
  );

  storage.addAgentLog({
    fromAgent: 'REVISOR',
    toAgent: 'ENTREGADOR',
    taskId,
    action: dedupReport.passed ? 'LIBERAR_PARA_ENTREGA' : 'BLOQUEAR_DUPLICADO',
    payloadSummary: `${cut.title} · ${renderedMeta.width}x${renderedMeta.height} · ${dedupReport.reason}`,
    status: dedupReport.passed ? 'ok' : 'warning',
    latencyMs: Date.now() - editorStart,
  });

  const updated = storage.updateCut(cut.id, {
    durationSec: renderedMeta.durationSec,
    width: renderedMeta.width,
    height: renderedMeta.height,
    outputSizeBytes: renderedMeta.outputSizeBytes,
    outputUrl: `/api/media/outputs/${outMp4Name}`,
    srtUrl: `/api/media/outputs/${outSrtName}`,
    thumbnailUrl: fs.existsSync(outThumbAbs) ? `/api/media/thumbs/${outThumbName}` : null,
    narrationAudioUrl,
    frameSignature,
    deduplicationReport: dedupReport,
    status: finalStatus,
    reviewNotes: dedupReport.passed
      ? 'Pronto para visualização, aprovação e download MP4.'
      : dedupReport.reason,
    renderedAt: new Date().toISOString(),
  });

  return updated!;
}

/**
 * Full 3-Cut Pipeline (ETAPA 1 -> ETAPA 2 -> ETAPA 3)
 */
export async function runThreeCutPipeline(
  videoId: string,
  options?: { enableNarration?: boolean }
): Promise<{ analysis: VideoAnalysis; cuts: CutRecord[] }> {
  const video = storage.getVideo(videoId);
  if (!video) throw new Error('Vídeo não encontrado.');

  const taskId = `pipeline-${videoId.slice(0, 8)}`;
  storage.setAgentStatus('HERMES', 'active');

  try {
    let analysis = storage.getAnalysisByVideo(videoId);
    if (!analysis || analysis.events.length === 0) {
      analysis = await analyzeVideoOnly(videoId);
    }

    storage.updateVideo(videoId, { status: 'cutting', errorMessage: undefined });

    // SELETOR picks 3 independent highlights
    const selectorStart = Date.now();
    storage.setAgentStatus('SELETOR', 'active');
    const selectedEvents = selectThreeIndependentHighlights(analysis.events, video.durationSec);

    storage.recordAgentRun(
      'SELETOR',
      taskId,
      `Selecionou ${selectedEvents.length} momentos independentes sem sobreposição.`,
      Date.now() - selectorStart,
      selectedEvents.length > 0
    );

    if (selectedEvents.length === 0) {
      throw new Error(
        'Não foram identificados momentos reais suficientes no vídeo para gerar cortes independentes.'
      );
    }

    storage.addAgentLog({
      fromAgent: 'SELETOR',
      toAgent: 'EDITOR',
      taskId,
      action: 'ENVIAR_LOTE_CORTES',
      payloadSummary: `${selectedEvents.length} trechos selecionados para corte 9:16 real`,
      status: 'ok',
      latencyMs: Date.now() - selectorStart,
    });

    const producedCuts: CutRecord[] = [];
    for (const evt of selectedEvents) {
      const cutId = `${video.id.slice(0, 6)}-${crypto.randomUUID().slice(0, 6)}`;
      const captions = await generatePtBrCaptionsForCut({
        title: evt.title,
        startSec: evt.startSec,
        endSec: evt.endSec,
        dialogueTranscript: evt.dialogueTranscript,
        visualDescription: evt.visualDescription,
        suggestedHook: evt.suggestedHook,
      });

      let narrationText = '';
      if (options?.enableNarration) {
        narrationText = await generateText({
          systemInstruction:
            storage.getAgent('NARRADOR')?.systemInstruction ??
            'Crie uma frase curta de narração em PT-BR para abrir o vídeo.',
          prompt: `Escreva apenas 1 frase curta (máximo 14 palavras) em PT-BR para narrar o início deste corte: "${evt.title}" — ${evt.visualDescription}`,
        });
      }

      const draftCut: CutRecord = {
        id: cutId,
        videoId: video.id,
        videoName: video.originalName,
        videoSha256: video.sha256,
        eventId: evt.id,
        title: evt.title,
        category: evt.category,
        startSec: evt.startSec,
        endSec: evt.endSec,
        durationSec: Math.round((evt.endSec - evt.startSec) * 100) / 100,
        cropPan: 0,
        transcript: evt.dialogueTranscript || evt.visualDescription,
        visualSummary: evt.visualDescription,
        captions,
        narrationEnabled: Boolean(options?.enableNarration),
        narrationText,
        narrationVoice: storage.getState().settings.defaultNarratorVoice,
        narrationAudioUrl: null,
        outputUrl: null,
        srtUrl: null,
        thumbnailUrl: null,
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

      storage.addCut(draftCut);
      const rendered = await renderAndReviewCut({ cutId: draftCut.id });
      producedCuts.push(rendered);
    }

    storage.updateVideo(videoId, { status: 'completed', errorMessage: undefined });
    storage.recordAgentRun(
      'HERMES',
      taskId,
      `Pipeline concluído para ${video.originalName}: ${producedCuts.length} cortes processados.`,
      0,
      true
    );

    return { analysis, cuts: producedCuts };
  } catch (err) {
    const msg = formatGeminiError(err);
    storage.updateVideo(videoId, { status: 'error', errorMessage: msg });
    storage.setAgentStatus('HERMES', 'idle');
    throw err;
  }
}

/**
 * RADAR: Automatic YouTube Data API v3 search orchestrated by HERMES
 */
export async function runRadarDiscovery(
  query?: string,
  options?: { forwardToHermesChat?: boolean }
): Promise<{
  results: RadarResult[];
  skippedDuplicates: number;
  liveCount: number;
  queryUsed: string;
}> {
  const startMs = Date.now();
  const taskId = `radar-${Date.now()}`;
  storage.setAgentStatus('HERMES', 'active');
  storage.setAgentStatus('RADAR', 'active');

  storage.addAgentLog({
    fromAgent: 'HERMES',
    toAgent: 'RADAR',
    taskId,
    action: 'PESQUISAR_YOUTUBE_GTA6',
    payloadSummary: `Buscar lives e gameplays via YouTube Data API v3 (consulta: "${query?.trim() || 'GTA 6 gameplay live'}")`,
    status: 'ok',
    latencyMs: 0,
  });

  try {
    const existingIds = new Set(storage.getState().radarResults.map((r) => r.id));
    const searchOut = await searchGta6YouTubeVideos({
      query,
      maxResults: 8,
      existingIds,
    });

    storage.saveRadarResults(searchOut.results);
    storage.recordAgentRun(
      'RADAR',
      taskId,
      `Encontrou ${searchOut.results.length} vídeos únicos (${searchOut.liveCount} ao vivo) para "${searchOut.queryUsed}" (${searchOut.skippedDuplicates} duplicados ignorados).`,
      Date.now() - startMs,
      true
    );
    storage.recordAgentRun(
      'HERMES',
      taskId,
      `Recebeu ${searchOut.results.length} resultados do RADAR (${searchOut.liveCount} transmissões ao vivo) para "${searchOut.queryUsed}".`,
      Date.now() - startMs,
      true,
      {
        queryUsed: searchOut.queryUsed,
        total: searchOut.results.length,
        liveCount: searchOut.liveCount,
      }
    );
    storage.addAgentLog({
      fromAgent: 'RADAR',
      toAgent: 'HERMES',
      taskId,
      action: 'RETORNAR_RESULTADOS_RADAR',
      payloadSummary: `${searchOut.results.length} resultados reais (${searchOut.liveCount} ao vivo) encaminhados ao HERMES (sem bypass de DRM).`,
      status: 'ok',
      latencyMs: Date.now() - startMs,
    });

    if (options?.forwardToHermesChat !== false) {
      storage.addHermesMessage({
        role: 'hermes',
        text: `RADAR concluiu a pesquisa real na YouTube Data API v3 para "${searchOut.queryUsed}": ${searchOut.results.length} resultados retornados (${searchOut.liveCount} transmissão(ões) ao vivo identificada(s), ${searchOut.skippedDuplicates} duplicado(s) filtrado(s)). Os metadados estão anexados abaixo. Envie um arquivo autorizado em Upload para iniciar ANALISAR → CORTAR → ENTREGAR.`,
        inputModality: 'text',
        radarResults: searchOut.results,
        suggestedActions: [
          {
            id: `sact-radar-upload-${Date.now()}`,
            label: 'Enviar vídeo autorizado',
            actionType: 'navigate',
            targetView: 'upload',
          },
          {
            id: `sact-radar-orch-${Date.now()}`,
            label: 'Executar Orquestração Total',
            actionType: 'orchestrate_all',
          },
        ],
      });
    }

    storage.setAgentStatus('HERMES', 'idle');
    return searchOut;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    storage.recordAgentRun('RADAR', taskId, `Falha/bloqueio no RADAR: ${msg}`, Date.now() - startMs, false);
    storage.addAgentLog({
      fromAgent: 'RADAR',
      toAgent: 'HERMES',
      taskId,
      action: 'BLOQUEIO_RADAR',
      payloadSummary: msg,
      status: 'warning',
      latencyMs: Date.now() - startMs,
    });
    storage.setAgentStatus('HERMES', 'idle');
    throw err;
  }
}

/**
 * HERMES Single-Command Central Orchestrator:
 * PROCURAR (RADAR) -> ACESSO À MÍDIA -> ANALISAR (ANALISTA/TRANSCRITOR/SELETOR)
 * -> CORTAR (LEGENDADOR/EDITOR/REVISOR) -> ENTREGAR (ENTREGADOR)
 */
export async function orchestrateFactoryFlow(params: {
  command?: string;
  videoId?: string;
  radarQuery?: string;
  enableNarration?: boolean;
  skipRadar?: boolean;
}): Promise<{
  stages: PipelineStageState[];
  radarResults: RadarResult[];
  videoId: string | null;
  analysis: VideoAnalysis | null;
  cuts: CutRecord[];
  summaryText: string;
}> {
  const nowIso = () => new Date().toISOString();
  const taskId = `orch-${Date.now()}`;
  const stages: PipelineStageState[] = [
    { stage: 'PROCURAR', agent: 'RADAR', status: 'pending', message: 'Aguardando pesquisa...', updatedAt: nowIso() },
    { stage: 'ANALISAR', agent: 'ANALISTA', status: 'pending', message: 'Aguardando mídia autorizada...', updatedAt: nowIso() },
    { stage: 'CORTAR', agent: 'EDITOR', status: 'pending', message: 'Aguardando análise...', updatedAt: nowIso() },
    { stage: 'ENTREGAR', agent: 'ENTREGADOR', status: 'pending', message: 'Aguardando cortes...', updatedAt: nowIso() },
  ];
  const updateStage = (
    stage: PipelineStageState['stage'],
    status: PipelineStageState['status'],
    message: string
  ) => {
    const item = stages.find((s) => s.stage === stage);
    if (item) {
      item.status = status;
      item.message = message;
      item.updatedAt = nowIso();
    }
  };

  storage.setAgentStatus('HERMES', 'active');
  let radarResults: RadarResult[] = storage.getState().radarResults.slice(0, 6);

  try {
    // 1. PROCURAR (RADAR)
    if (!params.skipRadar) {
      updateStage('PROCURAR', 'running', 'Pesquisando lives e gameplays de GTA 6 no YouTube...');
      if (!isYouTubeConfigured()) {
        updateStage(
          'PROCURAR',
          'blocked',
          'YOUTUBE_API_KEY não configurada no servidor. Configure em Settings > Secrets para busca automática no YouTube; o envio manual autorizado continua ativo.'
        );
        storage.addAgentLog({
          fromAgent: 'HERMES',
          toAgent: 'RADAR',
          taskId,
          action: 'VERIFICAR_YOUTUBE_API',
          payloadSummary: 'YOUTUBE_API_KEY ausente — etapa RADAR bloqueada; verificando mídia autorizada local.',
          status: 'warning',
          latencyMs: 0,
        });
      } else {
        try {
          const found = await runRadarDiscovery(params.radarQuery || 'GTA 6 gameplay live', {
            forwardToHermesChat: false,
          });
          radarResults = found.results;
          updateStage(
            'PROCURAR',
            'completed',
            `${found.results.length} vídeos encontrados (${found.liveCount} ao vivo) para "${found.queryUsed}".`
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          updateStage('PROCURAR', 'error', msg);
        }
      }
    } else {
      updateStage('PROCURAR', 'completed', 'Pesquisa ignorada a pedido do operador.');
    }

    // 2. ACESSO À MÍDIA AUTORIZADA
    const targetVideo =
      (params.videoId ? storage.getVideo(params.videoId) : undefined) ??
      storage.getState().videos[0];
    const targetPath = targetVideo ? path.join(UPLOADS_DIR, targetVideo.filename) : null;

    if (!targetVideo || !targetPath || !fs.existsSync(targetPath)) {
      const blockReason =
        'Nenhuma fonte de mídia autorizada enviada no servidor. A pesquisa no YouTube retorna apenas links e metadados (não contornamos DRM ou restrições). Envie um arquivo de vídeo autorizado no painel Upload para executar ANALISAR → CORTAR → ENTREGAR.';
      updateStage('ANALISAR', 'blocked', blockReason);
      updateStage('CORTAR', 'blocked', 'Aguardando vídeo autorizado para processamento FFmpeg.');
      updateStage('ENTREGAR', 'blocked', 'Sem MP4s gerados ainda.');

      storage.addAgentLog({
        fromAgent: 'HERMES',
        toAgent: 'OPERADOR_HUMANO',
        taskId,
        action: 'SOLICITAR_MIDIA_AUTORIZADA',
        payloadSummary: blockReason,
        status: 'warning',
        latencyMs: 0,
      });
      storage.setAgentStatus('HERMES', 'idle');
      return {
        stages,
        radarResults,
        videoId: null,
        analysis: null,
        cuts: [],
        summaryText: blockReason,
      };
    }

    // 3. ANALISAR + 4. CORTAR (with verified retry on transient error)
    updateStage('ANALISAR', 'running', `Analisando áudio e frames reais de ${targetVideo.originalName}...`);
    storage.addAgentLog({
      fromAgent: 'HERMES',
      toAgent: 'ANALISTA',
      taskId,
      action: 'INICIAR_ANALISE_ORQUESTRADA',
      payloadSummary: `Processando mídia autorizada: ${targetVideo.originalName} (${targetVideo.durationSec.toFixed(1)}s)`,
      status: 'ok',
      latencyMs: 0,
    });

    let pipelineResult: { analysis: VideoAnalysis; cuts: CutRecord[] } | null = null;
    let lastPipeErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        pipelineResult = await runThreeCutPipeline(targetVideo.id, {
          enableNarration: Boolean(params.enableNarration),
        });
        break;
      } catch (err) {
        lastPipeErr = err;
        const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
        const retryable =
          raw.includes('alta demanda') ||
          raw.includes('timeout') ||
          raw.includes('temporária') ||
          raw.includes('limite');
        if (!retryable || attempt === 1) {
          throw err;
        }
        storage.addAgentLog({
          fromAgent: 'HERMES',
          toAgent: 'ANALISTA',
          taskId,
          action: 'TENTAR_NOVAMENTE_FLUXO',
          payloadSummary: `Falha temporária detectada; executando nova tentativa automática (${attempt + 2}/2).`,
          status: 'warning',
          latencyMs: 0,
        });
      }
    }

    if (!pipelineResult) {
      throw lastPipeErr instanceof Error ? lastPipeErr : new Error('Falha no pipeline.');
    }

    updateStage(
      'ANALISAR',
      'completed',
      `${pipelineResult.analysis.events.length} acontecimentos reais detectados (${pipelineResult.analysis.modelUsed}).`
    );

    const verifiedCuts = pipelineResult.cuts.filter((c) => {
      if (!c.outputUrl) return false;
      const abs = path.join(OUTPUTS_DIR, path.basename(c.outputUrl));
      return fs.existsSync(abs) && fs.statSync(abs).size > 4096 && c.width === 1080 && c.height === 1920;
    });

    if (verifiedCuts.length === 0) {
      updateStage('CORTAR', 'error', 'Nenhum arquivo MP4 9:16 válido foi verificado após o FFmpeg.');
      updateStage('ENTREGAR', 'error', 'Entrega bloqueada pela verificação de integridade.');
      throw new Error('Verificação de entrega falhou: nenhum MP4 9:16 válido encontrado.');
    }

    updateStage(
      'CORTAR',
      'completed',
      `${verifiedCuts.length} Shorts 9:16 (1080x1920) com áudio original e legendas PT-BR gerados e auditados.`
    );

    storage.addAgentLog({
      fromAgent: 'ENTREGADOR',
      toAgent: 'HERMES',
      taskId,
      action: 'CONFIRMAR_ENTREGA_SHORTS',
      payloadSummary: `${verifiedCuts.length} MP4s verificados disponíveis para prévia e download individual.`,
      status: 'ok',
      latencyMs: 0,
    });
    updateStage(
      'ENTREGAR',
      'completed',
      `${verifiedCuts.length} Shorts liberados com prévia e botão de download MP4 individual.`
    );

    storage.setAgentStatus('HERMES', 'idle');
    return {
      stages,
      radarResults,
      videoId: targetVideo.id,
      analysis: pipelineResult.analysis,
      cuts: verifiedCuts,
      summaryText: `Fluxo orquestrado concluído para "${targetVideo.originalName}": ${verifiedCuts.length} Shorts 9:16 (1080x1920) com áudio original e legendas em português brasileiro prontos para prévia e download abaixo.`,
    };
  } catch (err) {
    const msg = formatGeminiError(err);
    const activeStage = stages.find((s) => s.status === 'running');
    if (activeStage) {
      updateStage(activeStage.stage, 'error', msg);
    }
    storage.setAgentStatus('HERMES', 'idle');
    throw err;
  }
}

/**
 * Multimodal Chat Hermes (Central Orchestrator & Creative Studio Panel)
 */
export async function handleHermesChat(params: {
  text: string;
  imageFile?: { path: string; mimeType: string; publicUrl: string } | null;
  audioFile?: { path: string; mimeType: string } | null;
}): Promise<{
  userMessageId: string;
  hermesReply: ReturnType<typeof storage.addHermesMessage>;
}> {
  const startMs = Date.now();
  storage.setAgentStatus('HERMES', 'active');

  try {
    let spokenTranscript = '';
    if (params.audioFile) {
      storage.setAgentStatus('TRANSCRITOR', 'active');
      spokenTranscript = await transcribeAudioFile(
        params.audioFile.path,
        params.audioFile.mimeType,
        'Transcreva o comando de voz do operador do estúdio em português brasileiro.'
      );
      storage.recordAgentRun(
        'TRANSCRITOR',
        `voice-${Date.now()}`,
        `Comando de voz transcrito: "${spokenTranscript.slice(0, 80)}"`,
        Date.now() - startMs,
        true
      );
    }

    const combinedUserText = [params.text.trim(), spokenTranscript]
      .filter(Boolean)
      .join('\n')
      .trim();

    const modality: 'text' | 'voice' | 'image' | 'multimodal' =
      params.imageFile && (params.audioFile || params.text)
        ? 'multimodal'
        : params.imageFile
          ? 'image'
          : params.audioFile
            ? 'voice'
            : 'text';

    const userMsg = storage.addHermesMessage({
      role: 'user',
      text: combinedUserText || 'Analisar mídia enviada.',
      inputModality: modality,
      imageUrl: params.imageFile?.publicUrl,
      audioTranscript: spokenTranscript || undefined,
    });

    const db = storage.getState();
    const contextDigest = {
      youtubeConfigured: isYouTubeConfigured(),
      radarResultsCount: db.radarResults.length,
      videosCount: db.videos.length,
      latestVideo: db.videos[0]
        ? {
            id: db.videos[0].id,
            name: db.videos[0].originalName,
            durationSec: db.videos[0].durationSec,
            status: db.videos[0].status,
          }
        : null,
      cutsTotal: db.cuts.length,
      cutsApproved: db.cuts.filter((c) => c.status === 'approved').length,
      cutsReview: db.cuts.filter((c) => c.status === 'review').length,
      cutsRejected: db.cuts.filter((c) => c.status === 'rejected').length,
      agentsCount: db.agents.length,
      agentNames: db.agents.map((a) => `${a.name} (${a.version})`),
    };

    let imagePart: { mimeType: string; dataBase64: string } | null = null;
    if (params.imageFile && fs.existsSync(params.imageFile.path)) {
      imagePart = {
        mimeType: params.imageFile.mimeType,
        dataBase64: fs.readFileSync(params.imageFile.path).toString('base64'),
      };
    }

    const hermesAgent = storage.getAgent('HERMES');
    const structured = await generateStructuredJson<{
      intent: 'chat' | 'radar_search' | 'orchestrate_full' | 'analyze_only' | 'autonomous_cycle';
      radarQuery?: string;
      reply: string;
      visualAnalysis?: string;
      suggestedActions: Array<{
        label: string;
        actionType:
          | 'navigate'
          | 'run_pipeline'
          | 'orchestrate_all'
          | 'search_radar'
          | 'create_agent'
          | 'check_duplicates'
          | 'propose_upgrade'
          | 'send_prompt'
          | 'run_autonomous_cycle'
          | 'audit_source'
          | 'contact_source';
        targetView?:
          | 'dashboard'
          | 'hermes'
          | 'agents'
          | 'upload'
          | 'analysis'
          | 'editor'
          | 'history'
          | 'settings';
        videoId?: string;
        agentId?: string;
        prompt?: string;
      }>;
    }>({
      systemInstruction: `${hermesAgent?.systemInstruction ?? ''}
Você atua como o ORQUESTRADOR CENTRAL da FÁBRICA DE CORTES GTA 6 DARK e PAINEL MULTIMODAL.
Classifique a intenção real do operador no campo "intent":
- "orchestrate_full": quando o operador pedir para executar o fluxo completo (PROCURAR -> ANALISAR -> CORTAR -> ENTREGAR), produzir os 3 cortes automáticos ou rodar a fábrica inteira por comando único (e NÃO houver imagem anexada).
- "autonomous_cycle": quando o operador pedir especificamente para rodar o ciclo autônomo do RADAR e CONTATO, investigar fontes/canais, auditar direitos, contatar criadores ou buscar matéria-prima de forma autônoma.
- "radar_search": quando o operador pedir especificamente para procurar/pesquisar vídeos ou lives de GTA 6 no YouTube (sem pedir cortes ainda). Informe também "radarQuery".
- "analyze_only": quando pedir apenas para analisar o vídeo já enviado sem cortar ainda.
- "chat": perguntas gerais, auditorias, criação de agentes ou quando houver imagem anexada (faça análise visual avançada em "visualAnalysis").

Sempre forneça 2 a 4 botões de ação (suggestedActions) usando ESTRITAMENTE:
- actionType válido: "navigate", "orchestrate_all", "search_radar", "run_pipeline", "create_agent", "check_duplicates", "propose_upgrade", "send_prompt", "run_autonomous_cycle", "audit_source" ou "contact_source".
- targetView válido (quando actionType="navigate"): "dashboard", "hermes", "agents", "upload", "analysis", "editor", "history" ou "settings".`,
      prompt: `Estado atual do estúdio:
${JSON.stringify(contextDigest, null, 2)}

Comando/mensagem do operador:
"${combinedUserText || 'Analise a imagem enviada e sugira as melhores ações criativas.'}"

Responda em português brasileiro.`,
      imagePart,
      schema: {
        type: Type.OBJECT,
        required: ['intent', 'reply', 'suggestedActions'],
        properties: {
          intent: { type: Type.STRING },
          radarQuery: { type: Type.STRING },
          reply: { type: Type.STRING },
          visualAnalysis: { type: Type.STRING },
          suggestedActions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                actionType: { type: Type.STRING },
                targetView: { type: Type.STRING },
                videoId: { type: Type.STRING },
                agentId: { type: Type.STRING },
                prompt: { type: Type.STRING },
              },
            },
          },
        },
      },
    });

    const intent = imagePart ? 'chat' : structured.intent;
    let attachedRadar: RadarResult[] | undefined;
    let attachedCutIds: string[] | undefined;
    let attachedStages: PipelineStageState[] | undefined;
    let finalReplyText = structured.reply || 'Pronto para executar a próxima ação no estúdio.';

    // Execute real orchestrated agent actions when commanded
    if (intent === 'autonomous_cycle') {
      try {
        const report = await executeAutonomousRadarCycle({
          query: structured.radarQuery || 'GTA 6 gameplay live',
        });
        attachedRadar = report.radarResults;
        finalReplyText = `[CICLO AUTÔNOMO CONCLUÍDO]\n${report.summaryText}\n\n• Fontes no radar: ${report.radarResults.length}\n• Novas fontes encontradas: ${report.newSourcesFound}\n• Fontes auditadas: ${report.sourcesAudited}\n• Contatos preparados/registrados: ${report.contactsDispatched}\n• Prontas para produção: ${report.verifiedReadyForProduction}\n\nNota de Segurança: O silêncio nunca é considerado consentimento. A edição só é liberada com autorização comercial escrita e verificada ou via upload autorizado pelo operador.`;
      } catch (err) {
        finalReplyText = `Falha na execução do ciclo autônomo do RADAR: ${formatGeminiError(err)}`;
      }
    } else if (intent === 'radar_search') {
      try {
        const radarOut = await runRadarDiscovery(structured.radarQuery || 'GTA 6 gameplay live', {
          forwardToHermesChat: false,
        });
        attachedRadar = radarOut.results;
        finalReplyText = `RADAR concluiu a pesquisa real na YouTube Data API v3 para "${radarOut.queryUsed}": ${radarOut.results.length} vídeos únicos listados abaixo (${radarOut.liveCount} transmissão(ões) ao vivo identificada(s)). Lembrando que links do YouTube não autorizam download direto — para produzir os cortes 9:16, envie um arquivo autorizado em Upload de Vídeos.`;
      } catch (err) {
        finalReplyText = `RADAR encontrou um bloqueio real: ${err instanceof Error ? err.message : String(err)}`;
      }
    } else if (intent === 'orchestrate_full') {
      try {
        const orch = await orchestrateFactoryFlow({
          command: combinedUserText,
          radarQuery: structured.radarQuery,
        });
        attachedStages = orch.stages;
        attachedRadar = orch.radarResults.length > 0 ? orch.radarResults : undefined;
        attachedCutIds = orch.cuts.length > 0 ? orch.cuts.map((c) => c.id) : undefined;
        finalReplyText = orch.summaryText;
        if (!orch.videoId) {
          structured.suggestedActions = [
            {
              label: 'Enviar vídeo autorizado',
              actionType: 'navigate',
              targetView: 'upload',
            },
            ...(structured.suggestedActions ?? []).slice(0, 2),
          ];
        }
      } catch (err) {
        const errText = formatGeminiError(err);
        finalReplyText = `Falha controlada na orquestração do fluxo: ${errText}`;
      }
    } else if (intent === 'analyze_only') {
      const latest = storage.getState().videos[0];
      if (!latest) {
        finalReplyText =
          'Não há vídeo autorizado enviado no momento para o ANALISTA processar. Envie um arquivo de gameplay em Upload de vídeos para iniciar a análise.';
      } else {
        try {
          const analysis = await analyzeVideoOnly(latest.id);
          finalReplyText = `ANALISTA e TRANSCRITOR concluíram a leitura de "${latest.originalName}" (${analysis.modelUsed}): ${analysis.events.length} acontecimentos reais detectados com timestamps exatos. Abra a Central de Análise ou comande o corte de 3 Shorts.`;
        } catch (err) {
          finalReplyText = `ANALISTA encontrou um erro ao analisar "${latest.originalName}": ${formatGeminiError(err)}`;
        }
      }
    }

    const validViews = new Set([
      'dashboard',
      'hermes',
      'agents',
      'upload',
      'analysis',
      'editor',
      'history',
      'settings',
    ]);
    const viewAliases: Record<string, HermesSuggestedAction['targetView']> = {
      videos: 'upload',
      video: 'upload',
      cuts: 'editor',
      corte: 'editor',
      analise: 'analysis',
      agente: 'agents',
      historico: 'history',
      config: 'settings',
    };

    const allowedActionTypes = new Set([
      'navigate',
      'run_pipeline',
      'orchestrate_all',
      'search_radar',
      'create_agent',
      'check_duplicates',
      'propose_upgrade',
      'send_prompt',
      'run_autonomous_cycle',
      'audit_source',
      'contact_source',
    ]);

    const validVideoIds = new Set(storage.getState().videos.map((v) => v.id));
    const validAgentIds = new Set(storage.getState().agents.map((ag) => ag.id));

    let actions: HermesSuggestedAction[] = (structured.suggestedActions ?? [])
      .slice(0, 4)
      .map((a, idx) => {
        const rawType = String(a.actionType || 'navigate');
        const normalizedType: HermesSuggestedAction['actionType'] =
          rawType === 'prompt'
            ? 'send_prompt'
            : allowedActionTypes.has(rawType)
              ? (rawType as HermesSuggestedAction['actionType'])
              : 'navigate';

        const rawView = String(a.targetView || '').toLowerCase();
        const normalizedView = validViews.has(rawView)
          ? (rawView as HermesSuggestedAction['targetView'])
          : viewAliases[rawView];

        const rawVideoId = String(a.videoId ?? '').trim();
        const rawAgentId = String(a.agentId ?? '').trim();

        return {
          id: `sact-${Date.now()}-${idx}`,
          label: String(a.label || 'Abrir painel').trim().slice(0, 60),
          actionType: normalizedType,
          targetView: normalizedView ?? (normalizedType === 'navigate' ? 'upload' : undefined),
          videoId: validVideoIds.has(rawVideoId) ? rawVideoId : undefined,
          agentId: validAgentIds.has(rawAgentId) ? rawAgentId : undefined,
          prompt: a.prompt ? String(a.prompt).trim().slice(0, 220) : undefined,
        };
      });

    if (attachedCutIds && attachedCutIds.length > 0) {
      actions = [
        {
          id: `sact-${Date.now()}-editor`,
          label: 'Abrir Editor dos 3 Shorts',
          actionType: 'navigate',
          targetView: 'editor',
        },
        {
          id: `sact-${Date.now()}-history`,
          label: 'Histórico Anti-Duplicação',
          actionType: 'navigate',
          targetView: 'history',
        },
        {
          id: `sact-${Date.now()}-upload`,
          label: 'Enviar novo vídeo',
          actionType: 'navigate',
          targetView: 'upload',
        },
      ];
    }

    const hermesReply = storage.addHermesMessage({
      role: 'hermes',
      text: finalReplyText,
      inputModality: modality,
      visualAnalysis: structured.visualAnalysis || undefined,
      radarResults: attachedRadar,
      deliveredCutIds: attachedCutIds,
      pipelineStages: attachedStages,
      suggestedActions: actions,
    });

    storage.recordAgentRun(
      'HERMES',
      `chat-${Date.now()}`,
      `Atendeu comando (${intent}/${modality}) e coordenou resposta no estúdio.`,
      Date.now() - startMs,
      true
    );
    storage.setAgentStatus('HERMES', 'idle');

    return { userMessageId: userMsg.id, hermesReply };
  } catch (err) {
    storage.setAgentStatus('TRANSCRITOR', 'idle');
    storage.setAgentStatus('RADAR', 'idle');
    storage.setAgentStatus('HERMES', 'idle');
    throw err;
  }
}

/**
 * HERMES Autonomous Agent Creation
 */
export async function createAutonomousAgent(params: {
  name: string;
  role: string;
  objective: string;
}): Promise<AgentProfile> {
  const startMs = Date.now();
  storage.setAgentStatus('HERMES', 'active');

  const safeId = params.name
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9_]/g, '_')
    .slice(0, 24);

  if (!safeId || storage.getAgent(safeId)) {
    storage.setAgentStatus('HERMES', 'idle');
    throw new Error('Nome de agente inválido ou já existente.');
  }

  const recentMemory = storage
    .getState()
    .agentLogs.slice(0, 8)
    .map((l) => `${l.fromAgent}->${l.toAgent}: ${l.payloadSummary}`)
    .join('\n');

  let generated: { description: string; systemInstruction: string };
  try {
    generated = await generateStructuredJson<{
      description: string;
      systemInstruction: string;
    }>({
      systemInstruction:
        'Você é HERMES, arquiteto de agentes do estúdio FÁBRICA DE CORTES GTA 6 DARK. Crie instruções técnicas objetivas em português brasileiro.',
      prompt: `Crie um novo agente especializado com contexto compartilhado do estúdio:
Nome: ${safeId}
Papel: ${params.role}
Objetivo: ${params.objective}
Contexto recente do estúdio:
${recentMemory || 'Estúdio recém-inicializado.'}`,
      schema: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          systemInstruction: { type: Type.STRING },
        },
      },
    });
  } catch (err) {
    storage.setAgentStatus('HERMES', 'idle');
    throw err;
  }

  const newAgent: AgentProfile = {
    id: safeId,
    name: safeId,
    role: params.role,
    description: generated.description || params.objective,
    systemInstruction: generated.systemInstruction || params.objective,
    model: 'gemini-4-hydrogen',
    status: 'idle',
    version: '1.0.0',
    isCustom: true,
    workingMemory: [
      {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        taskId: 'init',
        summary: `Agente criado por HERMES com objetivo: ${params.objective}`,
      },
    ],
    metrics: { tasksCompleted: 0, tasksFailed: 0, avgLatencyMs: 0, lastRunAt: null },
    stagingUpgrade: null,
  };

  storage.upsertAgent(newAgent);
  storage.addAgentLog({
    fromAgent: 'HERMES',
    toAgent: safeId,
    taskId: `spawn-${safeId}`,
    action: 'CRIAR_AGENTE_COM_CONTEXTO',
    payloadSummary: `Novo agente "${safeId}" (${params.role}) inicializado.`,
    status: 'ok',
    latencyMs: Date.now() - startMs,
  });
  storage.recordAgentRun(
    'HERMES',
    `spawn-${safeId}`,
    `Criou novo agente ${safeId}.`,
    Date.now() - startMs,
    true
  );

  return newAgent;
}

/**
 * HERMES Self-Improvement: Propose -> Test Isolated -> Human Approval
 */
export async function proposeAgentImprovement(agentId: string): Promise<AgentProfile> {
  const agent = storage.getAgent(agentId);
  if (!agent) throw new Error('Agente não encontrado.');

  const startMs = Date.now();
  storage.setAgentStatus('HERMES', 'active');

  const parts = agent.version.split('.').map(Number);
  const nextVersion = `${parts[0] || 1}.${(parts[1] || 0) + 1}.0`;

  const memoryDump = agent.workingMemory
    .slice(0, 6)
    .map((m) => `- ${m.summary}`)
    .join('\n');

  const proposal = await generateStructuredJson<{
    proposedInstruction: string;
    rationale: string;
  }>({
    systemInstruction:
      'Você é HERMES. Analise o desempenho e a instrução atual de um agente para propor uma melhoria concreta de precisão, sem alterar produção.',
    prompt: `Agente: ${agent.name} (${agent.role})
Versão atual: ${agent.version}
Métricas: ${agent.metrics.tasksCompleted} concluídas, ${agent.metrics.tasksFailed} falhas, latência média ${agent.metrics.avgLatencyMs}ms.
Instrução atual:
"${agent.systemInstruction}"
Memória recente:
${memoryDump || '(Sem execuções anteriores ainda)'}

Proponha uma versão aprimorada da instrução de sistema para aumentar precisão e evitar erros ou duplicações.`,
    schema: {
      type: Type.OBJECT,
      properties: {
        proposedInstruction: { type: Type.STRING },
        rationale: { type: Type.STRING },
      },
    },
  });

  agent.stagingUpgrade = {
    id: crypto.randomUUID(),
    proposedVersion: nextVersion,
    proposedInstruction: proposal.proposedInstruction || agent.systemInstruction,
    rationale: proposal.rationale || 'Refinamento de diretrizes operacionais.',
    createdAt: new Date().toISOString(),
  };

  storage.upsertAgent(agent);
  storage.addAgentLog({
    fromAgent: 'HERMES',
    toAgent: agent.id,
    taskId: `upgrade-prop-${agent.id}`,
    action: 'PROPOR_MELHORIA_STAGING',
    payloadSummary: `Versão candidata ${nextVersion} preparada para testes isolados (produção inalterada).`,
    status: 'ok',
    latencyMs: Date.now() - startMs,
  });
  storage.setAgentStatus('HERMES', 'idle');

  return agent;
}

export async function testAgentUpgradeIsolated(
  agentId: string,
  scenario?: string
): Promise<AgentProfile> {
  const agent = storage.getAgent(agentId);
  if (!agent || !agent.stagingUpgrade) {
    throw new Error('Nenhuma melhoria em staging encontrada para este agente.');
  }

  const testScenario =
    scenario?.trim() ||
    `Cenário de validação para ${agent.name} (${agent.role}): avaliar um trecho de 18s de perseguição noturna em Leonida com diálogo rápido e ruído de sirene, garantindo zero duplicação e legenda PT-BR legível.`;

  const prevStatus = agent.status;
  storage.setAgentStatus(agent.id, 'testing');

  try {
    const [v1Output, v2Output] = await Promise.all([
      generateText({
        systemInstruction: agent.systemInstruction,
        prompt: `Responda de forma concisa em 3 linhas como você executaria este cenário:\n${testScenario}`,
      }),
      generateText({
        systemInstruction: agent.stagingUpgrade.proposedInstruction,
        prompt: `Responda de forma concisa em 3 linhas como você executaria este cenário:\n${testScenario}`,
      }),
    ]);

    const evaluation = await generateStructuredJson<{ passed: boolean; notes: string }>({
      systemInstruction:
        'Você é HERMES avaliando um teste isolado A/B entre v1 (produção) e v2 (staging). Seja rigoroso.',
      prompt: `Cenário: ${testScenario}\n\nSaída v1 (${agent.version}):\n${v1Output}\n\nSaída v2 (${agent.stagingUpgrade.proposedVersion}):\n${v2Output}`,
      schema: {
        type: Type.OBJECT,
        properties: {
          passed: { type: Type.BOOLEAN },
          notes: { type: Type.STRING },
        },
      },
    });

    agent.stagingUpgrade.testResult = {
      testedAt: new Date().toISOString(),
      scenario: testScenario,
      v1Output,
      v2Output,
      passed: Boolean(evaluation.passed),
      notes: evaluation.notes || 'Teste isolado concluído.',
    };
    agent.status = prevStatus === 'testing' ? 'idle' : prevStatus;
    storage.upsertAgent(agent);

    storage.addAgentLog({
      fromAgent: 'HERMES',
      toAgent: agent.id,
      taskId: `sandbox-${agent.id}`,
      action: 'TESTE_ISOLADO_SANDBOX',
      payloadSummary: `Teste isolado ${agent.stagingUpgrade.proposedVersion}: ${evaluation.passed ? 'APROVADO NO SANDBOX' : 'REQUER AJUSTES'} — aguardando aprovação humana.`,
      status: evaluation.passed ? 'ok' : 'warning',
      latencyMs: 0,
    });

    return agent;
  } catch (err) {
    storage.setAgentStatus(agent.id, 'idle');
    throw err;
  }
}

export function approveAgentUpgradeHuman(agentId: string, approve: boolean): AgentProfile {
  const agent = storage.getAgent(agentId);
  if (!agent || !agent.stagingUpgrade) {
    throw new Error('Nenhuma melhoria pendente para este agente.');
  }

  if (approve) {
    const promotedVersion = agent.stagingUpgrade.proposedVersion;
    agent.systemInstruction = agent.stagingUpgrade.proposedInstruction;
    agent.version = promotedVersion;
    agent.workingMemory.unshift({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      taskId: `promote-${promotedVersion}`,
      summary: `Atualização para v${promotedVersion} aprovada pelo operador humano.`,
    });
    agent.stagingUpgrade = null;
    storage.upsertAgent(agent);
    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: agent.id,
      taskId: `promote-${promotedVersion}`,
      action: 'APROVAR_ATUALIZACAO_PRODUCAO',
      payloadSummary: `${agent.name} promovido para v${promotedVersion} em produção.`,
      status: 'ok',
      latencyMs: 0,
    });
  } else {
    agent.stagingUpgrade = null;
    storage.upsertAgent(agent);
    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: agent.id,
      taskId: `reject-upgrade`,
      action: 'DESCARTAR_ATUALIZACAO',
      payloadSummary: `Proposta de melhoria de ${agent.name} descartada pelo operador.`,
      status: 'warning',
      latencyMs: 0,
    });
  }

  return agent;
}
