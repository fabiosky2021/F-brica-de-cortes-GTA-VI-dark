import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Film,
  Loader2,
  Mail,
  MessageSquareReply,
  Play,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Zap,
} from 'lucide-react';
import {
  auditRadarSource,
  contactRadarSource,
  deleteVideo,
  replyRadarSource,
  runAutonomousRadarCycle,
  searchRadar,
  uploadGameplayVideo,
} from '../api';
import type { DashboardView, FactoryDatabaseState, RadarResult, RightsAuditStatus, VideoRecord } from '../types';
import { formatBytes, formatDateTime, formatTimecode } from '../utils/format';

interface UploadPanelProps {
  db: FactoryDatabaseState;
  onDatabaseRefresh: () => Promise<void>;
  onRunPipeline: (videoId: string, enableNarration: boolean) => Promise<void>;
  onAnalyzeOnly: (videoId: string) => Promise<void>;
  onNavigate: (view: DashboardView) => void;
  busyVideoId: string | null;
}

export function UploadPanel({
  db,
  onDatabaseRefresh,
  onRunPipeline,
  onAnalyzeOnly,
  onNavigate,
  busyVideoId,
}: UploadPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [enableNarration, setEnableNarration] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [radarQuery, setRadarQuery] = useState('GTA 6 gameplay live');
  const [radarBusy, setRadarBusy] = useState(false);
  const [cycleBusy, setCycleBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [replyingSourceId, setReplyingSourceId] = useState<string | null>(null);
  const [replyTextInput, setReplyTextInput] = useState('');
  const [radarError, setRadarError] = useState<string | null>(null);
  const [radarNotice, setRadarNotice] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMsg('Selecione um arquivo de vídeo MP4, MOV ou WebM.');
      return;
    }
    if (!authorized) {
      setErrorMsg('Confirme que o vídeo de gameplay é autorizado antes do envio.');
      return;
    }

    setUploading(true);
    setProgressPct(0);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const { video } = await uploadGameplayVideo(selectedFile, authorized, setProgressPct);
      await onDatabaseRefresh();
      setSelectedFile(null);
      if (fileRef.current) fileRef.current.value = '';
      setSuccessMsg(
        `Vídeo "${video.originalName}" verificado via ffprobe (${video.width}x${video.height}, ${formatTimecode(video.durationSec)}). Pronto para análise e cortes.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro no envio do vídeo.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(videoId: string) {
    try {
      await deleteVideo(videoId);
      await onDatabaseRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao remover vídeo.');
    }
  }

  async function handleRadarSearch(e: React.FormEvent) {
    e.preventDefault();
    setRadarBusy(true);
    setRadarError(null);
    setRadarNotice(null);
    try {
      const res = await searchRadar(radarQuery.trim() || undefined);
      await onDatabaseRefresh();
      setRadarNotice(
        `RADAR concluiu busca "${res.queryUsed}": ${res.results.length} resultados no YouTube (${res.liveCount} ao vivo · ${res.skippedDuplicates} duplicado(s) ignorado(s)). Resultados encaminhados ao Hermes.`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao consultar YouTube Data API v3.'
      );
    } finally {
      setRadarBusy(false);
    }
  }

  async function handleAutonomousCycle() {
    setCycleBusy(true);
    setRadarError(null);
    setRadarNotice(null);
    try {
      const res = await runAutonomousRadarCycle({
        query: radarQuery.trim() || undefined,
        autoContactCandidates: true,
      });
      await onDatabaseRefresh();
      setRadarNotice(
        `Ciclo autônomo concluído: ${res.report.summaryText} (${res.report.sourcesAudited} auditadas, ${res.report.contactsDispatched} contatos registrados).`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao executar ciclo autônomo do radar e contato.'
      );
    } finally {
      setCycleBusy(false);
    }
  }

  async function handleAudit(sourceId: string) {
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await auditRadarSource(sourceId);
      await onDatabaseRefresh();
      setRadarNotice(
        `Auditoria concluída para "${res.source.title}": Status "${res.source.rightsAuditStatus}". Parecer: ${res.evidence.evidenceNotes}`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha na auditoria de direitos da fonte.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleContact(sourceId: string) {
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await contactRadarSource(sourceId);
      await onDatabaseRefresh();
      setRadarNotice(
        `Contato registrado para ${res.source.channelTitle} (${res.contact.recipient}). Status: Aguardando resposta do criador. Anti-spam de 24h ativado.`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao gerar/enviar solicitação de contato.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleReplySubmit(sourceId: string) {
    if (!replyTextInput.trim()) return;
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await replyRadarSource(sourceId, replyTextInput.trim());
      await onDatabaseRefresh();
      setReplyingSourceId(null);
      setReplyTextInput('');
      setRadarNotice(
        `Resposta de ${res.source.channelTitle} processada por IA: Novo status "${res.source.rightsAuditStatus}". Parecer: ${res.contact.replyInterpretation || res.contact.replyNote || 'Registrado'}`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao processar resposta do criador.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-white">Upload de Vídeos Autorizados</h2>
        <p className="text-sm text-slate-400">
          Etapa 1: envie seu gameplay para extração de metadados reais e processamento multiagente
        </p>
      </div>

      {/* Upload Form */}
      <form
        onSubmit={handleUpload}
        className="border border-white/10 rounded-xl bg-[#111620] p-6 space-y-5"
      >
        <input
          ref={fileRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
          className="hidden"
          onChange={(e) => {
            setSelectedFile(e.target.files?.[0] ?? null);
            setErrorMsg(null);
            setSuccessMsg(null);
          }}
        />

        <div
          onClick={() => fileRef.current?.click()}
          className="border border-dashed border-white/20 hover:border-cyan-400/60 rounded-xl p-8 text-center bg-[#0B0F17] transition-colors cursor-pointer space-y-2"
        >
          <UploadCloud className="w-8 h-8 text-cyan-400 mx-auto" />
          <p className="text-sm font-medium text-white">
            {selectedFile
              ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
              : 'Clique para selecionar um vídeo de gameplay (MP4, MOV, WebM até 500 MB)'}
          </p>
          <p className="text-xs text-slate-400">
            O arquivo é inspecionado pelo ffprobe no servidor sem simulações
          </p>
        </div>

        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={authorized}
            onChange={(e) => setAuthorized(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-cyan-500 rounded"
          />
          <span className="text-xs text-slate-300 leading-relaxed">
            Confirmo que este vídeo de gameplay é de minha autoria ou possui autorização explícita
            para análise, corte vertical, legendagem e armazenamento neste estúdio.
          </span>
        </label>

        {uploading && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono text-cyan-400 tabular-nums">
              <span>Enviando e analisando stream...</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-cyan-400 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-950/25 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.06]">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={enableNarration}
              onChange={(e) => setEnableNarration(e.target.checked)}
              className="w-4 h-4 accent-cyan-500"
            />
            <span>Incluir narração opcional em PT-BR ao executar pipeline de 3 cortes</span>
          </label>

          <button
            type="submit"
            disabled={uploading || !selectedFile}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-40 cursor-pointer"
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UploadCloud className="w-4 h-4" />
            )}
            <span>{uploading ? 'Enviando...' : 'Enviar vídeo autorizado'}</span>
          </button>
        </div>
      </form>

      {/* Uploaded Videos Library */}
      <div className="border border-white/10 rounded-xl bg-[#111620] divide-y divide-white/[0.06]">
        <div className="p-5 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">
            Vídeos de origem ({db.videos.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('analysis')}
            className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
          >
            Ir para Central de Análise
          </button>
        </div>

        {db.videos.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Nenhum vídeo enviado ainda. Utilize o formulário acima para enviar o primeiro gameplay.
          </div>
        ) : (
          db.videos.map((v: VideoRecord) => {
            const isBusy = busyVideoId === v.id;
            return (
              <div
                key={v.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-28 h-16 rounded-lg bg-[#090B0F] border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                    {v.thumbnailUrl ? (
                      <img
                        src={v.thumbnailUrl}
                        alt={v.originalName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Film className="w-5 h-5 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-white truncate">{v.originalName}</p>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      {v.width}x{v.height} · {v.fps} fps · {formatTimecode(v.durationSec)} ·{' '}
                      {v.hasAudio ? 'Com áudio' : 'Sem áudio'} · {formatBytes(v.sizeBytes)}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Enviado em {formatDateTime(v.uploadedAt)} · Status: {v.status}
                    </p>
                    {v.errorMessage && (
                      <p className="text-xs text-rose-400">{v.errorMessage}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onAnalyzeOnly(v.id)}
                    className="px-3 py-2 rounded-lg border border-white/15 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {isBusy ? 'Analisando...' : 'Apenas analisar'}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onRunPipeline(v.id, enableNarration)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isBusy ? 'Executando agentes...' : 'Produzir 3 cortes 9:16'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDelete(v.id)}
                    aria-label="Excluir vídeo"
                    className="p-2 rounded-lg border border-white/10 text-slate-400 hover:text-rose-400 hover:border-rose-500/30 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* RADAR & AUDITORIA DE DIREITOS — Descoberta e Licenciamento Autônomo */}
      <div className="border border-white/10 rounded-xl bg-[#111620] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Radar className="w-4 h-4 text-cyan-400" />
              <span>RADAR & AUDITORIA DE DIREITOS (Descoberta + Licenciamento + Contato)</span>
            </h3>
            <p className="text-xs text-slate-400">
              Descoberta contínua no YouTube, auditoria rigorosa de direitos comerciais via Gemini e contato personalizado com criadores. Silêncio nunca é consentimento.
            </p>
          </div>

          <button
            type="button"
            disabled={cycleBusy || radarBusy}
            onClick={handleAutonomousCycle}
            className="h-9 px-3.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap cursor-pointer shadow-sm"
          >
            {cycleBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>{cycleBusy ? 'Executando Ciclo...' : 'Ciclo Autônomo Completo'}</span>
          </button>
        </div>

        <form onSubmit={handleRadarSearch} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={radarQuery}
            onChange={(e) => setRadarQuery(e.target.value)}
            placeholder="Ex.: GTA 6 gameplay live, GTA VI gameplay 4k, Stoic GTA, Orbital..."
            className="flex-1 h-10 px-3.5 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={radarBusy || cycleBusy}
            className="h-10 px-4 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {radarBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>{radarBusy ? 'Pesquisando YouTube...' : 'Pesquisar Fontes'}</span>
          </button>
        </form>

        {radarError && (
          <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300">
            {radarError}
          </div>
        )}

        {radarNotice && (
          <div className="p-3 rounded-lg border border-cyan-500/30 bg-cyan-950/25 text-xs text-cyan-200">
            {radarNotice}
          </div>
        )}

        {db.radarResults && db.radarResults.length > 0 ? (
          <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg bg-[#0B0F17]">
            {db.radarResults.map((item: RadarResult) => {
              const auditStatus: RightsAuditStatus = item.rightsAuditStatus || 'pending_review';
              const isActionBusy = actionBusyId === item.id;
              const isReplying = replyingSourceId === item.id;
              const isExpanded = expandedSourceId === item.id;
              const hasRecentContact =
                item.contactRecord?.sentAt &&
                Date.now() - new Date(item.contactRecord.sentAt).getTime() < 24 * 60 * 60 * 1000;

              let badgeColor = 'border-slate-500/40 bg-slate-800/60 text-slate-300';
              let badgeText = 'PENDENTE DE AUDITORIA';
              if (auditStatus === 'rights_verified') {
                badgeColor = 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300';
                badgeText = 'DIREITOS VERIFICADOS';
              } else if (auditStatus === 'permission_received') {
                badgeColor = 'border-teal-500/40 bg-teal-950/40 text-teal-300';
                badgeText = 'AUTORIZAÇÃO CONCEDIDA';
              } else if (auditStatus === 'permission_requested') {
                badgeColor = 'border-cyan-500/40 bg-cyan-950/40 text-cyan-300';
                badgeText = 'CONTATO ENVIADO';
              } else if (auditStatus === 'permission_required') {
                badgeColor = 'border-amber-500/40 bg-amber-950/40 text-amber-300';
                badgeText = 'AUTORIZAÇÃO NECESSÁRIA';
              } else if (auditStatus === 'rejected') {
                badgeColor = 'border-rose-500/40 bg-rose-950/40 text-rose-300';
                badgeText = 'USO REJEITADO';
              }

              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-24 h-14 rounded object-cover border border-white/10 shrink-0 bg-[#090B0F]"
                        />
                      ) : (
                        <div className="w-24 h-14 rounded border border-white/10 bg-[#090B0F] flex items-center justify-center shrink-0">
                          <Film className="w-4 h-4 text-slate-600" />
                        </div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {item.isLive && (
                            <span className="px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-950/40 text-[10px] font-mono font-semibold text-rose-300 shrink-0">
                              AO VIVO
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${badgeColor}`}
                          >
                            {badgeText}
                          </span>
                          {typeof item.commercialViabilityScore === 'number' && (
                            <span className="px-1.5 py-0.5 rounded border border-purple-500/30 bg-purple-950/30 text-[10px] font-mono text-purple-300">
                              Viabilidade: {item.commercialViabilityScore}/100
                            </span>
                          )}
                        </div>

                        <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                          Canal: <strong className="text-slate-200">{item.channelTitle}</strong> · Duração: {item.durationText} · {formatDateTime(item.publishedAt)}
                        </p>
                        <p className="text-[11px] text-amber-300/90">{item.accessNotice}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0 self-start md:self-center">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/5 text-[11px] text-slate-300 hover:bg-white/10 whitespace-nowrap cursor-pointer"
                      >
                        <span>YouTube</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>

                      <button
                        type="button"
                        disabled={isActionBusy}
                        onClick={() => handleAudit(item.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200 hover:bg-amber-500/20 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {isActionBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3 h-3" />
                        )}
                        <span>Auditar Direitos</span>
                      </button>

                      <button
                        type="button"
                        disabled={isActionBusy || Boolean(hasRecentContact && auditStatus === 'permission_requested')}
                        onClick={() => handleContact(item.id)}
                        title={hasRecentContact ? 'Contato recente já enviado nas últimas 24h (Anti-Spam ativo)' : 'Solicitar autorização por escrito'}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-[11px] text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap cursor-pointer disabled:opacity-40"
                      >
                        <Mail className="w-3 h-3" />
                        <span>Contatar Criador</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReplyingSourceId(isReplying ? null : item.id);
                          setReplyTextInput('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-500/30 bg-teal-500/10 text-[11px] text-teal-200 hover:bg-teal-500/20 whitespace-nowrap cursor-pointer"
                      >
                        <MessageSquareReply className="w-3 h-3" />
                        <span>{isReplying ? 'Fechar' : 'Registrar Resposta'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedSourceId(isExpanded ? null : item.id)}
                        className="p-1.5 rounded-lg border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                        title="Ver detalhes de auditoria e evidências"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Inline Reply Form */}
                  {isReplying && (
                    <div className="p-3 rounded-lg border border-teal-500/30 bg-teal-950/20 space-y-2">
                      <p className="text-[11px] text-teal-200 font-medium">
                        Registrar resposta recebida do criador ({item.channelTitle}):
                      </p>
                      <textarea
                        rows={2}
                        value={replyTextInput}
                        onChange={(e) => setReplyTextInput(e.target.value)}
                        placeholder="Ex.: 'Olá! Autorizamos o uso das cenas no Shorts de vocês com os devidos créditos ao nosso canal.'"
                        className="w-full p-2 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setReplyingSourceId(null)}
                          className="px-2.5 py-1 rounded text-xs text-slate-400 hover:text-white cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={!replyTextInput.trim() || isActionBusy}
                          onClick={() => handleReplySubmit(item.id)}
                          className="px-3 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {isActionBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                          <span>Interpretar & Atualizar Licença (IA)</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Expanded Evidence & History Details */}
                  {isExpanded && (
                    <div className="p-3.5 rounded-lg border border-white/10 bg-[#090B0F] text-xs space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-300">
                        <div>
                          <strong className="text-white block mb-0.5">Auditoria de Direitos (CONTATO + RADAR):</strong>
                          <p className="text-[11px] text-slate-400">
                            {item.auditEvidence?.[0]?.evidenceNotes || 'Auditoria automática pendente.'}
                          </p>
                        </div>
                        <div>
                          <strong className="text-white block mb-0.5">Titular / Licença Declarada:</strong>
                          <p className="text-[11px] text-slate-400">
                            {item.auditEvidence?.[0]?.publishedBy || item.channelTitle} (Licença: {item.auditEvidence?.[0]?.declaredLicense || 'Não declarada / YouTube Standard'})
                          </p>
                        </div>
                      </div>

                      {item.contactRecord && (
                        <div className="border-t border-white/10 pt-2.5 space-y-1.5">
                          <strong className="text-white block text-[11px]">Histórico de Contato com o Criador:</strong>
                          <p className="text-[11px] text-slate-300 font-mono">
                            Destinatário: {item.contactRecord.recipient} | Enviado em: {formatDateTime(item.contactRecord.sentAt)} | Status: {item.contactRecord.status}
                          </p>
                          <div className="p-2 rounded bg-black/40 border border-white/5 font-mono text-[10px] text-slate-300 whitespace-pre-wrap max-h-32 overflow-y-auto">
                            {item.contactRecord.message}
                          </div>
                          {item.contactRecord.replyReceivedAt && (
                            <div className="p-2 rounded bg-teal-950/30 border border-teal-500/20 text-[11px] text-teal-200">
                              <strong>Resposta do Criador ({formatDateTime(item.contactRecord.replyReceivedAt)}):</strong>
                              <p className="italic mt-0.5">"{item.contactRecord.rawReplyText}"</p>
                              <p className="mt-1 font-semibold">Parecer: {item.contactRecord.replyInterpretation || item.contactRecord.replyNote}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Nenhum item salvo pelo RADAR ainda. Execute uma pesquisa acima ou clique em "Ciclo Autônomo Completo".
          </p>
        )}
      </div>
    </div>
  );
}
