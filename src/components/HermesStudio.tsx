import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  ExternalLink,
  Film,
  ImagePlus,
  Loader2,
  Mic,
  Radar,
  Scissors,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { clearHermesHistory, sendHermesChat, transcribeVoiceAudio } from '../api';
import type {
  CutRecord,
  DashboardView,
  FactoryDatabaseState,
  HermesMessage,
  HermesSuggestedAction,
} from '../types';
import { cutStatusLabel, formatBytes, formatDateTime, formatTimecode } from '../utils/format';

interface HermesStudioProps {
  db: FactoryDatabaseState;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onExecuteAction: (action: HermesSuggestedAction) => void;
  onNavigate: (view: DashboardView) => void;
  onOpenCutInEditor?: (cutId: string) => void;
}

const QUICK_SUGGESTIONS = [
  {
    id: 'qs-0',
    label: 'Executar fluxo completo (Procurar → Entregar)',
    prompt: 'Execute o fluxo completo PROCURAR, ANALISAR, CORTAR e ENTREGAR com os agentes.',
  },
  {
    id: 'qs-radar',
    label: 'Buscar GTA 6 no YouTube (Radar)',
    prompt: 'Pesquise lives e gameplays de GTA 6 no YouTube usando o agente Radar.',
  },
  {
    id: 'qs-1',
    label: 'Analisar último vídeo enviado',
    prompt: 'Analise o estado do último vídeo enviado e diga quais cortes devemos priorizar.',
  },
  {
    id: 'qs-2',
    label: 'Sugerir ganchos virais para GTA 6',
    prompt: 'Quais ganchos de abertura em PT-BR funcionam melhor para cortes verticais 9:16 de gameplay?',
  },
  {
    id: 'qs-3',
    label: 'Auditar duplicações no histórico',
    prompt: 'Verifique se há risco de duplicação ou sobreposição entre os cortes produzidos até agora.',
  },
  {
    id: 'qs-4',
    label: 'Propor melhoria nos agentes',
    prompt: 'Avalie o desempenho da equipe de agentes e sugira qual agente deve receber uma melhoria isolada.',
  },
];

export function HermesStudio({
  db,
  onDatabaseUpdate,
  onExecuteAction,
  onNavigate,
  onOpenCutInEditor,
}: HermesStudioProps) {
  const [inputText, setInputText] = useState('');
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCutsGalleryModal, setShowCutsGalleryModal] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [db.hermesMessages, isSending]);

  function speakText(msgId: string, text: string) {
    if (!('speechSynthesis' in window)) {
      setErrorMsg('Síntese de voz não suportada neste navegador.');
      return;
    }
    window.speechSynthesis.cancel();
    if (speakingMsgId === msgId) {
      setSpeakingMsgId(null);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 1.0;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  }

  function handleImageSelect(file: File | null) {
    if (!file) return;
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setSelectedImage(file);
    setImagePreviewUrl(URL.createObjectURL(file));
    setErrorMsg(null);
  }

  function clearSelectedImage() {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setSelectedImage(null);
    setImagePreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function toggleMicrophone() {
    setErrorMsg(null);
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Microfone não suportado neste navegador.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const audioBlob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (audioBlob.size < 200) return;

        setIsTranscribingMic(true);
        try {
          const { transcript } = await transcribeVoiceAudio(audioBlob);
          if (transcript) {
            setInputText((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Erro ao transcrever áudio do microfone.');
        } finally {
          setIsTranscribingMic(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSeconds(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg('Permissão de microfone negada ou dispositivo indisponível.');
    }
  }

  async function submitPrompt(overrideText?: string) {
    const textToSend = (overrideText ?? inputText).trim();
    if (!textToSend && !selectedImage) return;

    setIsSending(true);
    setErrorMsg(null);
    try {
      const result = await sendHermesChat({
        text: textToSend,
        image: selectedImage,
      });
      onDatabaseUpdate(result.db);
      if (!overrideText) setInputText('');
      clearSelectedImage();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao enviar mensagem para Hermes.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleClear() {
    try {
      const res = await clearHermesHistory();
      onDatabaseUpdate(res.db);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao limpar histórico.');
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[580px] border border-white/10 rounded-xl bg-[#111620] overflow-hidden">
      {/* Studio Header */}
      <div className="px-5 py-4 border-b border-white/10 bg-[#0E131B] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg border border-white/15 overflow-hidden shrink-0 bg-[#090B0F]">
            <img
              src="/src/assets/images/hermes_studio_emblem_1795747133596.jpg"
              alt="Emblema do Estúdio Hermes"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">
              Estúdio Criativo Hermes
            </h2>
            <p className="text-xs text-slate-400 truncate">
              Diretor de Produção · Resposta em voz, chat multimodal e galeria de cortes
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCutsGalleryModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-950/30 text-xs text-cyan-200 hover:bg-cyan-950/50 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Galeria de Cortes ({db.cuts.length})</span>
          </button>

          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Nova sessão</span>
          </button>
        </div>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {db.hermesMessages.length === 0 && (
          <div className="rounded-xl border border-cyan-500/35 bg-[#161C28]/90 p-5 space-y-3 text-slate-200 max-w-2xl mx-auto shadow-lg">
            <div className="flex items-center gap-2 text-cyan-400 font-semibold text-sm">
              <Sparkles className="w-4 h-4" />
              <span>Olá! Sou o Hermes, Diretor de Produção do Estúdio GTA 6 Dark</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Estou aqui para tirar dúvidas, coordenar a equipe de 14 agentes autônomos, gerenciar a varredura do Radar e supervisionar a criação dos seus Shorts verticais 9:16 (até 60s) com legendas sincronizadas PT-BR. Como posso ajudar na sua produção hoje?
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {QUICK_SUGGESTIONS.slice(0, 4).map((qs) => (
                <button
                  key={qs.id}
                  type="button"
                  onClick={() => submitPrompt(qs.prompt)}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                >
                  {qs.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {db.hermesMessages.map((msg: HermesMessage) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-3xl w-full sm:w-auto rounded-xl border p-4 space-y-3 ${
                msg.role === 'user'
                  ? 'bg-cyan-950/35 border-cyan-500/30 text-slate-100'
                  : 'bg-[#161C28] border-white/10 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-6 text-[11px] font-mono text-slate-400">
                <div className="flex items-center gap-2">
                  <span className={msg.role === 'hermes' ? 'text-cyan-400 font-medium' : ''}>
                    {msg.role === 'hermes' ? 'HERMES · Diretor de Produção' : 'Operador'}
                  </span>
                  {msg.role === 'hermes' && (
                    <button
                      type="button"
                      onClick={() => speakText(msg.id, msg.text)}
                      title={speakingMsgId === msg.id ? 'Parar voz' : 'Ouvir resposta em voz'}
                      className={`p-1 rounded border transition-colors cursor-pointer ${
                        speakingMsgId === msg.id
                          ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <span className="tabular-nums">
                  {msg.inputModality} · {formatDateTime(msg.timestamp)}
                </span>
              </div>

              {msg.imageUrl && (
                <div className="rounded-lg overflow-hidden border border-white/10 max-w-sm bg-[#090B0F]">
                  <img
                    src={msg.imageUrl}
                    alt="Frame ou referência visual enviada"
                    className="w-full max-h-64 object-contain"
                  />
                </div>
              )}

              <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>

              {msg.visualAnalysis && (
                <div className="rounded-lg border border-cyan-500/25 bg-[#0D131D] p-3.5 space-y-1.5">
                  <p className="text-xs font-medium text-cyan-400">
                    Análise Visual Avançada
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {msg.visualAnalysis}
                  </p>
                </div>
              )}

              {msg.pipelineStages && msg.pipelineStages.length > 0 && (
                <div className="rounded-lg border border-white/10 bg-[#0D131D] p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-cyan-400 font-mono">
                    FLUXO HERMES · PROCURAR → ANALISAR → CORTAR → ENTREGAR
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {msg.pipelineStages.map((st) => {
                      const tone =
                        st.status === 'completed'
                          ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-300'
                          : st.status === 'blocked'
                            ? 'border-amber-500/35 bg-amber-950/20 text-amber-300'
                            : st.status === 'error'
                              ? 'border-rose-500/35 bg-rose-950/25 text-rose-300'
                              : 'border-cyan-500/30 bg-cyan-950/20 text-cyan-300';
                      return (
                        <div key={st.stage} className={`rounded-lg border p-2.5 space-y-1 ${tone}`}>
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                            <span className="font-semibold">{st.stage}</span>
                            <span className="opacity-85">{st.agent}</span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">{st.message}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {msg.radarResults && msg.radarResults.length > 0 && (
                <div className="rounded-lg border border-white/10 bg-[#0D131D] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-400">
                      <Radar className="w-3.5 h-3.5" />
                      <span>RADAR · Resultados YouTube ({msg.radarResults.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('upload')}
                      className="text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      Enviar vídeo autorizado
                    </button>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {msg.radarResults.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-white/10 bg-[#121824] p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 min-w-0">
                            {item.isLive && (
                              <span className="px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-950/40 text-[10px] font-mono font-semibold text-rose-300 shrink-0">
                                AO VIVO
                              </span>
                            )}
                            <p className="text-xs font-medium text-white truncate">{item.title}</p>
                          </div>
                          <p className="text-[11px] text-slate-400 font-mono truncate">
                            {item.channelTitle} · {item.durationText} · {formatDateTime(item.publishedAt)}
                          </p>
                          <p className="text-[11px] text-amber-300/90">{item.accessNotice}</p>
                        </div>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-white/15 bg-white/5 text-[11px] text-slate-200 hover:bg-white/10 shrink-0 self-start sm:self-center"
                        >
                          <span>Abrir link</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {msg.deliveredCutIds && msg.deliveredCutIds.length > 0 && (() => {
                const deliveredCuts = msg.deliveredCutIds
                  .map((id) => db.cuts.find((c) => c.id === id))
                  .filter((c): c is CutRecord => Boolean(c));
                if (deliveredCuts.length === 0) return null;
                return (
                  <div className="rounded-lg border border-emerald-500/25 bg-[#0D131D] p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                        <Film className="w-3.5 h-3.5" />
                        <span>ENTREGADOR · {deliveredCuts.length} Shorts 9:16 Prontos</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate('editor')}
                        className="text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                      >
                        Abrir todos no Editor
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {deliveredCuts.map((cut) => (
                        <div
                          key={cut.id}
                          className="rounded-lg border border-white/10 bg-[#121824] p-2.5 space-y-2 flex flex-col"
                        >
                          <div className="w-full max-w-[180px] mx-auto aspect-[9/16] rounded bg-black border border-white/10 overflow-hidden flex items-center justify-center">
                            {cut.outputUrl ? (
                              <video
                                key={`${cut.id}-${cut.renderedAt}`}
                                src={`${cut.outputUrl}?t=${encodeURIComponent(cut.renderedAt ?? '')}`}
                                controls
                                playsInline
                                preload="metadata"
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <span className="text-[11px] text-slate-500 px-2 text-center">
                                {cutStatusLabel(cut.status)}
                              </span>
                            )}
                          </div>
                          <div className="space-y-0.5 flex-1">
                            <p className="text-xs font-medium text-white line-clamp-2">
                              {cut.title}
                            </p>
                            <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                              {cut.width}x{cut.height} · {formatTimecode(cut.durationSec)} ·{' '}
                              {formatBytes(cut.outputSizeBytes)}
                            </p>
                            <p className="text-[11px] font-mono text-emerald-400">
                              Status: {cutStatusLabel(cut.status)}
                            </p>
                          </div>
                          <div className="flex flex-col gap-1.5 pt-1">
                            {cut.outputUrl && (
                              <a
                                href={`${cut.outputUrl}?download=1`}
                                className="h-8 px-2.5 rounded bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 inline-flex items-center justify-center gap-1.5"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Baixar MP4</span>
                              </a>
                            )}
                            {onOpenCutInEditor && (
                              <button
                                type="button"
                                onClick={() => onOpenCutInEditor(cut.id)}
                                className="h-7 px-2 rounded border border-white/15 text-[11px] text-slate-300 hover:bg-white/10 cursor-pointer"
                              >
                                Abrir no editor
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {msg.suggestedActions && msg.suggestedActions.length > 0 && (
                <div className="pt-1 flex flex-wrap gap-2">
                  {msg.suggestedActions.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => {
                        if (act.actionType === 'send_prompt' && act.prompt) {
                          submitPrompt(act.prompt);
                        } else {
                          onExecuteAction(act);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/15 text-xs font-medium text-cyan-300 hover:bg-cyan-500/15 hover:border-cyan-400/40 transition-colors cursor-pointer"
                    >
                      <span>{act.label}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-cyan-400 font-mono">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Hermes processando entrada multimodal...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Multimodal Studio Composer */}
      <div className="p-4 border-t border-white/10 bg-[#0E131B] space-y-3">
        {errorMsg && (
          <div className="px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300 flex items-center justify-between">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-200 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {imagePreviewUrl && (
          <div className="flex items-center gap-3 p-2.5 rounded-lg border border-white/10 bg-[#161C28]">
            <img
              src={imagePreviewUrl}
              alt="Pré-visualização da imagem"
              className="w-14 h-14 rounded object-cover border border-white/10"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-white truncate">{selectedImage?.name}</p>
              <p className="text-[11px] text-slate-400">
                Pronta para análise visual avançada via Gemini
              </p>
            </div>
            <button
              type="button"
              onClick={clearSelectedImage}
              aria-label="Remover imagem"
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitPrompt();
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleImageSelect(e.target.files?.[0] ?? null)}
          />

          <div className="flex items-center gap-2">
            {/* Active Microphone Button */}
            <button
              type="button"
              onClick={toggleMicrophone}
              disabled={isTranscribingMic || isSending}
              title={isRecording ? 'Parar gravação' : 'Falar pelo microfone'}
              className={`h-11 px-3.5 rounded-lg border inline-flex items-center gap-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isRecording
                  ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                  : 'bg-[#161C28] border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              {isTranscribingMic ? (
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              ) : isRecording ? (
                <Square className="w-4 h-4 fill-current" />
              ) : (
                <Mic className="w-4 h-4 text-cyan-400" />
              )}
              <span>
                {isTranscribingMic
                  ? 'Transcrevendo...'
                  : isRecording
                    ? `Gravando ${recordingSeconds}s`
                    : 'Microfone'}
              </span>
            </button>

            {/* Active Image Upload Button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isSending}
              title="Enviar imagem ou frame para análise visual"
              className="h-11 px-3.5 rounded-lg border border-white/15 bg-[#161C28] text-slate-200 hover:bg-white/10 inline-flex items-center gap-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImagePlus className="w-4 h-4 text-cyan-400" />
              <span>Imagem</span>
            </button>
          </div>

          <div className="flex-1 flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Comande Hermes por texto, voz ou anexe um frame do gameplay..."
              className="w-full h-11 px-4 rounded-lg bg-[#161C28] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={isSending || (!inputText.trim() && !selectedImage)}
              className="h-11 px-4 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Enviar</span>
            </button>
          </div>
        </form>

        {/* Quick Suggestions Directly Below Text Input */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
            Sugestões rápidas:
          </span>
          {QUICK_SUGGESTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={isSending}
              onClick={() => submitPrompt(item.prompt)}
              className="px-2.5 py-1 rounded-md border border-white/10 bg-white/[0.03] text-xs text-slate-300 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Cuts Gallery Quick Modal */}
      {showCutsGalleryModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111620] border border-white/15 rounded-xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-white/10 bg-[#0E131B] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">Galeria Rápida de Cortes Produzidos</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCutsGalleryModal(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {db.cuts.length === 0 ? (
                <div className="text-center py-12 space-y-2">
                  <Film className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-sm text-slate-400">Nenhum corte gerado ainda.</p>
                  <p className="text-xs text-slate-500">
                    Use o fluxo do Hermes ou envie um vídeo para produzir Shorts 9:16.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {db.cuts.map((cut) => (
                    <div
                      key={cut.id}
                      className="rounded-lg border border-white/10 bg-[#161C28] p-3 space-y-3 flex flex-col"
                    >
                      <div className="w-full max-w-[180px] mx-auto aspect-[9/16] rounded bg-black border border-white/10 overflow-hidden flex items-center justify-center">
                        {cut.outputUrl ? (
                          <video
                            src={`${cut.outputUrl}?t=${encodeURIComponent(cut.renderedAt ?? '')}`}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-500 px-2 text-center">
                            {cutStatusLabel(cut.status)}
                          </span>
                        )}
                      </div>
                      <div className="space-y-1 flex-1">
                        <p className="text-xs font-medium text-white line-clamp-2">{cut.title}</p>
                        <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {cut.width}x{cut.height} · {formatTimecode(cut.durationSec)}
                        </p>
                        <p className="text-[11px] font-mono text-emerald-400">
                          {cutStatusLabel(cut.status)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {cut.outputUrl && (
                          <a
                            href={`${cut.outputUrl}?download=1`}
                            className="flex-1 h-8 rounded bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 inline-flex items-center justify-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Baixar</span>
                          </a>
                        )}
                        {onOpenCutInEditor && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowCutsGalleryModal(false);
                              onOpenCutInEditor(cut.id);
                            }}
                            className="h-8 px-3 rounded border border-white/15 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                          >
                            Editor
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
