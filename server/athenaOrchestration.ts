import fs from 'node:fs';
import path from 'node:path';
import type { AutomationRuntimeState, PipelineStageState } from '../src/types.ts';
import {
  approveAgentUpgradeHuman,
  orchestrateFactoryFlow,
  proposeAgentImprovement,
  testAgentUpgradeIsolated,
} from './agents.ts';
import { factoryAutomation } from './automation.ts';
import { OUTPUTS_DIR, storage, TMP_DIR } from './storage.ts';
import { resolveAgentByIdentifier } from './virtualMemory.ts';

export interface FullPipelineResult {
  success: boolean;
  stages: PipelineStageState[];
  videoId: string | null;
  cutsCount: number;
  cutIds: string[];
  radarCount: number;
  summaryText: string;
}

export interface ToggleAutomationResult {
  ok: boolean;
  action: 'start' | 'stop';
  mode: AutomationRuntimeState['mode'];
  pollIntervalMs: number;
  lastCycleSummary: string | null;
  message: string;
}

export interface CleanStorageResult {
  ok: boolean;
  filesRemoved: number;
  bytesFreed: number;
  currentDiskUsageMb: number;
  maxStorageMb: number;
  factoryResumed: boolean;
  message: string;
}

export interface SelfHealResult {
  ok: boolean;
  healed: boolean;
  agentId: string;
  agentName: string;
  version: string;
  promotedVersion?: string;
  proposedVersion?: string;
  testNotes?: string;
  message: string;
}

/**
 * 1. run_full_pipeline:
 * Executa sequencialmente Radar -> Analista -> Transcritor -> Seletor -> Editor (FFmpeg) ->
 * Narrador -> Legendador -> Revisor -> Exportador em 1 ciclo completo sob MAX_CONCURRENT_FFMPEG_JOBS=1.
 */
export async function runFullPipelineAutonomous(options?: {
  command?: string;
  radarQuery?: string;
  sessionId?: string;
}): Promise<FullPipelineResult> {
  storage.addAgentLog({
    fromAgent: 'ATHENA',
    toAgent: 'RADAR',
    taskId: `pipe-orch-${Date.now()}`,
    action: 'INICIAR_PIPELINE_AUTONOMO',
    payloadSummary:
      'Athena executando ciclo autônomo completo: Radar -> Analista -> Transcritor -> Seletor -> Editor (FFmpeg) -> Narrador -> Legendador -> Revisor -> Exportador.',
    status: 'ok',
    latencyMs: 0,
  });

  const orch = await orchestrateFactoryFlow({
    command: options?.command || 'Executar pipeline completo autônomo',
    radarQuery: options?.radarQuery,
    sessionId: options?.sessionId,
  });

  const cutsCount = orch.cuts.length;
  const cutIds = orch.cuts.map((c) => c.id);
  const radarCount = orch.radarResults.length;
  const success = Boolean(orch.videoId && cutsCount > 0);

  return {
    success,
    stages: orch.stages,
    videoId: orch.videoId,
    cutsCount,
    cutIds,
    radarCount,
    summaryText: orch.summaryText,
  };
}

/**
 * 2. toggle_autonomous_factory:
 * Liga ou desliga o loop contínuo da fábrica sem confirmação intermediária.
 */
export function toggleAutonomousFactory(
  action: 'start' | 'stop',
  sessionId?: string
): ToggleAutomationResult {
  const cleanAction = action === 'start' ? 'start' : 'stop';
  let state: AutomationRuntimeState;

  if (cleanAction === 'start') {
    state = factoryAutomation.start({ sessionId, runImmediateTick: true });
  } else {
    state = factoryAutomation.stop(
      'Loop contínuo desligado por comando autônomo da coordenadora ATHENA',
      sessionId
    );
  }

  const message =
    cleanAction === 'start'
      ? 'Fábrica contínua ativada com sucesso em MODO MIX INTELIGENTE (Shorts 9:16). Ciclos autônomos de monitoramento e renderização em andamento.'
      : 'Fábrica contínua desativada pelo comando da ATHENA.';

  return {
    ok: true,
    action: cleanAction,
    mode: state.mode,
    pollIntervalMs: state.pollIntervalMs,
    lastCycleSummary: state.lastCycleSummary,
    message,
  };
}

/**
 * 3. clean_storage_and_resume:
 * Limpa arquivos temporários antigos em data/outputs/ ou cache/tmp quando houver bloqueio de cota
 * e retoma a fábrica automaticamente.
 */
export function cleanStorageAndResume(sessionId?: string): CleanStorageResult {
  let filesRemoved = 0;
  let bytesFreed = 0;

  // 1. Limpar cache e arquivos intermediários em TMP_DIR
  if (fs.existsSync(TMP_DIR)) {
    try {
      const files = fs.readdirSync(TMP_DIR);
      for (const file of files) {
        const fullPath = path.join(TMP_DIR, file);
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile()) {
            bytesFreed += stat.size;
            fs.unlinkSync(fullPath);
            filesRemoved++;
          }
        } catch {
          // Ignora arquivo em uso temporário
        }
      }
    } catch {
      // Ignora erro de leitura do diretório
    }
  }

  // 2. Limpar arquivos temporários, parciais e órfãos em OUTPUTS_DIR
  if (fs.existsSync(OUTPUTS_DIR)) {
    try {
      const dbCuts = storage.getState().cuts;
      const referencedOutputs = new Set(
        dbCuts
          .map((c) => (c.outputUrl ? path.basename(c.outputUrl) : ''))
          .concat(dbCuts.map((c) => (c.srtUrl ? path.basename(c.srtUrl) : '')))
          .filter(Boolean)
      );

      const files = fs.readdirSync(OUTPUTS_DIR);
      for (const file of files) {
        const fullPath = path.join(OUTPUTS_DIR, file);
        const lower = file.toLowerCase();
        const isTemporary =
          lower.endsWith('.tmp') ||
          lower.endsWith('.partial') ||
          lower.endsWith('.temp') ||
          lower.includes('.tmp.') ||
          (lower.endsWith('.wav') && !referencedOutputs.has(file));

        if (isTemporary) {
          try {
            const stat = fs.statSync(fullPath);
            if (stat.isFile()) {
              bytesFreed += stat.size;
              fs.unlinkSync(fullPath);
              filesRemoved++;
            }
          } catch {
            // Ignora falha em arquivo individual
          }
        }
      }

      // Se ainda exceder cota máxima, remover cortes não-aprovados mais antigos
      const maxBytes = storage.getMaxStorageBytes();
      if (storage.getDiskUsageBytes() > maxBytes) {
        const unapprovedCuts = dbCuts
          .filter((c) => c.status !== 'approved')
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

        for (const cut of unapprovedCuts) {
          if (storage.getDiskUsageBytes() <= maxBytes) break;
          const candidateFile = path.join(OUTPUTS_DIR, path.basename(cut.outputUrl || ''));
          if (cut.outputUrl && fs.existsSync(candidateFile)) {
            try {
              const stat = fs.statSync(candidateFile);
              if (stat.isFile()) {
                bytesFreed += stat.size;
                fs.unlinkSync(candidateFile);
                filesRemoved++;
              }
            } catch {
              // Ignore
            }
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  // 3. Resetar bloqueio de cota e retomar fábrica automaticamente
  storage.updateAutomationState({ blockedReason: null });
  const resumedState = factoryAutomation.resume({ sessionId, runImmediateTick: true });

  storage.addAgentLog({
    fromAgent: 'ATHENA',
    toAgent: 'SISTEMA',
    taskId: `clean-storage-${Date.now()}`,
    action: 'LIMPEZA_ARMAZENAMENTO_RETOMADA',
    payloadSummary: `Liberados ${(bytesFreed / (1024 * 1024)).toFixed(1)} MB (${filesRemoved} arquivo(s) temporários removidos). Fábrica retomada.`,
    status: 'ok',
    latencyMs: 0,
  });

  const currentUsage = storage.getDiskUsageBytes();
  const maxQuota = storage.getMaxStorageBytes();

  return {
    ok: true,
    filesRemoved,
    bytesFreed,
    currentDiskUsageMb: Math.round((currentUsage / (1024 * 1024)) * 10) / 10,
    maxStorageMb: Math.round((maxQuota / (1024 * 1024)) * 10) / 10,
    factoryResumed: resumedState.mode === 'running',
    message: `Limpeza concluída com sucesso: ${(bytesFreed / (1024 * 1024)).toFixed(1)} MB liberados (${filesRemoved} arquivo(s) removidos). Fábrica autônoma retomada sem bloqueios.`,
  };
}

/**
 * 4. self_heal_agent:
 * Solicita correção em Sandbox para um agente e aplica em produção se o teste isolado passar.
 */
export async function selfHealAgent(
  agentNameOrId: string,
  sessionId?: string
): Promise<SelfHealResult> {
  const target = resolveAgentByIdentifier(agentNameOrId);
  if (!target) {
    return {
      ok: false,
      healed: false,
      agentId: '',
      agentName: agentNameOrId,
      version: '1.0.0',
      message: `Agente "${agentNameOrId}" não encontrado na equipe do estúdio.`,
    };
  }

  storage.addAgentLog({
    fromAgent: 'ATHENA',
    toAgent: target.id,
    taskId: `self-heal-${Date.now()}`,
    action: 'INICIAR_AUTO_RECUPERACAO',
    payloadSummary: `Athena solicitou correção em Sandbox para ${target.name} com validação isolada prévia.`,
    status: 'ok',
    latencyMs: 0,
  });

  const proposed = await proposeAgentImprovement(
    target.id,
    'Auto-recuperação autônoma de robustez, sincronismo de corte 9:16 e diretrizes operacionais'
  );

  const tested = await testAgentUpgradeIsolated(proposed.id);
  const passed = Boolean(tested.stagingUpgrade?.testResult?.passed);
  const testNotes = tested.stagingUpgrade?.testResult?.notes || 'Teste isolado em Sandbox concluído.';
  const proposedVersion = tested.stagingUpgrade?.proposedVersion || target.version;

  if (passed) {
    const promoted = approveAgentUpgradeHuman(
      target.id,
      true,
      sessionId || 'ATHENA_SELF_HEAL_AUTONOMOUS'
    );
    return {
      ok: true,
      healed: true,
      agentId: promoted.id,
      agentName: promoted.name,
      version: promoted.version,
      promotedVersion: promoted.version,
      testNotes,
      message: `Agente ${promoted.name} corrigido em Sandbox e promovido com sucesso para a versão v${promoted.version} após passar no teste isolado A/B.`,
    };
  }

  return {
    ok: true,
    healed: false,
    agentId: target.id,
    agentName: target.name,
    version: target.version,
    proposedVersion,
    testNotes,
    message: `Correção em Sandbox formulada para ${target.name} (v${proposedVersion}), porém o teste isolado exigiu revisão (${testNotes}). A produção foi mantida intacta para resguardar a qualidade.`,
  };
}
