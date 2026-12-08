import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AutomationRuntimeState, ProductionJob } from '../src/types.ts';
import { acquireVerifiedSourceVideo, verifySourceLicenseAutonomous } from './acquisition.ts';
import { runThreeCutPipeline } from './agents.ts';
import { ConflictError } from './concurrency.ts';
import { executeAutonomousRadarCycle } from './contactAgent.ts';
import { formatGeminiError, isGeminiConfigured } from './gemini.ts';
import { isYouTubeConfigured } from './radar.ts';
import { assertVideoAuthorizedForProduction, RightsGuardError } from './rightsGuard.ts';
import { storage, UPLOADS_DIR } from './storage.ts';

const RADAR_AUTO_SCAN_COOLDOWN_MS = 10 * 60 * 1000;
const JOB_RETRY_BACKOFF_MS = 60 * 1000;

export function getYoutubePublicationReadiness(): {
  apiKeyConfigured: boolean;
  configured: boolean;
  requiredScopes: string[];
  statusDescription: string;
} {
  const apiKeyConfigured = isYouTubeConfigured();
  const oauthConfigured = Boolean(
    process.env.YOUTUBE_CLIENT_ID?.trim() &&
      process.env.YOUTUBE_CLIENT_SECRET?.trim() &&
      process.env.YOUTUBE_REFRESH_TOKEN?.trim()
  );
  return {
    apiKeyConfigured,
    configured: oauthConfigured,
    requiredScopes: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
    ],
    statusDescription: oauthConfigured
      ? 'Credenciais OAuth do YouTube configuradas (publicação ainda exige aprovação explícita do proprietário).'
      : apiKeyConfigured
        ? 'YOUTUBE_API_KEY ativa apenas para descoberta/leitura (RADAR). Publicação automática no YouTube requer configuração de OAuth 2.0 (escopo youtube.upload) e autorização explícita do proprietário; os Shorts aprovados ficam organizados na Fila de Publicação.'
        : 'YOUTUBE_API_KEY pendente para descoberta automática e OAuth 2.0 (youtube.upload) pendente para upload direto. Shorts aprovados ficam organizados na Fila de Publicação.',
  };
}

export interface AutomationTickResult {
  ran: boolean;
  skippedReason?: string;
  radarScanned: boolean;
  enqueuedVideoIds: string[];
  processedJobId: string | null;
  processedJobStatus: ProductionJob['status'] | null;
  summary: string;
  automationState: AutomationRuntimeState;
}

class FactoryAutomationManager {
  private timer: NodeJS.Timeout | null = null;
  private tickInFlight = false;
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    const settings = storage.getState().settings;
    const state = storage.getAutomationState();

    // Only resume background polling automatically if persisted settings AND state both confirm running
    if (settings.autonomousPipeline24h && state.mode === 'running') {
      this.scheduleNextTick();
    } else if (state.mode === 'running' && !settings.autonomousPipeline24h) {
      storage.updateAutomationState({ mode: 'stopped', nextTickAt: null });
    }
  }

  shutdown(): void {
    this.clearTimer();
    this.initialized = false;
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNextTick(): void {
    this.clearTimer();
    const state = storage.getAutomationState();
    if (state.mode !== 'running') {
      storage.updateAutomationState({ nextTickAt: null });
      return;
    }
    const interval = Math.max(15000, Math.min(3600000, state.pollIntervalMs || 60000));
    const nextIso = new Date(Date.now() + interval).toISOString();
    storage.updateAutomationState({ nextTickAt: nextIso });

    this.timer = setTimeout(() => {
      void this.runSingleTick({ trigger: 'auto' }).finally(() => {
        if (storage.getAutomationState().mode === 'running') {
          this.scheduleNextTick();
        }
      });
    }, interval);
    // Prevent timer from keeping test runners alive unnecessarily if shutdown isn't called
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  getStatus(): {
    automationState: AutomationRuntimeState;
    queue: ProductionJob[];
    publicationQueue: ReturnType<typeof storage.getPublicationQueue>;
    youtubeReadiness: ReturnType<typeof getYoutubePublicationReadiness>;
    tickInFlight: boolean;
  } {
    return {
      automationState: storage.getAutomationState(),
      queue: storage.getProductionQueue(),
      publicationQueue: storage.getPublicationQueue(),
      youtubeReadiness: getYoutubePublicationReadiness(),
      tickInFlight: this.tickInFlight,
    };
  }

  start(options?: { sessionId?: string; runImmediateTick?: boolean; pollIntervalMs?: number }): AutomationRuntimeState {
    const nowIso = new Date().toISOString();
    const current = storage.getAutomationState();
    const pollIntervalMs = options?.pollIntervalMs
      ? Math.max(15000, Math.min(3600000, options.pollIntervalMs))
      : current.pollIntervalMs || 60000;

    storage.updateSettings({ autonomousPipeline24h: true });
    const nextState = storage.updateAutomationState({
      mode: 'running',
      pauseReason: null,
      consecutiveFailures: 0,
      pollIntervalMs,
      startedAt: nowIso,
      stoppedAt: null,
      lastCycleSummary: 'Fábrica autônoma iniciada em MODO MIX INTELIGENTE (Shorts 9:16 · 60s).',
    });

    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: 'HERMES',
      taskId: `factory-start-${Date.now()}`,
      action: 'INICIAR_FABRICA_AUTONOMA',
      payloadSummary: `Automação contínua ativada (sessão: ${options?.sessionId || 'admin'}, intervalo: ${Math.round(pollIntervalMs / 1000)}s).`,
      status: 'ok',
      latencyMs: 0,
    });

    this.scheduleNextTick();

    if (options?.runImmediateTick !== false) {
      void this.runSingleTick({ trigger: 'auto', sessionId: options?.sessionId }).catch(() => {
        // Errors recorded inside tick & circuit breaker
      });
    }

    return nextState;
  }

  pause(reason?: string, sessionId?: string): AutomationRuntimeState {
    this.clearTimer();
    const cleanReason =
      (reason || '').trim().slice(0, 300) || 'Pausada manualmente pelo operador administrativo.';
    const nextState = storage.updateAutomationState({
      mode: 'paused',
      pauseReason: cleanReason,
      nextTickAt: null,
      lastCycleSummary: `Fábrica pausada: ${cleanReason}`,
    });

    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: 'HERMES',
      taskId: `factory-pause-${Date.now()}`,
      action: 'PAUSAR_FABRICA_AUTONOMA',
      payloadSummary: `${cleanReason} (sessão: ${sessionId || 'system'})`,
      status: 'warning',
      latencyMs: 0,
    });

    return nextState;
  }

  resume(options?: { sessionId?: string; runImmediateTick?: boolean }): AutomationRuntimeState {
    const current = storage.getAutomationState();
    if (current.mode === 'stopped') {
      return this.start(options);
    }

    storage.updateSettings({ autonomousPipeline24h: true });
    const nextState = storage.updateAutomationState({
      mode: 'running',
      pauseReason: null,
      consecutiveFailures: 0,
      lastCycleSummary: 'Fábrica autônoma retomada pelo operador.',
    });

    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: 'HERMES',
      taskId: `factory-resume-${Date.now()}`,
      action: 'RETOMAR_FABRICA_AUTONOMA',
      payloadSummary: `Execução contínua retomada (sessão: ${options?.sessionId || 'admin'}).`,
      status: 'ok',
      latencyMs: 0,
    });

    this.scheduleNextTick();

    if (options?.runImmediateTick !== false) {
      void this.runSingleTick({ trigger: 'auto', sessionId: options?.sessionId }).catch(() => {
        // Tracked inside tick
      });
    }

    return nextState;
  }

  stop(reason?: string, sessionId?: string): AutomationRuntimeState {
    this.clearTimer();
    const cleanReason =
      (reason || '').trim().slice(0, 300) || 'Parada total acionada pelo operador.';
    storage.updateSettings({ autonomousPipeline24h: false });
    const nextState = storage.updateAutomationState({
      mode: 'stopped',
      pauseReason: cleanReason,
      nextTickAt: null,
      stoppedAt: new Date().toISOString(),
      lastCycleSummary: cleanReason,
    });

    storage.addAgentLog({
      fromAgent: 'OPERADOR_HUMANO',
      toAgent: 'HERMES',
      taskId: `factory-stop-${Date.now()}`,
      action: 'PARAR_FABRICA_AUTONOMA',
      payloadSummary: `${cleanReason} (sessão: ${sessionId || 'system'})`,
      status: 'warning',
      latencyMs: 0,
    });

    return nextState;
  }

  enqueueVideo(
    videoId: string,
    options?: { enableNarration?: boolean; force?: boolean; sessionId?: string }
  ): { job: ProductionJob; created: boolean } {
    const { video, source } = assertVideoAuthorizedForProduction({
      videoId,
      operation: 'factoryAutomation.enqueueVideo',
      sessionId: options?.sessionId,
    });

    const absPath = path.join(UPLOADS_DIR, path.basename(video.filename));
    if (!fs.existsSync(absPath)) {
      throw new Error(`Arquivo de vídeo "${video.originalName}" não encontrado no disco.`);
    }

    const queue = storage.getProductionQueue();
    const existingActive = queue.find(
      (j) =>
        j.videoId === video.id &&
        (j.status === 'queued' || j.status === 'analyzing' || j.status === 'rendering')
    );
    if (existingActive) {
      return { job: existingActive, created: false };
    }

    const existingCompleted = queue.find(
      (j) => j.videoId === video.id && j.status === 'completed'
    );
    if ((existingCompleted || video.status === 'completed') && !options?.force) {
      if (existingCompleted) {
        return { job: existingCompleted, created: false };
      }
    }

    const nowIso = new Date().toISOString();
    const settings = storage.getState().settings;
    const job: ProductionJob = {
      id: `job-${crypto.randomUUID().slice(0, 8)}`,
      videoId: video.id,
      videoName: video.originalName,
      radarSourceId: source.id,
      strategy: 'MODO MIX INTELIGENTE',
      targetDurationSec: settings.targetShortDurationSec ?? 60,
      enableNarration: options?.enableNarration ?? settings.alwaysUseAiNarration ?? true,
      status: 'queued',
      stage: 'AGUARDANDO_PIPELINE',
      attempts: 0,
      maxAttempts: 2,
      lastError: null,
      retryAfter: null,
      cutIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      startedAt: null,
      completedAt: null,
    };

    storage.upsertProductionJob(job);
    storage.addAgentLog({
      fromAgent: 'HERMES',
      toAgent: 'ANALISTA',
      taskId: job.id,
      action: 'ENFILEIRAR_PRODUCAO',
      payloadSummary: `Vídeo autorizado "${video.originalName}" (fonte ${source.id}) adicionado à fila MODO MIX INTELIGENTE.`,
      status: 'ok',
      latencyMs: 0,
    });

    return { job, created: true };
  }

  retryJob(jobId: string, sessionId?: string): ProductionJob {
    const job = storage.getProductionJob(jobId);
    if (!job) {
      throw new Error('Job de produção não encontrado.');
    }
    assertVideoAuthorizedForProduction({
      videoId: job.videoId,
      operation: 'factoryAutomation.retryJob',
      sessionId,
    });
    const updated = storage.updateProductionJob(job.id, {
      status: 'queued',
      stage: 'REENFILEIRADO_MANUALMENTE',
      attempts: 0,
      lastError: null,
      retryAfter: null,
    });
    return updated!;
  }

  scanAndEnqueueAuthorizedVideos(sessionId?: string): string[] {
    const db = storage.getState();
    const enqueued: string[] = [];

    for (const video of db.videos) {
      if (video.status === 'completed') continue;
      const hasQueueEntry = db.productionQueue.some(
        (j) =>
          j.videoId === video.id &&
          (j.status === 'queued' ||
            j.status === 'analyzing' ||
            j.status === 'rendering' ||
            j.status === 'completed' ||
            (j.status === 'failed' && j.attempts >= j.maxAttempts))
      );
      if (hasQueueEntry) continue;

      const absPath = path.join(UPLOADS_DIR, path.basename(video.filename));
      if (!fs.existsSync(absPath)) continue;

      try {
        assertVideoAuthorizedForProduction({
          videoId: video.id,
          operation: 'factoryAutomation.autoScan',
          sessionId,
        });
        const res = this.enqueueVideo(video.id, { sessionId });
        if (res.created) {
          enqueued.push(video.id);
        }
      } catch {
        // Ignore unauthorized videos cleanly without halting loop
      }
    }

    return enqueued;
  }

  async runSingleTick(options?: {
    forceRadar?: boolean;
    trigger?: 'auto' | 'manual';
    sessionId?: string;
  }): Promise<AutomationTickResult> {
    if (this.tickInFlight) {
      return {
        ran: false,
        skippedReason: 'Um ciclo de automação já está em execução.',
        radarScanned: false,
        enqueuedVideoIds: [],
        processedJobId: null,
        processedJobStatus: null,
        summary: 'Ciclo ignorado por trava de reentrância (execução anterior ativa).',
        automationState: storage.getAutomationState(),
      };
    }

    const trigger = options?.trigger ?? 'manual';
    const currentState = storage.getAutomationState();
    if (trigger === 'auto' && currentState.mode !== 'running') {
      return {
        ran: false,
        skippedReason: `Automação em modo [${currentState.mode}].`,
        radarScanned: false,
        enqueuedVideoIds: [],
        processedJobId: null,
        processedJobStatus: null,
        summary: `Ciclo automático ignorado porque a fábrica está em [${currentState.mode}].`,
        automationState: currentState,
      };
    }

    this.tickInFlight = true;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let radarScanned = false;
    let processedJobId: string | null = null;
    let processedJobStatus: ProductionJob['status'] | null = null;

    try {
      storage.updateAutomationState({
        lastTickAt: nowIso,
        totalCycles: currentState.totalCycles + 1,
      });

      // 1. Autonomous RADAR -> VERIFICADOR -> AQUISICAO -> CONTATO (does NOT require manual uploads or YouTube API key)
      const lastScanMs = currentState.lastRadarScanAt ? Date.parse(currentState.lastRadarScanAt) : 0;
      const hasQueuedWork = storage
        .getProductionQueue()
        .some((j) => j.status === 'queued' && (!j.retryAfter || Date.parse(j.retryAfter) <= nowMs));
      const hasPendingOpenToVerifyOrAcquire = storage.getState().radarResults.some(
        (s) =>
          (s.rightsAuditStatus === 'pending_review' &&
            s.mediaAccessStatus === 'verified_open_license_downloadable') ||
          (s.rightsAuditStatus === 'rights_verified' &&
            Boolean(s.directMediaUrl) &&
            s.acquisitionStatus !== 'acquired' &&
            s.acquisitionStatus !== 'blocked' &&
            s.acquisitionStatus !== 'failed')
      );

      const shouldScanRadar =
        Boolean(options?.forceRadar) ||
        !lastScanMs ||
        nowMs - lastScanMs >= RADAR_AUTO_SCAN_COOLDOWN_MS ||
        (!hasQueuedWork && !hasPendingOpenToVerifyOrAcquire && nowMs - lastScanMs >= 60 * 1000);

      let discoverySummary: string | null = null;
      let cycleBlockedReason: string | null = null;

      if (shouldScanRadar) {
        try {
          const cycleReport = await executeAutonomousRadarCycle({
            autoAcquireVerified: true,
            maxSourcesToAcquire: 1,
            maxContactsToDispatch: 3,
            sessionId: options?.sessionId,
          });
          radarScanned = true;
          discoverySummary = cycleReport.summaryText;
          cycleBlockedReason = cycleReport.blockedReason ?? null;
          storage.updateAutomationState({
            lastRadarScanAt: new Date().toISOString(),
            lastDiscoverySummary: discoverySummary,
          });
        } catch (radarErr) {
          cycleBlockedReason = `RADAR automático registrou erro: ${radarErr instanceof Error ? radarErr.message : String(radarErr)}`;
          storage.addAgentLog({
            fromAgent: 'RADAR',
            toAgent: 'HERMES',
            taskId: `auto-radar-${nowMs}`,
            action: 'AVISO_RADAR_AUTOMATICO',
            payloadSummary: cycleBlockedReason,
            status: 'warning',
            latencyMs: 0,
          });
        }
      } else if (hasPendingOpenToVerifyOrAcquire && storage.getDiskUsageBytes() < storage.getMaxStorageBytes()) {
        // Verify pending open-license item & acquire up to 1 ready verified source even between RADAR cooldowns
        const pendingOpen = storage.getState().radarResults.find(
          (s) =>
            s.rightsAuditStatus === 'pending_review' &&
            s.mediaAccessStatus === 'verified_open_license_downloadable'
        );
        if (pendingOpen) {
          await verifySourceLicenseAutonomous(pendingOpen.id, {
            sessionId: options?.sessionId,
          }).catch(() => {});
        }
        const readyToAcquire = storage.getState().radarResults.find(
          (s) =>
            s.rightsAuditStatus === 'rights_verified' &&
            Boolean(s.directMediaUrl) &&
            s.acquisitionStatus !== 'acquired' &&
            s.acquisitionStatus !== 'blocked' &&
            s.acquisitionStatus !== 'failed'
        );
        if (readyToAcquire) {
          try {
            await acquireVerifiedSourceVideo(readyToAcquire.id, {
              sessionId: options?.sessionId,
            });
          } catch (acqErr) {
            cycleBlockedReason = acqErr instanceof Error ? acqErr.message : String(acqErr);
          }
        }
      }

      // 2. Scan authorized (acquired or uploaded) videos into queue (anti-duplication + fail-closed rights guard)
      const enqueuedVideoIds = this.scanAndEnqueueAuthorizedVideos(options?.sessionId);

      // 3. Pick next eligible queued job
      const eligibleJob = storage.getProductionQueue().find((job) => {
        if (job.status !== 'queued') return false;
        if (job.attempts >= job.maxAttempts) return false;
        if (job.retryAfter && Date.parse(job.retryAfter) > Date.now()) return false;
        return true;
      });

      if (!eligibleJob) {
        const pendingContactCount = storage
          .getState()
          .radarResults.filter(
            (s) => s.rightsAuditStatus === 'permission_required' || s.rightsAuditStatus === 'permission_requested'
          ).length;
        const explicitBlocker =
          cycleBlockedReason ||
          (pendingContactCount > 0
            ? `Nenhuma mídia aberta disponível no momento; ${pendingContactCount} fonte(s) aguardam autorização formal via CONTATO.`
            : 'Nenhuma fonte nova com licença verificada pronta para aquisição neste ciclo.');
        const summary = discoverySummary
          ? `Ciclo concluído (${enqueuedVideoIds.length} enfileirado(s)): ${discoverySummary}`
          : `Ciclo concluído: ${enqueuedVideoIds.length} vídeo(s) enfileirado(s). ${explicitBlocker}`;
        const nextState = storage.updateAutomationState({
          lastCycleSummary: summary,
          blockedReason: enqueuedVideoIds.length === 0 ? explicitBlocker : null,
        });
        return {
          ran: true,
          radarScanned,
          enqueuedVideoIds,
          processedJobId: null,
          processedJobStatus: null,
          summary,
          automationState: nextState,
        };
      }

      // 4. Pre-execution infrastructure guards: disk quota & Gemini key & Rights Guard
      if (storage.getDiskUsageBytes() > storage.getMaxStorageBytes()) {
        const reason = 'Cota máxima de armazenamento atingida. Limpe arquivos antes de continuar.';
        storage.updateAutomationState({ blockedReason: reason });
        const pausedState = this.pause(reason, 'circuit-breaker');
        return {
          ran: true,
          radarScanned,
          enqueuedVideoIds,
          processedJobId: eligibleJob.id,
          processedJobStatus: eligibleJob.status,
          summary: reason,
          automationState: pausedState,
        };
      }

      if (!isGeminiConfigured()) {
        storage.addAgentLog({
          fromAgent: 'HERMES',
          toAgent: 'ANALISTA',
          taskId: eligibleJob.id,
          action: 'MODO_HEURISTICA_LOCAL',
          payloadSummary:
            'Operando em MODO HEURÍSTICA LOCAL: análise determinística, enquadramento 9:16 FFmpeg e legendagem sincronizada PT-BR sem custo de créditos.',
          status: 'ok',
          latencyMs: 0,
        });
      }

      storage.updateAutomationState({ blockedReason: null });

      // Re-verify rights strictly before invoking Gemini/FFmpeg
      try {
        assertVideoAuthorizedForProduction({
          videoId: eligibleJob.videoId,
          operation: 'factoryAutomation.processJob',
          sessionId: options?.sessionId,
        });
      } catch (guardErr) {
        const msg =
          guardErr instanceof RightsGuardError
            ? guardErr.message
            : 'Direitos autorais revogados ou inválidos.';
        storage.updateProductionJob(eligibleJob.id, {
          status: 'failed',
          stage: 'BLOQUEADO_DIREITOS',
          attempts: eligibleJob.maxAttempts,
          lastError: msg,
        });
        processedJobId = eligibleJob.id;
        processedJobStatus = 'failed';
        const nextState = storage.updateAutomationState({ lastCycleSummary: msg });
        return {
          ran: true,
          radarScanned,
          enqueuedVideoIds,
          processedJobId,
          processedJobStatus,
          summary: msg,
          automationState: nextState,
        };
      }

      // If paused right before starting heavy work on auto trigger, stop cleanly
      if (trigger === 'auto' && storage.getAutomationState().mode !== 'running') {
        return {
          ran: false,
          skippedReason: 'Automação pausada antes do processamento.',
          radarScanned,
          enqueuedVideoIds,
          processedJobId: null,
          processedJobStatus: null,
          summary: 'Execução interrompida por pausa.',
          automationState: storage.getAutomationState(),
        };
      }

      processedJobId = eligibleJob.id;
      const attemptNum = eligibleJob.attempts + 1;
      storage.updateProductionJob(eligibleJob.id, {
        status: 'analyzing',
        stage: 'PIPELINE_MODO_MIX_INTELIGENTE',
        attempts: attemptNum,
        startedAt: eligibleJob.startedAt ?? new Date().toISOString(),
        lastError: null,
      });
      storage.updateAutomationState({
        activeJobId: eligibleJob.id,
        activeVideoId: eligibleJob.videoId,
      });

      try {
        const pipeOut = await runThreeCutPipeline(eligibleJob.videoId, {
          enableNarration: eligibleJob.enableNarration,
          sessionId: options?.sessionId,
        });

        const cutIds = pipeOut.cuts.map((c) => c.id);
        storage.updateProductionJob(eligibleJob.id, {
          status: 'completed',
          stage: 'ENTREGUE_FILA_PUBLICACAO',
          cutIds,
          completedAt: new Date().toISOString(),
          lastError: null,
          retryAfter: null,
        });
        processedJobStatus = 'completed';

        const summary = `Job ${eligibleJob.id} concluído: ${cutIds.length} Shorts gerados em data/outputs/ e enviados à Fila de Publicação.`;
        const latest = storage.getAutomationState();
        const nextState = storage.updateAutomationState({
          activeJobId: null,
          activeVideoId: null,
          consecutiveFailures: 0,
          totalJobsCompleted: latest.totalJobsCompleted + 1,
          lastCycleSummary: summary,
        });

        return {
          ran: true,
          radarScanned,
          enqueuedVideoIds,
          processedJobId,
          processedJobStatus,
          summary,
          automationState: nextState,
        };
      } catch (err) {
        if (err instanceof ConflictError) {
          storage.updateProductionJob(eligibleJob.id, {
            status: 'queued',
            stage: 'AGUARDANDO_LOCK_VIDEO',
            attempts: eligibleJob.attempts,
            retryAfter: new Date(Date.now() + 20000).toISOString(),
          });
          storage.updateAutomationState({ activeJobId: null, activeVideoId: null });
          return {
            ran: true,
            radarScanned,
            enqueuedVideoIds,
            processedJobId,
            processedJobStatus: 'queued',
            summary: err.message,
            automationState: storage.getAutomationState(),
          };
        }

        const errMsg = formatGeminiError(err);
        const exhausted = attemptNum >= eligibleJob.maxAttempts;
        storage.updateProductionJob(eligibleJob.id, {
          status: exhausted ? 'failed' : 'queued',
          stage: exhausted ? 'FALHA_ESGOTADA' : 'AGUARDANDO_RETENTATIVA',
          lastError: errMsg,
          retryAfter: exhausted ? null : new Date(Date.now() + JOB_RETRY_BACKOFF_MS).toISOString(),
        });
        processedJobStatus = exhausted ? 'failed' : 'queued';

        const latest = storage.getAutomationState();
        const nextFailures = latest.consecutiveFailures + 1;
        storage.updateAutomationState({
          activeJobId: null,
          activeVideoId: null,
          consecutiveFailures: nextFailures,
          totalJobsFailed: latest.totalJobsFailed + 1,
          lastCycleSummary: `Falha no job ${eligibleJob.id}: ${errMsg}`,
        });

        if (nextFailures >= latest.maxConsecutiveFailures) {
          const paused = this.pause(
            `Circuit breaker acionado após ${nextFailures} falhas consecutivas (${errMsg}).`,
            'circuit-breaker'
          );
          return {
            ran: true,
            radarScanned,
            enqueuedVideoIds,
            processedJobId,
            processedJobStatus,
            summary: paused.pauseReason || errMsg,
            automationState: paused,
          };
        }

        return {
          ran: true,
          radarScanned,
          enqueuedVideoIds,
          processedJobId,
          processedJobStatus,
          summary: `Falha controlada no job ${eligibleJob.id}: ${errMsg}`,
          automationState: storage.getAutomationState(),
        };
      }
    } finally {
      this.tickInFlight = false;
    }
  }
}

export const factoryAutomation = new FactoryAutomationManager();
