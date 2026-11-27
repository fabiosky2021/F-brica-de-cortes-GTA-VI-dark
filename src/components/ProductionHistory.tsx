import { useState } from 'react';
import { Download, Eye, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { deleteCut } from '../api';
import type { CutRecord, FactoryDatabaseState } from '../types';
import { cutStatusLabel, formatBytes, formatDateTime, formatTimecode } from '../utils/format';

interface ProductionHistoryProps {
  db: FactoryDatabaseState;
  onDatabaseRefresh: () => Promise<void>;
  onOpenInEditor: (cutId: string) => void;
}

export function ProductionHistory({
  db,
  onDatabaseRefresh,
  onOpenInEditor,
}: ProductionHistoryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'review' | 'rejected'>(
    'all'
  );
  const [previewCut, setPreviewCut] = useState<CutRecord | null>(null);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Histórico de Produções</h2>
          <p className="text-sm text-slate-400">
            Registro auditável de cortes MP4 e base de consulta do sistema anti-duplicação
          </p>
        </div>
      </div>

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
