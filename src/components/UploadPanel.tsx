import { useRef, useState } from 'react';
import { CheckCircle2, Film, Loader2, Play, Trash2, UploadCloud } from 'lucide-react';
import { deleteVideo, uploadGameplayVideo } from '../api';
import type { DashboardView, FactoryDatabaseState, VideoRecord } from '../types';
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
    </div>
  );
}
