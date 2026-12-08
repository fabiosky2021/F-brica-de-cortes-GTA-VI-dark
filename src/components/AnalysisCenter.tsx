import { useState } from 'react';
import { Loader2, Play, Scissors, Sparkles } from 'lucide-react';
import { createCut } from '../api';
import type {
  DashboardView,
  DetectedEvent,
  FactoryDatabaseState,
  VideoAnalysis,
} from '../types';
import { categoryLabel, formatTimecode } from '../utils/format';

interface AnalysisCenterProps {
  db: FactoryDatabaseState;
  selectedVideoId: string | null;
  onSelectVideo: (videoId: string) => void;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onAnalyzeVideo: (videoId: string) => Promise<void>;
  onRunPipeline: (videoId: string, enableNarration: boolean) => Promise<void>;
  onOpenCutInEditor: (cutId: string) => void;
  onNavigate: (view: DashboardView) => void;
  busyVideoId: string | null;
}

export function AnalysisCenter({
  db,
  selectedVideoId,
  onSelectVideo,
  onDatabaseUpdate,
  onAnalyzeVideo,
  onRunPipeline,
  onOpenCutInEditor,
  onNavigate,
  busyVideoId,
}: AnalysisCenterProps) {
  const [creatingEventId, setCreatingEventId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeVideo =
    db.videos.find((v) => v.id === selectedVideoId) ?? db.videos[0] ?? null;
  const analysis: VideoAnalysis | undefined = activeVideo
    ? db.analyses.find((a) => a.videoId === activeVideo.id)
    : undefined;

  async function handleSendEventToEditor(evt: DetectedEvent) {
    if (!activeVideo) return;
    setCreatingEventId(evt.id);
    setErrorMsg(null);
    try {
      const dur = Math.max(1, evt.endSec - evt.startSec);
      const res = await createCut({
        videoId: activeVideo.id,
        title: evt.title,
        category: evt.category,
        startSec: evt.startSec,
        endSec: evt.endSec,
        transcript: evt.dialogueTranscript || evt.visualDescription,
        visualSummary: evt.visualDescription,
        dynamicEditing: true,
        fastTransitions: true,
        coloredSubtitles: true,
        soundtrackMood: db.settings.defaultSoundtrackMood ?? 'phonk_intense',
        narrationEnabled: db.settings.alwaysUseAiNarration ?? true,
        narrationText:
          evt.narrationCue || evt.reactionCue || evt.suggestedHook || evt.visualDescription,
        tensionScore: evt.tensionScore,
        reactionText: evt.reactionCue || evt.suggestedHook || evt.title,
        captions: [
          {
            id: `cap-${Date.now()}`,
            startSec: 0,
            endSec: Math.min(dur, 3.5),
            text: evt.suggestedHook || evt.title,
          },
        ],
      });
      onDatabaseUpdate(res.db);
      onOpenCutInEditor(res.cut.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar trecho para o editor.');
    } finally {
      setCreatingEventId(null);
    }
  }

  if (!activeVideo) {
    return (
      <div className="border border-white/10 rounded-xl bg-[#111620] p-10 text-center space-y-4">
        <h2 className="text-lg font-semibold text-white">Central de Análise Audiovisual</h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Nenhum vídeo de gameplay foi enviado ainda. Envie um arquivo autorizado para que o
          TRANSCRITOR e o ANALISTA identifiquem os momentos reais com timestamps.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('upload')}
          className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 cursor-pointer"
        >
          Ir para Upload de Vídeos
        </button>
      </div>
    );
  }

  const isBusy = busyVideoId === activeVideo.id;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Central de Análise</h2>
          <p className="text-sm text-slate-400">
            Etapa 2: leitura visual e sonora fiel via Gemini sem inventar acontecimentos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={activeVideo.id}
            onChange={(e) => onSelectVideo(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#111620] border border-white/15 text-xs text-white"
          >
            {db.videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.originalName} ({formatTimecode(v.durationSec)})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onAnalyzeVideo(activeVideo.id)}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {isBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            )}
            <span>{analysis ? 'Reanalisar vídeo' : 'Analisar vídeo'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRunPipeline(activeVideo.id, db.settings.alwaysUseAiNarration ?? true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Produzir 3 cortes automáticos</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {activeVideo.errorMessage && (
        <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-200">
          Último erro registrado neste vídeo: {activeVideo.errorMessage}
        </div>
      )}

      {/* Video Player + Summary */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 border border-white/10 rounded-xl bg-[#111620] overflow-hidden">
          <video
            key={activeVideo.id}
            src={`/api/media/uploads/${activeVideo.filename}`}
            controls
            className="w-full aspect-video bg-black"
          />
          <div className="p-4 space-y-2 border-t border-white/10">
            <p className="text-sm font-medium text-white truncate">{activeVideo.originalName}</p>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              {activeVideo.width}x{activeVideo.height} · {activeVideo.fps} fps ·{' '}
              {formatTimecode(activeVideo.durationSec)}
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 border border-white/10 rounded-xl bg-[#111620] p-5 space-y-4">
          {!analysis ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm text-slate-300">
                Este vídeo ainda não foi analisado pelos agentes TRANSCRITOR e ANALISTA.
              </p>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onAnalyzeVideo(activeVideo.id)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
              >
                {isBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{isBusy ? 'Assistindo e analisando vídeo...' : 'Iniciar análise agora'}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-white">Resumo factual da cena</h3>
                <span className="text-xs font-mono text-slate-400">
                  {analysis.modelUsed} · {analysis.audioLanguage}
                </span>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">{analysis.summary}</p>

              <div className="pt-2 border-t border-white/[0.06] space-y-2">
                <p className="text-xs font-medium text-slate-400">
                  Transcrição de falas ({analysis.transcript.length} segmentos)
                </p>
                {analysis.transcript.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhuma fala verbal detectada neste trecho de gameplay.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-white/[0.06] border border-white/10 rounded-lg bg-[#090B0F]">
                    {analysis.transcript.map((seg, idx) => (
                      <div key={idx} className="p-2.5 text-xs flex items-start gap-3">
                        <span className="font-mono text-cyan-400 tabular-nums shrink-0">
                          {formatTimecode(seg.startSec)}
                        </span>
                        <span className="text-slate-400 shrink-0">{seg.speaker}:</span>
                        <span className="text-slate-200">{seg.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Detected Events List */}
      {analysis && (
        <div className="border border-white/10 rounded-xl bg-[#111620] divide-y divide-white/[0.06]">
          <div className="p-5 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-white">
                Acontecimentos identificados ({analysis.events.length})
              </h3>
              <p className="text-xs text-slate-400">
                Selecione qualquer momento real para ajustar ou renderizar no Editor de Cortes
              </p>
            </div>
          </div>

          {analysis.events.length === 0 ? (
            <div className="p-6 text-xs text-slate-400">
              Nenhum evento destacado foi retornado para este vídeo.
            </div>
          ) : (
            analysis.events.map((evt) => (
              <div
                key={evt.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02]"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className="text-cyan-400 tabular-nums">
                      {formatTimecode(evt.startSec)} → {formatTimecode(evt.endSec)}
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className="text-slate-300">{categoryLabel(evt.category)}</span>
                    {typeof evt.tensionScore === 'number' && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span className="text-amber-300 tabular-nums">
                          Tensão {evt.tensionScore}/100
                        </span>
                      </>
                    )}
                    {typeof evt.relevanceScore === 'number' && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-300 tabular-nums">
                          Relevância {evt.relevanceScore}/100
                        </span>
                      </>
                    )}
                    {evt.recommendedForCut && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span className="text-emerald-400">Recomendado pelo Seletor</span>
                      </>
                    )}
                  </div>
                  <h4 className="text-sm font-semibold text-white">{evt.title}</h4>
                  <p className="text-xs text-slate-300 leading-relaxed">{evt.visualDescription}</p>
                  {evt.reactionCue && (
                    <p className="text-xs text-cyan-300">
                      Reação sugerida (topo 9:16): “{evt.reactionCue}”
                    </p>
                  )}
                  {evt.narrationCue && (
                    <p className="text-xs text-emerald-300/90">
                      Narração por IA sugerida: “{evt.narrationCue}”
                    </p>
                  )}
                  {evt.fairUseReason && (
                    <p className="text-[11px] text-slate-400 font-mono">
                      Uso aceitável ({evt.fairUseEligible === false ? 'revisar' : 'elegível'}):{' '}
                      {evt.fairUseReason}
                    </p>
                  )}
                  {evt.dialogueTranscript && (
                    <p className="text-xs text-slate-400 italic">
                      “{evt.dialogueTranscript}”
                    </p>
                  )}
                  <p className="text-xs text-slate-500">{evt.whyInteresting}</p>
                </div>

                <button
                  type="button"
                  disabled={creatingEventId === evt.id}
                  onClick={() => handleSendEventToEditor(evt)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-white hover:bg-cyan-500 hover:text-slate-950 hover:border-cyan-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {creatingEventId === evt.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Scissors className="w-3.5 h-3.5" />
                  )}
                  <span>Abrir no editor</span>
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
