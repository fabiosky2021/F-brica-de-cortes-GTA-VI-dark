import { ArrowRight, CheckCircle2, Film, Play, ShieldCheck, UploadCloud, Users } from 'lucide-react';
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
  onSelectVideoForAnalysis: (videoId: string) => void;
  onSelectCutForEditor: (cutId: string) => void;
  onRunPipeline: (videoId: string) => void;
  busyVideoId: string | null;
}

export function OverviewPanel({
  db,
  diagnostics,
  onNavigate,
  onSelectVideoForAnalysis,
  onSelectCutForEditor,
  onRunPipeline,
  busyVideoId,
}: OverviewPanelProps) {
  const approvedCount = db.cuts.filter((c) => c.status === 'approved').length;
  const reviewCount = db.cuts.filter((c) => c.status === 'review').length;
  const rejectedCount = db.cuts.filter((c) => c.status === 'rejected').length;
  const latestVideo = db.videos[0] ?? null;

  return (
    <div className="space-y-8">
      {/* Studio Hero Anchor */}
      <section className="relative overflow-hidden rounded-xl border border-white/10 bg-[#111620]">
        <div className="grid lg:grid-cols-[1.25fr_1fr] items-stretch">
          <div className="p-6 md:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <p className="text-xs font-mono text-cyan-400 tracking-wider">
                Estúdio Multimodal de Produção Vertical
              </p>
              <h2 className="text-2xl md:text-3xl font-semibold tracking-tight text-white">
                Linha de produção autônoma para cortes 9:16 de gameplay
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
                Envie um vídeo de gameplay autorizado para que a equipe de 9 agentes analise cenas e
                diálogos reais via Gemini, execute cortes verticais em FFmpeg sem desfoque
                artificial, sincronize legendas em PT-BR e valide duplicações antes da aprovação.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>Enviar gameplay</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hermes')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 text-slate-100 font-medium text-sm hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Abrir Estúdio Hermes</span>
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

      {/* Real KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-white/10 rounded-xl bg-[#111620] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Vídeos enviados</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-white">
            {db.videos.length}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {formatBytes(diagnostics?.diskUsageBytes ?? 0)} em disco
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Cortes produzidos</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-white">
            {db.cuts.length}
          </p>
          <p className="text-xs text-slate-500">
            {reviewCount} aguardando revisão · {rejectedCount} bloqueados
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Aprovados para entrega</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-emerald-400">
            {approvedCount}
          </p>
          <p className="text-xs text-slate-500">Verificados pelo Revisor</p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Agentes em operação</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-cyan-400">
            {db.agents.length}
          </p>
          <p className="text-xs text-slate-500">
            {db.agents.filter((a) => a.stagingUpgrade).length} melhorias em staging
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
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ver histórico completo
            </button>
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
              Nenhuma tarefa executada ainda. Envie um vídeo ou converse com Hermes para iniciar a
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
