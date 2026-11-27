import { useRef, useState } from 'react';
import {
  ArrowRight,
  ImagePlus,
  Loader2,
  Mic,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { clearHermesHistory, sendHermesChat, transcribeVoiceAudio } from '../api';
import type {
  DashboardView,
  FactoryDatabaseState,
  HermesMessage,
  HermesSuggestedAction,
} from '../types';
import { formatDateTime } from '../utils/format';

interface HermesStudioProps {
  db: FactoryDatabaseState;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onExecuteAction: (action: HermesSuggestedAction) => void;
  onNavigate: (view: DashboardView) => void;
}

const QUICK_SUGGESTIONS = [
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
}: HermesStudioProps) {
  const [inputText, setInputText] = useState('');
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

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
              Entrada por texto, microfone e análise visual avançada de frames
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Nova sessão</span>
        </button>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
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
                <span className={msg.role === 'hermes' ? 'text-cyan-400 font-medium' : ''}>
                  {msg.role === 'hermes' ? 'HERMES · Diretor de Produção' : 'Operador'}
                </span>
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
    </div>
  );
}
