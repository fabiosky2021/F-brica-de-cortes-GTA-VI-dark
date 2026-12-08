import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { createCut, renderCut, reviewCut, updateCut } from '../api';
import type { CaptionSegment, CutRecord, DashboardView, FactoryDatabaseState } from '../types';
import { cutStatusLabel, formatBytes, formatTimecode } from '../utils/format';

interface CutEditorProps {
  db: FactoryDatabaseState;
  selectedCutId: string | null;
  onSelectCut: (cutId: string) => void;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onNavigate: (view: DashboardView) => void;
}

export function CutEditor({
  db,
  selectedCutId,
  onSelectCut,
  onDatabaseUpdate,
  onNavigate,
}: CutEditorProps) {
  const activeCut: CutRecord | undefined =
    db.cuts.find((c) => c.id === selectedCutId) ?? db.cuts[0];
  const sourceVideo = activeCut
    ? db.videos.find((v) => v.id === activeCut.videoId)
    : db.videos[0];

  const [title, setTitle] = useState('');
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(10);
  const [cropPan, setCropPan] = useState(0);
  const [dynamicEditing, setDynamicEditing] = useState(true);
  const [fastTransitions, setFastTransitions] = useState(true);
  const [coloredSubtitles, setColoredSubtitles] = useState(true);
  const [soundtrackMood, setSoundtrackMood] = useState<'none' | 'phonk_intense' | 'electronic_beat'>(
    'phonk_intense'
  );
  const [reactionText, setReactionText] = useState('');
  const [captions, setCaptions] = useState<CaptionSegment[]>([]);
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const [narrationText, setNarrationText] = useState('');
  const [narrationVoice, setNarrationVoice] = useState('Kore');
  const [busyState, setBusyState] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!activeCut) return;
    setTitle(activeCut.title);
    setStartSec(activeCut.startSec);
    setEndSec(activeCut.endSec);
    setCropPan(activeCut.cropPan);
    setDynamicEditing(activeCut.dynamicEditing !== false);
    setFastTransitions(activeCut.fastTransitions !== false);
    setColoredSubtitles(activeCut.coloredSubtitles !== false);
    setSoundtrackMood(
      activeCut.soundtrackMood ?? db.settings.defaultSoundtrackMood ?? 'phonk_intense'
    );
    setReactionText(activeCut.reactionText ?? '');
    setCaptions(activeCut.captions ?? []);
    setNarrationEnabled(activeCut.narrationEnabled);
    setNarrationText(activeCut.narrationText);
    setNarrationVoice(activeCut.narrationVoice || 'Kore');
    setErrorMsg(null);
    setStatusMsg(null);
  }, [activeCut?.id]);

  async function handleCreateManualCut() {
    if (!sourceVideo) return;
    setBusyState('create');
    setErrorMsg(null);
    try {
      const end = Math.min(sourceVideo.durationSec, 15);
      const res = await createCut({
        videoId: sourceVideo.id,
        title: `Corte manual · ${sourceVideo.originalName}`,
        category: 'acao',
        startSec: 0,
        endSec: Math.max(1, end),
        dynamicEditing: true,
        fastTransitions: true,
        coloredSubtitles: true,
        soundtrackMood: db.settings.defaultSoundtrackMood ?? 'phonk_intense',
        narrationEnabled: db.settings.alwaysUseAiNarration ?? true,
      });
      onDatabaseUpdate(res.db);
      onSelectCut(res.cut.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar corte.');
    } finally {
      setBusyState(null);
    }
  }

  async function handleSaveAndRender() {
    if (!activeCut) return;
    setBusyState('render');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await updateCut(activeCut.id, {
        title,
        startSec,
        endSec,
        cropPan,
        dynamicEditing,
        fastTransitions,
        coloredSubtitles,
        soundtrackMood,
        reactionText,
        captions,
        narrationEnabled,
        narrationText,
        narrationVoice,
      });
      const rendered = await renderCut(activeCut.id);
      onDatabaseUpdate(rendered.db);
      setStatusMsg(
        `MP4 9:16 (${rendered.cut.width}x${rendered.cut.height}, ${formatBytes(rendered.cut.outputSizeBytes)}) gerado pelo FFmpeg e auditado pelo Revisor.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao renderizar corte.');
    } finally {
      setBusyState(null);
    }
  }

  async function handleHumanDecision(decision: 'approved' | 'rejected') {
    if (!activeCut) return;
    setBusyState(decision);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await reviewCut(activeCut.id, decision);
      onDatabaseUpdate(res.db);
      setStatusMsg(
        decision === 'approved'
          ? 'Corte aprovado e registrado no histórico anti-duplicação.'
          : 'Corte marcado como rejeitado.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro na aprovação.');
    } finally {
      setBusyState(null);
    }
  }

  function addCaptionLine() {
    const relDur = Math.max(1, endSec - startSec);
    const lastEnd = captions.length > 0 ? captions[captions.length - 1].endSec : 0;
    const nextStart = Math.min(Math.max(0, lastEnd), Math.max(0, relDur - 0.5));
    const nextEnd = Math.min(relDur, nextStart + 2.5);
    setCaptions([
      ...captions,
      {
        id: `cap-${Date.now()}`,
        startSec: Math.round(nextStart * 100) / 100,
        endSec: Math.round(nextEnd * 100) / 100,
        text: 'Nova legenda PT-BR',
      },
    ]);
  }

  if (!activeCut) {
    return (
      <div className="border border-white/10 rounded-xl bg-[#111620] p-10 text-center space-y-4">
        <h2 className="text-lg font-semibold text-white">Editor de Cortes 9:16</h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          {sourceVideo
            ? 'Nenhum corte foi criado ainda para este vídeo. Execute o pipeline automático ou crie um corte manual agora.'
            : 'Envie um vídeo de gameplay primeiro para editar e renderizar cortes verticais 9:16.'}
        </p>
        {sourceVideo ? (
          <button
            type="button"
            disabled={busyState === 'create'}
            onClick={handleCreateManualCut}
            className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 cursor-pointer"
          >
            Criar corte manual agora
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 cursor-pointer"
          >
            Ir para Upload de Vídeos
          </button>
        )}
      </div>
    );
  }

  const maxDur = sourceVideo?.durationSec ?? Math.max(endSec, 60);
  const cutDur = Math.max(0.5, endSec - startSec);
  // Visual 9:16 frame position inside 16:9 preview (approx 31.6% width of 16:9)
  const cropBoxLeftPct = 34.2 + cropPan * 34.2;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Editor de Cortes 9:16</h2>
          <p className="text-sm text-slate-400">
            Etapa 3: recorte nítido sem desfoque artificial, legendas PT-BR, narração opcional e
            revisão
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={activeCut.id}
            onChange={(e) => onSelectCut(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#111620] border border-white/15 text-xs text-white max-w-xs"
          >
            {db.cuts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({cutStatusLabel(c.status)})
              </option>
            ))}
          </select>

          {sourceVideo && (
            <button
              type="button"
              disabled={busyState === 'create'}
              onClick={handleCreateManualCut}
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-white/15 text-xs text-slate-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo corte</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-950/25 text-xs text-emerald-300">
          {statusMsg}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left: Controls & Subtitle Editor */}
        <div className="lg:col-span-7 space-y-5">
          {/* Source Preview with 9:16 Crop Frame Guide */}
          {sourceVideo && (
            <div className="border border-white/10 rounded-xl bg-[#111620] overflow-hidden">
              <div className="relative bg-black aspect-video">
                <video
                  key={sourceVideo.id}
                  src={`/api/media/uploads/${sourceVideo.filename}`}
                  controls
                  className="w-full h-full object-contain"
                />
                {sourceVideo.width > sourceVideo.height && (
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 border-2 border-cyan-400/80 bg-cyan-400/10"
                    style={{
                      width: '31.6%',
                      left: `${Math.max(0, Math.min(68.4, cropBoxLeftPct))}%`,
                    }}
                  >
                    <span className="block text-[10px] font-mono bg-cyan-500 text-slate-950 px-1.5 py-0.5 w-fit font-semibold">
                      9:16 NÍTIDO
                    </span>
                  </div>
                )}
              </div>
              <div className="p-4 border-t border-white/10 space-y-3">
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs text-slate-400">Título do corte</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs text-slate-400 font-mono tabular-nums">
                      Enquadramento horizontal (Pan: {cropPan.toFixed(2)})
                    </span>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.05}
                      value={cropPan}
                      onChange={(e) => setCropPan(Number(e.target.value))}
                      className="w-full accent-cyan-500 mt-2"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs text-slate-400">Início (seg)</span>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, endSec - 0.5)}
                      step={0.1}
                      value={startSec}
                      onChange={(e) => setStartSec(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs font-mono tabular-nums text-white"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs text-slate-400">Fim (seg)</span>
                    <input
                      type="number"
                      min={startSec + 0.5}
                      max={maxDur}
                      step={0.1}
                      value={endSec}
                      onChange={(e) => setEndSec(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs font-mono tabular-nums text-white"
                    />
                  </label>
                  <div className="space-y-1">
                    <span className="text-xs text-slate-400">Duração do corte</span>
                    <div className="h-9 px-3 rounded-lg bg-[#090B0F] border border-white/10 flex items-center text-xs font-mono tabular-nums text-cyan-400">
                      {formatTimecode(cutDur)}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-white/[0.06]">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-xs text-slate-400">
                        Reação / Gancho no topo (overlay seguro 9:16)
                      </span>
                      <input
                        type="text"
                        maxLength={100}
                        value={reactionText}
                        onChange={(e) => setReactionText(e.target.value)}
                        placeholder="Ex.: Olha a altura desse salto em Vice City!"
                        className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-600"
                      />
                    </label>

                    <label className="space-y-1 block">
                      <span className="text-xs text-slate-400">
                        Trilha sonora rítmica de fundo
                      </span>
                      <select
                        value={soundtrackMood}
                        onChange={(e) =>
                          setSoundtrackMood(
                            e.target.value as 'none' | 'phonk_intense' | 'electronic_beat'
                          )
                        }
                        className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
                      >
                        <option value="phonk_intense">Phonk intenso (136 BPM · alta adrenalina)</option>
                        <option value="electronic_beat">Batida eletrônica (128 BPM · ritmo constante)</option>
                        <option value="none">Sem trilha de fundo (somente áudio/narração)</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid sm:grid-cols-3 gap-2.5 pt-1">
                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dynamicEditing}
                        onChange={(e) => setDynamicEditing(e.target.checked)}
                        className="w-4 h-4 accent-cyan-500"
                      />
                      <span>Zoom dinâmico em tensão</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fastTransitions}
                        onChange={(e) => setFastTransitions(e.target.checked)}
                        className="w-4 h-4 accent-cyan-500"
                      />
                      <span>Cortes e transições rápidas</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={coloredSubtitles}
                        onChange={(e) => setColoredSubtitles(e.target.checked)}
                        className="w-4 h-4 accent-cyan-500"
                      />
                      <span>Legendas coloridas destacadas</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Captions Editor (PT-BR) */}
          <div className="border border-white/10 rounded-xl bg-[#111620] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">Legendas em Português (PT-BR)</h3>
                <p className="text-xs text-slate-400">
                  Tempos relativos ao início do corte (0.0s até {cutDur.toFixed(1)}s)
                </p>
              </div>
              <button
                type="button"
                onClick={addCaptionLine}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar bloco</span>
              </button>
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {captions.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma legenda definida ainda.</p>
              ) : (
                captions.map((cap, idx) => (
                  <div
                    key={cap.id}
                    className="grid grid-cols-[72px_72px_1fr_32px] gap-2 items-center"
                  >
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={cutDur}
                      value={cap.startSec}
                      onChange={(e) => {
                        const copy = [...captions];
                        copy[idx] = { ...cap, startSec: Number(e.target.value) };
                        setCaptions(copy);
                      }}
                      className="h-9 px-2 rounded bg-[#090B0F] border border-white/15 text-xs font-mono tabular-nums text-white"
                    />
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={cutDur}
                      value={cap.endSec}
                      onChange={(e) => {
                        const copy = [...captions];
                        copy[idx] = { ...cap, endSec: Number(e.target.value) };
                        setCaptions(copy);
                      }}
                      className="h-9 px-2 rounded bg-[#090B0F] border border-white/15 text-xs font-mono tabular-nums text-white"
                    />
                    <input
                      type="text"
                      value={cap.text}
                      onChange={(e) => {
                        const copy = [...captions];
                        copy[idx] = { ...cap, text: e.target.value };
                        setCaptions(copy);
                      }}
                      className="h-9 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setCaptions(captions.filter((c) => c.id !== cap.id))}
                      aria-label="Remover legenda"
                      className="h-9 w-8 flex items-center justify-center rounded text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Optional Narration (NARRADOR) */}
          <div className="border border-white/10 rounded-xl bg-[#111620] p-5 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2.5 text-sm font-medium text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={narrationEnabled}
                  onChange={(e) => setNarrationEnabled(e.target.checked)}
                  className="w-4 h-4 accent-cyan-500"
                />
                <span>Ativar narração por voz de IA em PT-BR (Agente Narrador · padrão anti-copyright)</span>
              </label>

              <select
                value={narrationVoice}
                onChange={(e) => setNarrationVoice(e.target.value)}
                disabled={!narrationEnabled}
                className="h-8 px-2.5 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white disabled:opacity-40"
              >
                <option value="Kore">Voz Kore</option>
                <option value="Puck">Voz Puck</option>
                <option value="Charon">Voz Charon</option>
                <option value="Fenrir">Voz Fenrir</option>
                <option value="Zephyr">Voz Zephyr</option>
              </select>
            </div>

            {narrationEnabled && (
              <textarea
                rows={2}
                value={narrationText}
                onChange={(e) => setNarrationText(e.target.value)}
                placeholder="Texto da narração em português que será mixado sobre o áudio original..."
                className="w-full p-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
              />
            )}
          </div>

          <button
            type="button"
            disabled={busyState === 'render'}
            onClick={handleSaveAndRender}
            className="w-full h-11 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {busyState === 'render' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Film className="w-4 h-4" />
            )}
            <span>
              {busyState === 'render'
                ? 'Renderizando MP4 9:16 com FFmpeg e auditando...'
                : 'Renderizar MP4 9:16 real (FFmpeg)'}
            </span>
          </button>
        </div>

        {/* Right: 9:16 Output Preview, Anti-Duplication & Human Approval */}
        <div className="lg:col-span-5 border border-white/10 rounded-xl bg-[#111620] p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Resultado Vertical 9:16</h3>
            <span
              className={`text-xs font-mono ${
                activeCut.status === 'approved'
                  ? 'text-emerald-400'
                  : activeCut.status === 'rejected'
                    ? 'text-rose-400'
                    : 'text-amber-400'
              }`}
            >
              {cutStatusLabel(activeCut.status)}
            </span>
          </div>

          <div className="mx-auto w-full max-w-[270px] aspect-[9/16] rounded-xl overflow-hidden border border-white/15 bg-black flex items-center justify-center">
            {activeCut.outputUrl ? (
              <video
                key={`${activeCut.id}-${activeCut.renderedAt}`}
                src={`${activeCut.outputUrl}?t=${encodeURIComponent(activeCut.renderedAt ?? '')}`}
                controls
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="p-6 text-center space-y-2">
                <Film className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-xs text-slate-400">
                  Clique em “Renderizar MP4 9:16 real” para gerar o arquivo com FFmpeg.
                </p>
              </div>
            )}
          </div>

          {activeCut.outputUrl && (
            <div className="text-xs font-mono text-slate-400 tabular-nums flex justify-between border-t border-white/[0.06] pt-3">
              <span>
                {activeCut.width}x{activeCut.height} · {formatTimecode(activeCut.durationSec)}
              </span>
              <span>{formatBytes(activeCut.outputSizeBytes)}</span>
            </div>
          )}

          {/* Anti-Duplication Report */}
          {activeCut.deduplicationReport && (
            <div
              className={`p-3.5 rounded-lg border space-y-2 text-xs ${
                activeCut.deduplicationReport.passed
                  ? 'border-emerald-500/30 bg-emerald-950/15'
                  : 'border-rose-500/30 bg-rose-950/25'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {activeCut.deduplicationReport.passed ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-300">Auditoria Anti-Duplicação: Aprovada</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    <span className="text-rose-300">Auditoria Anti-Duplicação: Bloqueado</span>
                  </>
                )}
              </div>
              <p className="text-slate-300 leading-relaxed">
                {activeCut.deduplicationReport.reason}
              </p>
              <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px] tabular-nums text-slate-400">
                <span>
                  Tempo: {(activeCut.deduplicationReport.maxTimestampOverlapRatio * 100).toFixed(0)}%
                </span>
                <span>
                  Texto: {(activeCut.deduplicationReport.maxTranscriptSimilarity * 100).toFixed(0)}%
                </span>
                <span>
                  Cena: {(activeCut.deduplicationReport.maxSceneSimilarity * 100).toFixed(0)}%
                </span>
              </div>
            </div>
          )}

          {/* Monetization & Acceptable-Use Compliance Report */}
          {activeCut.monetizationReport && (
            <div
              className={`p-3.5 rounded-lg border space-y-2 text-xs ${
                activeCut.monetizationReport.eligible
                  ? 'border-emerald-500/30 bg-emerald-950/15'
                  : activeCut.monetizationReport.status === 'review_required'
                    ? 'border-amber-500/30 bg-amber-950/20'
                    : 'border-rose-500/30 bg-rose-950/25'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {activeCut.monetizationReport.eligible ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-300">
                      Monetização e Uso Aceitável: Elegível
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4 text-amber-400" />
                    <span className="text-amber-300">
                      Monetização:{' '}
                      {activeCut.monetizationReport.status === 'blocked'
                        ? 'Bloqueado'
                        : 'Ajuste necessário'}
                    </span>
                  </>
                )}
              </div>
              <p className="text-slate-300 leading-relaxed">
                {activeCut.monetizationReport.reason}
              </p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[11px] font-mono text-slate-400">
                <span>
                  Direitos: {activeCut.monetizationReport.checks.rightsVerified ? 'OK' : 'Pendente'}
                </span>
                <span>
                  Licença comercial:{' '}
                  {activeCut.monetizationReport.checks.commercialLicense ? 'OK' : 'Restrita'}
                </span>
                <span>
                  Transformativo:{' '}
                  {activeCut.monetizationReport.checks.transformativeAdded ? 'OK' : 'Insuficiente'}
                </span>
                <span>
                  Uso aceitável (comentário):{' '}
                  {activeCut.monetizationReport.checks.fairUseCommentaryEligible !== false
                    ? 'OK'
                    : 'Pendente'}
                </span>
                <span>
                  Sem republicação integral:{' '}
                  {activeCut.monetizationReport.checks.noIntegralReuploadPassed !== false
                    ? 'OK'
                    : 'Bloqueado'}
                </span>
                <span>
                  Brand safety:{' '}
                  {activeCut.monetizationReport.checks.brandSafe &&
                  activeCut.monetizationReport.checks.noRestrictedMusic
                    ? 'OK'
                    : 'Retido'}
                </span>
              </div>
            </div>
          )}

          {/* Human Approval & Export */}
          <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!activeCut.outputUrl || busyState !== null}
                onClick={() => handleHumanDecision('approved')}
                className="h-10 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Aprovar corte</span>
              </button>

              <button
                type="button"
                disabled={busyState !== null}
                onClick={() => handleHumanDecision('rejected')}
                className="h-10 rounded-lg border border-rose-500/35 text-rose-300 font-medium text-xs hover:bg-rose-500/15 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>Rejeitar</span>
              </button>
            </div>

            {activeCut.outputUrl && (
              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={`${activeCut.outputUrl}?download=1`}
                  className="h-9 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 inline-flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar MP4</span>
                </a>
                {activeCut.srtUrl && (
                  <a
                    href={`${activeCut.srtUrl}?download=1`}
                    className="h-9 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 inline-flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar SRT</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ENTREGADOR — Entrega dos 3 Shorts 9:16 */}
      {db.cuts.length > 0 && (
        <div className="border border-white/10 rounded-xl bg-[#111620] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">
                ENTREGADOR — Prévia e Download dos Cortes 9:16 ({db.cuts.length})
              </h3>
              <p className="text-xs text-slate-400">
                Visualize os Shorts gerados lado a lado, acompanhe o estado e baixe cada MP4
                1080x1920 individualmente.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {db.cuts.slice(0, 6).map((cut) => {
              const isSelected = cut.id === activeCut.id;
              return (
                <div
                  key={cut.id}
                  className={`rounded-xl border p-3.5 space-y-3 flex flex-col ${
                    isSelected
                      ? 'border-cyan-500/45 bg-[#151D2B]'
                      : 'border-white/10 bg-[#0B0F17]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-white line-clamp-2">{cut.title}</p>
                    <span
                      className={`text-[11px] font-mono shrink-0 ${
                        cut.status === 'approved'
                          ? 'text-emerald-400'
                          : cut.status === 'rejected'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {cutStatusLabel(cut.status)}
                    </span>
                  </div>

                  <div className="mx-auto w-full max-w-[200px] aspect-[9/16] rounded-lg overflow-hidden border border-white/10 bg-black flex items-center justify-center">
                    {cut.outputUrl ? (
                      <video
                        key={`grid-${cut.id}-${cut.renderedAt}`}
                        src={`${cut.outputUrl}?t=${encodeURIComponent(cut.renderedAt ?? '')}`}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <p className="text-[11px] text-slate-500 px-3 text-center">
                        Aguardando renderização FFmpeg
                      </p>
                    )}
                  </div>

                  <div className="text-[11px] font-mono text-slate-400 tabular-nums flex justify-between border-t border-white/[0.06] pt-2">
                    <span>
                      {cut.width}x{cut.height} · {formatTimecode(cut.durationSec)}
                    </span>
                    <span>{formatBytes(cut.outputSizeBytes)}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectCut(cut.id)}
                      className="h-9 rounded-lg border border-white/15 bg-white/5 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                    >
                      {isSelected ? 'Editando' : 'Editar corte'}
                    </button>

                    {cut.outputUrl ? (
                      <a
                        href={`${cut.outputUrl}?download=1`}
                        className="h-9 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 inline-flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Baixar MP4</span>
                      </a>
                    ) : (
                      <span className="h-9 rounded-lg border border-white/10 text-[11px] text-slate-500 inline-flex items-center justify-center">
                        Sem MP4
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
