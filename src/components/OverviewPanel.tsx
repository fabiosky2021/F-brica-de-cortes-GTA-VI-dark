import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCw,
  ShieldCheck,
  Square,
  UploadCloud,
  Users,
} from 'lucide-react';
import {
  pauseFactoryAutomation,
  resumeFactoryAutomation,
  runFactoryTick,
  startFactoryAutomation,
  stopFactoryAutomation,
} from '../api';
import type {
  CutRecord,
  DashboardView,
  FactoryDatabaseState,
  SystemDiagnostics,
} from '../types';
import { cutStatusLabel, formatBytes, formatDateTime, formatTimecode } from '../utils/format';

interface OverviewPanelProps {
  db: FactoryDatabaseState;
  diagnostics: SystemDiagnostics | null;
  onNavigate: (view: DashboardView) => void;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onSelectVideoForAnalysis: (videoId: string) => void;
  onSelectCutForEditor: (cutId: string) => void;
  onRunPipeline: (videoId: string) => void;
  busyVideoId: string | null;
}

export function OverviewPanel({
  db,
  diagnostics,
  onNavigate,
  onDatabaseUpdate,
  onSelectVideoForAnalysis,
  onSelectCutForEditor,
  onRunPipeline,
  busyVideoId,
}: OverviewPanelProps) {
  const [autoBusy, setAutoBusy] = useState<string | null>(null);
  const [autoError, setAutoError] = useState<string | null>(null);

  const approvedCount = db.cuts.filter((c) => c.status === 'approved').length;
  const reviewCount = db.cuts.filter((c) => c.status === 'review').length;
  const rejectedCount = db.cuts.filter((c) => c.status === 'rejected').length;
  const latestVideo = db.videos[0] ?? null;

  const autoState = db.automationState;
  const prodQueue = db.productionQueue ?? [];
  const pubQueue = db.publicationQueue ?? [];
  const queuedJobsCount = prodQueue.filter(
    (j) => j.status === 'queued' || j.status === 'analyzing' || j.status === 'rendering'
  ).length;
  const readyToPublishCount = pubQueue.filter((p) => p.status === 'ready_to_publish').length;
  const awaitingApprovalPubCount = pubQueue.filter((p) => p.status === 'awaiting_approval').length;

  async function handleFactoryAction(
    action: 'start' | 'pause' | 'resume' | 'stop' | 'tick'
  ) {
    setAutoBusy(action);
    setAutoError(null);
    try {
      if (action === 'start') {
        const res = await startFactoryAutomation({ runImmediateTick: true });
        onDatabaseUpdate(res.db);
      } else if (action === 'pause') {
        const res = await pauseFactoryAutomation('Pausada pelo operador no painel principal.');
        onDatabaseUpdate(res.db);
      } else if (action === 'resume') {
        const res = await resumeFactoryAutomation({ runImmediateTick: true });
        onDatabaseUpdate(res.db);
      } else if (action === 'stop') {
        const res = await stopFactoryAutomation('Parada total acionada no painel principal.');
        onDatabaseUpdate(res.db);
      } else {
        const res = await runFactoryTick(false);
        onDatabaseUpdate(res.db);
      }
    } catch (err) {
      setAutoError(err instanceof Error ? err.message : 'Falha no controle da fábrica autônoma.');
    } finally {
      setAutoBusy(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Studio Hero Anchor */}
      <section className="relative overflow-hidden rounded-xl border border-white/10 bg-[#111620]">
        <div className="grid lg:grid-cols-[1.25fr_1fr] items-stretch">
          <div className="p-6 md:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <p className="text-xs font-mono text-cyan-400 tracking-wider">
                Estúdio Multimodal · MODO MIX INTELIGENTE · Shorts 9:16 (60s)
              </p>
              <h2 className="text-2xl md:text-3xl font-semibold tracking-tight text-white">
                Linha de produção autônoma para Shorts de GTA VI
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
                Descoberta autônoma de fontes públicas (Archive.org, Wikimedia e YouTube), verificação
                de licença aberta, download legal automático e pipeline de {db.agents.length} agentes
                para cortar gameplays puras em Shorts 9:16 com legendas PT-BR grandes sincronizadas e
                fila controlada de publicação.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>Radar, Fontes & Mídia</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hermes')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 text-slate-100 font-medium text-sm hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Abrir Estúdio Athena</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative min-h-[200px] lg:min-h-full bg-[#0C1018] overflow-hidden border-t lg:border-t-0 lg:border-l border-white/10">
            <img
              src="/src/assets/images/dark_factory_banner_1795747133688.jpg"
              alt="Sala de controle noturna do estúdio FÁBRICA DE CORTES GTA 6 DARK"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090B0F] via-[#090B0F]/45 to-transparent" />
            <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-xs font-mono text-slate-300">
              <span>FFmpeg {diagnostics?.ffmpegAvailable ? 'Ativo' : 'Indisponível'}</span>
              <span>Gemini {diagnostics?.geminiConfigured ? 'Conectado' : 'Sem chave'}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Autonomous 24h Control Bar */}
      <section className="border border-white/10 rounded-xl bg-[#111620] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-white">
                Controle da Fábrica Autônoma Contínua
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                  autoState?.mode === 'running'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : autoState?.mode === 'paused'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-white/5 text-slate-300 border-white/15'
                }`}
              >
                {autoState?.mode === 'running'
                  ? 'RODANDO'
                  : autoState?.mode === 'paused'
                    ? 'PAUSADA'
                    : 'PARADA'}
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                FFmpeg slots: {diagnostics?.ffmpegConcurrency?.active ?? 0}/
                {diagnostics?.ffmpegConcurrency?.maxConcurrent ?? 1} · SMTP automático bloqueado
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {autoState?.lastCycleSummary ||
                'Fábrica autônoma pronta. Inicie para descobrir fontes abertas, verificar licenças, adquirir vídeos legalmente e produzir Shorts 9:16.'}
            </p>
            {autoState?.blockedReason && (
              <p className="text-xs text-amber-300 font-mono">
                Bloqueio/Alerta atual: {autoState.blockedReason}
              </p>
            )}
            {autoState?.pauseReason && autoState.mode !== 'running' && (
              <p className="text-xs text-amber-300 font-mono">Motivo: {autoState.pauseReason}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {autoState?.mode === 'stopped' && (
              <button
                type="button"
                disabled={autoBusy !== null}
                onClick={() => handleFactoryAction('start')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
              >
                {autoBusy === 'start' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Iniciar fábrica</span>
              </button>
            )}

            {autoState?.mode === 'running' && (
              <button
                type="button"
                disabled={autoBusy !== null}
                onClick={() => handleFactoryAction('pause')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
              >
                {autoBusy === 'pause' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Pause className="w-3.5 h-3.5" />
                )}
                <span>Pausar</span>
              </button>
            )}

            {autoState?.mode === 'paused' && (
              <button
                type="button"
                disabled={autoBusy !== null}
                onClick={() => handleFactoryAction('resume')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
              >
                {autoBusy === 'resume' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Retomar</span>
              </button>
            )}

            {autoState?.mode !== 'stopped' && (
              <button
                type="button"
                disabled={autoBusy !== null}
                onClick={() => handleFactoryAction('stop')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/35 bg-rose-950/25 text-rose-200 font-medium text-xs hover:bg-rose-950/45 disabled:opacity-50 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Parar</span>
              </button>
            )}

            <button
              type="button"
              disabled={autoBusy !== null}
              onClick={() => handleFactoryAction('tick')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/5 text-slate-200 font-medium text-xs hover:bg-white/10 disabled:opacity-50 cursor-pointer"
            >
              {autoBusy === 'tick' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCw className="w-3.5 h-3.5" />
              )}
              <span>Executar 1 ciclo</span>
            </button>
          </div>
        </div>

        {autoError && (
          <div className="p-2.5 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-200">
            {autoError}
          </div>
        )}

        {/* 14-Agent Live Pipeline Strip */}
        <div className="pt-3 border-t border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {db.agents.slice(0, 14).map((agent) => (
            <div
              key={agent.id}
              className="px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#0B0F17] flex items-center justify-between gap-2 text-[11px] font-mono"
            >
              <span className="text-slate-200 truncate">{agent.name}</span>
              <span
                className={
                  agent.status === 'active'
                    ? 'text-cyan-400'
                    : agent.status === 'error'
                      ? 'text-rose-400'
                      : 'text-slate-500'
                }
              >
                {agent.metrics.tasksCompleted}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Real KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-white/10 rounded-xl bg-[#111620] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Vídeos e Fila</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-white">
            {db.videos.length}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {queuedJobsCount} na fila · {formatBytes(diagnostics?.diskUsageBytes ?? 0)}
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Cortes produzidos</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-white">
            {db.cuts.length}
          </p>
          <p className="text-xs text-slate-500">
            {reviewCount} em revisão · {rejectedCount} bloqueados
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Fila YouTube Shorts</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-emerald-400">
            {readyToPublishCount}
          </p>
          <p className="text-xs text-slate-500">
            {approvedCount} aprovados · {awaitingApprovalPubCount} pendentes
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Agentes e Ciclos</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-cyan-400">
            {db.agents.length}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {autoState?.totalCycles ?? 0} ciclos · {autoState?.totalJobsCompleted ?? 0} lotes
          </p>
        </div>
      </section>

      {/* Two-Column Operational Split */}
      <section className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Latest Video & Cuts */}
        <div className="lg:col-span-7 border border-white/10 rounded-xl bg-[#111620] divide-y divide-white/[0.06]">
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-white">
                Produção atual e cortes recentes
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Acompanhe o último vídeo enviado e os MP4 verticais gerados
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('gallery')}
                className="text-xs font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap cursor-pointer"
              >
                Abrir galeria
              </button>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap cursor-pointer"
              >
                Histórico
              </button>
            </div>
          </div>

          {latestVideo ? (
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/[0.02]">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-24 h-14 rounded-lg bg-[#090B0F] border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                  {latestVideo.thumbnailUrl ? (
                    <img
                      src={latestVideo.thumbnailUrl}
                      alt={latestVideo.originalName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Film className="w-5 h-5 text-slate-500" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">
                    {latestVideo.originalName}
                  </p>
                  <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                    {latestVideo.width}x{latestVideo.height} · {formatTimecode(latestVideo.durationSec)} ·{' '}
                    {formatBytes(latestVideo.sizeBytes)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectVideoForAnalysis(latestVideo.id)}
                  className="px-3 py-1.5 rounded-lg border border-white/15 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
                >
                  Análise
                </button>
                <button
                  type="button"
                  disabled={busyVideoId === latestVideo.id}
                  onClick={() => onRunPipeline(latestVideo.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{busyVideoId === latestVideo.id ? 'Processando...' : 'Gerar 3 cortes'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-slate-300">
                Nenhum vídeo de gameplay enviado ainda.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>Enviar primeiro vídeo</span>
              </button>
            </div>
          )}

          {db.cuts.slice(0, 5).map((cut: CutRecord) => (
            <div
              key={cut.id}
              className="p-4 px-5 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium text-white truncate">{cut.title}</p>
                <p className="text-xs text-slate-400 font-mono tabular-nums">
                  {formatTimecode(cut.startSec)} → {formatTimecode(cut.endSec)} · {cut.width}x
                  {cut.height} · {formatBytes(cut.outputSizeBytes)} ·{' '}
                  <span
                    className={
                      cut.status === 'approved'
                        ? 'text-emerald-400'
                        : cut.status === 'rejected'
                          ? 'text-rose-400'
                          : 'text-amber-400'
                    }
                  >
                    {cutStatusLabel(cut.status)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectCutForEditor(cut.id)}
                className="px-3 py-1.5 rounded-lg border border-white/10 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Abrir no editor
              </button>
            </div>
          ))}
        </div>

        {/* Inter-Agent Activity & System Readiness */}
        <div className="lg:col-span-5 border border-white/10 rounded-xl bg-[#111620] divide-y divide-white/[0.06]">
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              <h3 className="text-base font-semibold text-white">Comunicação entre agentes</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap cursor-pointer"
            >
              Central de agentes
            </button>
          </div>

          {db.agentLogs.length === 0 ? (
            <div className="p-6 text-xs text-slate-400">
              Nenhuma tarefa executada ainda. Envie um vídeo ou converse com Athena para iniciar a
              orquestração.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] max-h-[340px] overflow-y-auto">
              {db.agentLogs.slice(0, 8).map((log) => (
                <div key={log.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-cyan-300">
                      {log.fromAgent} → {log.toAgent}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {formatDateTime(log.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{log.payloadSummary}</p>
                </div>
              ))}
            </div>
          )}

          <div className="p-4 px-5 flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Anti-duplicação e aprovação humana ativos</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
              <span>Firebase-ready</span>
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
