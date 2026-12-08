import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  ListChecks,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  decidePublicationItem,
  deleteCut,
  deleteProductionJob,
  enqueueProductionVideo,
  retryProductionJob,
} from '../api';
import type {
  CutRecord,
  FactoryDatabaseState,
  SystemDiagnostics,
} from '../types';
import { cutStatusLabel, formatBytes, formatDateTime, formatTimecode } from '../utils/format';

interface ProductionHistoryProps {
  db: FactoryDatabaseState;
  diagnostics: SystemDiagnostics | null;
  onDatabaseRefresh: () => Promise<void>;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onOpenInEditor: (cutId: string) => void;
}

export function ProductionHistory({
  db,
  diagnostics,
  onDatabaseRefresh,
  onDatabaseUpdate,
  onOpenInEditor,
}: ProductionHistoryProps) {
  const [activeTab, setActiveTab] = useState<'cuts' | 'production_queue' | 'publication_queue'>('cuts');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'review' | 'rejected'>(
    'all'
  );
  const [previewCut, setPreviewCut] = useState<CutRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedVideoToEnqueue, setSelectedVideoToEnqueue] = useState<string>(
    db.videos[0]?.id ?? ''
  );

  const productionQueue = db.productionQueue ?? [];
  const publicationQueue = db.publicationQueue ?? [];

  const filteredCuts = db.cuts.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        c.title.toLowerCase().includes(q) ||
        c.videoName.toLowerCase().includes(q) ||
        c.transcript.toLowerCase().includes(q)
      );
    }
    return true;
  });

  async function handleDelete(cutId: string) {
    await deleteCut(cutId);
    if (previewCut?.id === cutId) setPreviewCut(null);
    await onDatabaseRefresh();
  }

  async function handleEnqueueVideo() {
    if (!selectedVideoToEnqueue) return;
    setBusyId('enqueue');
    setActionError(null);
    setActionMsg(null);
    try {
      const res = await enqueueProductionVideo(selectedVideoToEnqueue, { force: true });
      onDatabaseUpdate(res.db);
      setActionMsg(
        res.created
          ? `Job ${res.job.id} adicionado à fila de produção (MODO MIX INTELIGENTE).`
          : `Vídeo já possui job ativo/concluído (${res.job.id}).`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao enfileirar vídeo.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetryJob(jobId: string) {
    setBusyId(jobId);
    setActionError(null);
    try {
      const res = await retryProductionJob(jobId);
      onDatabaseUpdate(res.db);
      setActionMsg(`Job ${jobId} reenfileirado para execução.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao re-enfileirar job.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteJob(jobId: string) {
    setBusyId(jobId);
    setActionError(null);
    try {
      const res = await deleteProductionJob(jobId);
      onDatabaseUpdate(res.db);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao remover job.');
    } finally {
      setBusyId(null);
    }
  }

  async function handlePublicationDecision(
    itemId: string,
    decision: 'approve' | 'reject'
  ) {
    setBusyId(itemId);
    setActionError(null);
    setActionMsg(null);
    try {
      const res = await decidePublicationItem(itemId, decision);
      onDatabaseUpdate(res.db);
      setActionMsg(
        decision === 'approve'
          ? 'Short autorizado pelo proprietário na Fila de Publicação YouTube Shorts (sem disparo externo automático).'
          : 'Short rejeitado na Fila de Publicação.'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao atualizar fila de publicação.');
    } finally {
      setBusyId(null);
    }
  }

  function handleCopyMetadata(title: string, description: string, tags: string[]) {
    const text = `${title}\n\n${description}\n\nTags: ${tags.join(', ')}`;
    void navigator.clipboard?.writeText(text);
    setActionMsg('Título, descrição e tags copiados para a área de transferência.');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">
            Histórico, Fila de Produção e YouTube Shorts
          </h2>
          <p className="text-sm text-slate-400">
            Registro auditável de MP4 em data/outputs/, fila persistente de produção e fila controlada de publicação
          </p>
        </div>

        {/* View Switcher */}
        <div className="flex items-center gap-1 p-1 bg-[#111620] border border-white/10 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('cuts')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'cuts'
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Cortes ({db.cuts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('production_queue')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'production_queue'
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Fila de Produção ({productionQueue.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('publication_queue')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'publication_queue'
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Publicação Shorts ({publicationQueue.length})
          </button>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-950/35 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      {actionMsg && (
        <div className="p-3 rounded-lg border border-cyan-500/35 bg-cyan-950/30 text-xs text-cyan-200">
          {actionMsg}
        </div>
      )}

      {activeTab === 'cuts' && (
        <>
          {/* Filter & Search Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#111620] border border-white/10 rounded-lg w-fit">
              {(
                [
                  ['all', 'Todos'],
                  ['approved', 'Aprovados'],
                  ['review', 'Em revisão'],
                  ['rejected', 'Rejeitados'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === val
                      ? 'bg-cyan-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por título ou fala..."
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#111620] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Ledger Table */}
          <div className="border border-white/10 rounded-xl bg-[#111620] overflow-x-auto">
            {filteredCuts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                Nenhum corte encontrado para os filtros aplicados.
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] font-mono text-slate-400">
                    <th className="py-3 px-4 font-medium">Corte / Origem</th>
                    <th className="py-3 px-4 font-medium">Intervalo</th>
                    <th className="py-3 px-4 font-medium">Arquivo MP4</th>
                    <th className="py-3 px-4 font-medium">Anti-Duplicação</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {filteredCuts.map((c) => (
                    <tr key={c.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-4 max-w-[260px]">
                        <p className="font-medium text-white truncate">{c.title}</p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {c.videoName} · {formatDateTime(c.createdAt)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-300">
                        {formatTimecode(c.startSec)} → {formatTimecode(c.endSec)}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-300">
                        {c.outputUrl
                          ? `${c.width}x${c.height} · ${formatBytes(c.outputSizeBytes)}`
                          : 'Não renderizado'}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-400">
                        {c.deduplicationReport ? (
                          <span>
                            T:{(c.deduplicationReport.maxTimestampOverlapRatio * 100).toFixed(0)}% ·
                            F:{(c.deduplicationReport.maxTranscriptSimilarity * 100).toFixed(0)}% ·
                            C:{(c.deduplicationReport.maxSceneSimilarity * 100).toFixed(0)}%
                          </span>
                        ) : (
                          'Pendente'
                        )}
                        {c.monetizationReport && (
                          <span
                            className={`block text-[10px] mt-0.5 ${
                              c.monetizationReport.eligible
                                ? 'text-emerald-400'
                                : c.monetizationReport.status === 'blocked'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                            }`}
                          >
                            Monetização:{' '}
                            {c.monetizationReport.eligible
                              ? 'Elegível'
                              : c.monetizationReport.status === 'blocked'
                                ? 'Bloqueado'
                                : 'Ajustar'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-medium ${
                            c.status === 'approved'
                              ? 'text-emerald-400'
                              : c.status === 'rejected'
                                ? 'text-rose-400'
                                : 'text-amber-400'
                          }`}
                        >
                          {cutStatusLabel(c.status)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {c.outputUrl && (
                            <button
                              type="button"
                              onClick={() => setPreviewCut(c)}
                              title="Visualizar vídeo"
                              className="p-1.5 rounded border border-white/10 text-slate-300 hover:bg-white/10 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenInEditor(c.id)}
                            className="px-2.5 py-1 rounded border border-white/10 text-slate-200 hover:bg-white/10 cursor-pointer"
                          >
                            Editar
                          </button>
                          {c.outputUrl && (
                            <a
                              href={`${c.outputUrl}?download=1`}
                              title="Baixar MP4"
                              className="p-1.5 rounded border border-white/10 text-cyan-400 hover:bg-white/10"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDelete(c.id)}
                            title="Excluir corte"
                            className="p-1.5 rounded border border-white/10 text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {activeTab === 'production_queue' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-white/10 bg-[#111620] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-white">Enfileirar vídeo autorizado</p>
              <p className="text-xs text-slate-400">
                Apenas vídeos vinculados a uma fonte com status rights_verified entram na fila contínua
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedVideoToEnqueue}
                onChange={(e) => setSelectedVideoToEnqueue(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white max-w-[240px]"
              >
                {db.videos.length === 0 ? (
                  <option value="">Nenhum vídeo enviado</option>
                ) : (
                  db.videos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.originalName}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                disabled={!selectedVideoToEnqueue || busyId === 'enqueue'}
                onClick={handleEnqueueVideo}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Enfileirar</span>
              </button>
            </div>
          </div>

          <div className="border border-white/10 rounded-xl bg-[#111620] overflow-x-auto">
            {productionQueue.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                Fila de produção vazia no momento.
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] font-mono text-slate-400">
                    <th className="py-3 px-4 font-medium">Job / Vídeo</th>
                    <th className="py-3 px-4 font-medium">Estratégia</th>
                    <th className="py-3 px-4 font-medium">Etapa</th>
                    <th className="py-3 px-4 font-medium">Tentativas</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {productionQueue.map((job) => (
                    <tr key={job.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-4 max-w-[260px]">
                        <p className="font-medium text-white truncate">{job.videoName}</p>
                        <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                          {job.id} · Fonte {job.radarSourceId}
                        </p>
                        {job.lastError && (
                          <p className="text-[11px] text-rose-300 mt-1">{job.lastError}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-300">
                        {job.strategy} · {job.targetDurationSec}s
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-300">{job.stage}</td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-300">
                        {job.attempts}/{job.maxAttempts}
                      </td>
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className={
                            job.status === 'completed'
                              ? 'text-emerald-400'
                              : job.status === 'failed'
                                ? 'text-rose-400'
                                : job.status === 'analyzing' || job.status === 'rendering'
                                  ? 'text-cyan-400'
                                  : 'text-amber-400'
                          }
                        >
                          {job.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {job.status === 'failed' && (
                            <button
                              type="button"
                              disabled={busyId === job.id}
                              onClick={() => handleRetryJob(job.id)}
                              title="Reenfileirar job"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-500/35 text-cyan-300 hover:bg-cyan-500/10 cursor-pointer"
                            >
                              <RotateCw className="w-3 h-3" />
                              <span>Retentar</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={
                              busyId === job.id ||
                              job.status === 'analyzing' ||
                              job.status === 'rendering'
                            }
                            onClick={() => handleDeleteJob(job.id)}
                            title="Remover da fila"
                            className="p-1.5 rounded border border-white/10 text-slate-400 hover:text-rose-400 disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === 'publication_queue' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-cyan-500/25 bg-cyan-950/15 flex items-start gap-3 text-xs text-cyan-100">
            <ListChecks className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-white">
                Política de Publicação YouTube Shorts (Sem disparo automático externo)
              </p>
              <p className="text-slate-300 leading-relaxed">
                {diagnostics?.youtubeUploadOAuth?.statusDescription ??
                  'Os Shorts produzidos e validados entram aqui para revisão do proprietário. Nenhuma publicação externa é executada sem autorização explícita e credencial OAuth 2.0 (youtube.upload).'}
              </p>
            </div>
          </div>

          {publicationQueue.length === 0 ? (
            <div className="p-10 text-center border border-white/10 rounded-xl bg-[#111620] text-xs text-slate-400">
              Nenhum Short na fila de publicação ainda. Execute o pipeline para gerar Shorts 9:16 validados.
            </div>
          ) : (
            <div className="space-y-3">
              {publicationQueue.map((item) => (
                <div
                  key={item.id}
                  className="p-5 rounded-xl border border-white/10 bg-[#111620] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white">{item.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                          item.status === 'ready_to_publish'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : item.status === 'rejected'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {item.status === 'ready_to_publish'
                          ? 'PRONTO PARA PUBLICAR'
                          : item.status === 'rejected'
                            ? 'REJEITADO'
                            : 'AGUARDANDO PROPRIETÁRIO'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">
                      {item.description}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400">
                      {item.filePath} · {item.width}x{item.height} · {item.durationSec.toFixed(1)}s ·
                      Tags: {item.tags.join(', ')}
                    </p>
                    {item.monetizationSummary && (
                      <p
                        className={`text-[11px] ${
                          item.monetizationStatus === 'eligible'
                            ? 'text-emerald-400'
                            : item.monetizationStatus === 'blocked'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {item.monetizationSummary}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyMetadata(item.title, item.description, item.tags)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar metadados</span>
                    </button>

                    <a
                      href={`${item.outputUrl}?download=1`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 text-xs text-cyan-300 hover:bg-white/10"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar MP4</span>
                    </a>

                    {item.status !== 'ready_to_publish' && (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handlePublicationDecision(item.id, 'approve')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Autorizar</span>
                      </button>
                    )}

                    {item.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handlePublicationDecision(item.id, 'reject')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/35 text-xs text-rose-300 hover:bg-rose-950/40 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Rejeitar</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Video Preview Modal */}
      {previewCut && previewCut.outputUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#111620] overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-white truncate">{previewCut.title}</p>
              <button
                type="button"
                onClick={() => setPreviewCut(null)}
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex flex-col items-center gap-3">
              <div className="w-64 aspect-[9/16] bg-black rounded-lg overflow-hidden border border-white/10">
                <video
                  src={previewCut.outputUrl}
                  controls
                  autoPlay
                  className="w-full h-full object-contain"
                />
              </div>
              {previewCut.deduplicationReport && (
                <p className="text-xs text-slate-300 text-center flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{previewCut.deduplicationReport.reason}</span>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
