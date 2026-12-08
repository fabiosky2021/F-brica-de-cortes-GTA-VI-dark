import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Scissors,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { deleteCut, reviewCut } from '../api';
import type {
  CutRecord,
  DashboardView,
  FactoryDatabaseState,
  SystemDiagnostics,
} from '../types';
import { cutStatusLabel, formatBytes, formatDateTime, formatTimecode } from '../utils/format';

interface CutsGalleryProps {
  db: FactoryDatabaseState;
  diagnostics: SystemDiagnostics | null;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onDatabaseRefresh: () => Promise<void>;
  onOpenInEditor: (cutId: string) => void;
  onNavigate: (view: DashboardView) => void;
}

type GalleryStatusFilter = 'all' | 'approved' | 'review' | 'draft' | 'rejected';
type GallerySortOrder = 'newest' | 'duration_desc';

export function CutsGallery({
  db,
  diagnostics,
  onDatabaseUpdate,
  onDatabaseRefresh,
  onOpenInEditor,
  onNavigate,
}: CutsGalleryProps) {
  const [statusFilter, setStatusFilter] = useState<GalleryStatusFilter>('all');
  const [sortOrder, setSortOrder] = useState<GallerySortOrder>('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyCutId, setBusyCutId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const outputsFolderPath = diagnostics?.storagePaths?.outputsDir ?? 'data/outputs';

  const counts = useMemo(() => {
    return {
      all: db.cuts.length,
      approved: db.cuts.filter((c) => c.status === 'approved').length,
      review: db.cuts.filter((c) => c.status === 'review').length,
      draft: db.cuts.filter((c) => c.status === 'draft' || c.status === 'rendering').length,
      rejected: db.cuts.filter((c) => c.status === 'rejected').length,
    };
  }, [db.cuts]);

  const filteredCuts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = db.cuts.filter((cut) => {
      if (statusFilter === 'draft') {
        if (cut.status !== 'draft' && cut.status !== 'rendering') return false;
      } else if (statusFilter !== 'all' && cut.status !== statusFilter) {
        return false;
      }

      if (query) {
        return (
          cut.title.toLowerCase().includes(query) ||
          cut.videoName.toLowerCase().includes(query) ||
          cut.category.toLowerCase().includes(query) ||
          cut.transcript.toLowerCase().includes(query)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'duration_desc') {
        return b.durationSec - a.durationSec;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [db.cuts, searchQuery, sortOrder, statusFilter]);

  async function handleCopyPath() {
    try {
      await navigator.clipboard?.writeText(outputsFolderPath);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 2000);
    } catch {
      setErrorMsg('Não foi possível copiar automaticamente. Copie o caminho manualmente.');
    }
  }

  async function handleReview(cut: CutRecord, decision: 'approved' | 'rejected') {
    setBusyCutId(cut.id);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await reviewCut(
        cut.id,
        decision,
        decision === 'approved' ? 'Aprovado pela Galeria de Cortes' : 'Reprovado pela Galeria de Cortes'
      );
      onDatabaseUpdate(res.db);
      setFeedbackMsg(
        decision === 'approved'
          ? `Corte "${cut.title}" aprovado e liberado na fila.`
          : `Corte "${cut.title}" marcado como rejeitado.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar revisão do corte.');
    } finally {
      setBusyCutId(null);
    }
  }

  async function handleDelete(cutId: string) {
    setBusyCutId(cutId);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await deleteCut(cutId);
      setConfirmDeleteId(null);
      await onDatabaseRefresh();
      setFeedbackMsg('Corte removido da galeria e de data/outputs/.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir corte.');
    } finally {
      setBusyCutId(null);
    }
  }

  const renderedCount = db.cuts.filter((c) => Boolean(c.outputUrl)).length;

  return (
    <div className="space-y-6">
      {/* Header & Folder Location */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-white">Galeria de Vídeos Cortados (9:16)</h2>
          <p className="text-sm text-slate-400">
            Reproduza, revise, baixe MP4/legendas SRT e gerencie todos os Shorts cortados em formato vertical.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Enviar vídeo</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('thumbnail')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/15 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Gerar capa 9:16</span>
          </button>
        </div>
      </div>

      {/* Physical Folder Location Notice */}
      <div className="p-4 rounded-xl border border-white/10 bg-[#111620] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <FolderOpen className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-white">
              Pasta local onde os vídeos cortados (.mp4 e .srt) são salvos
            </p>
            <p className="text-xs font-mono text-cyan-300 break-all">
              {outputsFolderPath}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {renderedCount} MP4 renderizados · {db.cuts.length} registros no total · Vídeos brutos ficam em data/uploads/
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopyPath}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-[#090B0F] text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copiedPath ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span>Caminho copiado</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar caminho</span>
            </>
          )}
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-950/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {feedbackMsg && (
        <div className="p-3 rounded-lg border border-cyan-500/35 bg-cyan-950/30 text-xs text-cyan-200">
          {feedbackMsg}
        </div>
      )}

      {/* Filter Tabs + Search + Sort */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#111620] border border-white/10 rounded-lg overflow-x-auto">
          {(
            [
              ['all', `Todos (${counts.all})`],
              ['approved', `Aprovados (${counts.approved})`],
              ['review', `Em revisão (${counts.review})`],
              ['draft', `Rascunhos (${counts.draft})`],
              ['rejected', `Rejeitados (${counts.rejected})`],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === val
                  ? 'bg-cyan-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar corte ou vídeo..."
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#111620] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <select
            aria-label="Ordenar cortes"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as GallerySortOrder)}
            className="h-10 px-3 rounded-lg bg-[#111620] border border-white/10 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="newest">Mais recentes</option>
            <option value="duration_desc">Maior duração</option>
          </select>
        </div>
      </div>

      {/* Empty State or Video Cards Grid */}
      {filteredCuts.length === 0 ? (
        <div className="border border-white/10 rounded-xl bg-[#111620] p-12 text-center space-y-4">
          <Film className="w-10 h-10 text-slate-500 mx-auto" />
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-semibold text-white">
              {db.cuts.length === 0
                ? 'Nenhum vídeo cortado na galeria ainda'
                : 'Nenhum corte corresponde ao filtro selecionado'}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {db.cuts.length === 0
                ? 'Assim que o pipeline ou o Editor renderizar um Short 9:16, o arquivo MP4 aparecerá aqui e será salvo automaticamente na pasta data/outputs/.'
                : 'Altere os filtros acima ou limpe a busca para visualizar os outros cortes.'}
            </p>
          </div>
          {db.cuts.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>Enviar vídeo e gerar cortes</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hermes')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-white/15 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Pedir ao Hermes</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {filteredCuts.map((cut) => {
            const isBusy = busyCutId === cut.id;
            const statusColorClass =
              cut.status === 'approved'
                ? 'text-emerald-400'
                : cut.status === 'rejected'
                  ? 'text-rose-400'
                  : cut.status === 'rendering'
                    ? 'text-cyan-400'
                    : 'text-amber-400';

            return (
              <article
                key={cut.id}
                className="rounded-xl border border-white/10 bg-[#111620] p-4 flex flex-col gap-3.5"
              >
                {/* 9:16 Video Player */}
                <div className="w-full aspect-[9/16] rounded-lg bg-black border border-white/10 overflow-hidden flex items-center justify-center">
                  {cut.outputUrl ? (
                    <video
                      src={`${cut.outputUrl}?t=${encodeURIComponent(cut.renderedAt ?? cut.createdAt)}`}
                      poster={cut.thumbnailUrl ?? undefined}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="p-4 text-center space-y-2">
                      {cut.status === 'rendering' ? (
                        <Loader2 className="w-6 h-6 text-cyan-400 animate-spin mx-auto" />
                      ) : (
                        <Film className="w-6 h-6 text-slate-500 mx-auto" />
                      )}
                      <p className="text-xs font-medium text-slate-300">
                        {cutStatusLabel(cut.status)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {cut.errorMessage || 'Abra no editor para renderizar o MP4 9:16.'}
                      </p>
                    </div>
                  )}
                </div>

                {/* Title & Unboxed Metadata */}
                <div className="space-y-1.5 flex-1">
                  <h3 className="text-sm font-semibold text-white line-clamp-2 leading-snug">
                    {cut.title}
                  </h3>

                  <p className="text-xs text-slate-400 truncate">
                    {cut.videoName} · {cut.category}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                    <span>
                      {formatTimecode(cut.startSec)}–{formatTimecode(cut.endSec)} ({cut.durationSec.toFixed(1)}s)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {cut.width}x{cut.height}
                    </span>
                    {cut.outputSizeBytes > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatBytes(cut.outputSizeBytes)}</span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 tabular-nums pt-0.5">
                    <span className={`font-medium ${statusColorClass}`}>
                      {cutStatusLabel(cut.status)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(cut.renderedAt ?? cut.createdAt)}</span>
                  </div>

                  {cut.deduplicationReport && (
                    <p className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-0.5">
                      <ShieldCheck
                        className={`w-3.5 h-3.5 shrink-0 ${
                          cut.deduplicationReport.passed ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      />
                      <span className="truncate">
                        {cut.deduplicationReport.passed
                          ? 'Anti-duplicação aprovada'
                          : 'Atenção: similaridade detectada'}
                      </span>
                    </p>
                  )}

                  {cut.monetizationReport && (
                    <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                      <ShieldCheck
                        className={`w-3.5 h-3.5 shrink-0 ${
                          cut.monetizationReport.eligible
                            ? 'text-emerald-400'
                            : cut.monetizationReport.status === 'review_required'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      />
                      <span className="truncate">
                        {cut.monetizationReport.eligible
                          ? 'Monetização & uso aceitável OK'
                          : cut.monetizationReport.status === 'review_required'
                            ? 'Monetização requer ajuste'
                            : 'Bloqueado para monetização'}
                      </span>
                    </p>
                  )}
                </div>

                {/* Review Quick Controls */}
                {cut.status === 'review' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReview(cut, 'approved')}
                      className="h-9 px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Aprovar</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReview(cut, 'rejected')}
                      className="h-9 px-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reprovar</span>
                    </button>
                  </div>
                )}

                {/* Primary Card Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                  {cut.outputUrl && (
                    <a
                      href={`${cut.outputUrl}?download=1`}
                      className="flex-1 h-9 px-3 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar MP4</span>
                    </a>
                  )}

                  {cut.srtUrl && (
                    <a
                      href={`${cut.srtUrl}?download=1`}
                      title="Baixar legendas SRT"
                      className="h-9 px-2.5 rounded-lg border border-white/15 text-xs text-slate-200 hover:bg-white/10 inline-flex items-center justify-center gap-1 whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>SRT</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenInEditor(cut.id)}
                    title="Abrir no Editor de cortes"
                    className="h-9 px-2.5 rounded-lg border border-white/15 text-xs text-slate-200 hover:bg-white/10 inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>Editor</span>
                  </button>

                  {confirmDeleteId === cut.id ? (
                    <div className="w-full flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDelete(cut.id)}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy ? 'Excluindo...' : 'Confirmar exclusão'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8 px-2.5 rounded-lg border border-white/15 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(cut.id)}
                      title="Excluir corte"
                      aria-label={`Excluir ${cut.title}`}
                      className="h-9 w-9 rounded-lg border border-white/10 text-slate-400 hover:text-rose-400 hover:border-rose-500/35 inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
