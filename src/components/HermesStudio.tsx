import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Film,
  ImagePlus,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
  Radar,
  Radio,
  Scissors,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { clearHermesHistory, sendHermesChat, updateSettings } from '../api';
import type {
  CutRecord,
  DashboardView,
  FactoryDatabaseState,
  HermesMessage,
  HermesSuggestedAction,
} from '../types';
import { cutStatusLabel, formatBytes, formatDateTime, formatTimecode } from '../utils/format';
import { normalizeAndDedupeSuggestedActions } from '../utils/hermesActions';

interface HermesStudioProps {
  db: FactoryDatabaseState;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
  onExecuteAction: (action: HermesSuggestedAction) => void;
  onNavigate: (view: DashboardView) => void;
  onOpenCutInEditor?: (cutId: string) => void;
}

interface QuickSuggestionItem {
  id: string;
  label: string;
  prompt: string;
  category: 'fluxo' | 'radar' | 'criativo' | 'auditoria';
}

function selectSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const preferred = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return preferred.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'audio/webm';
}

function formatTimerMMSS(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

type LiveCallStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'interrupted';

function downsampleTo16kPcmBase64(float32: Float32Array, sourceRate: number): string {
  const targetRate = 16000;
  let int16: Int16Array;

  if (!sourceRate || Math.abs(sourceRate - targetRate) <= 1) {
    int16 = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const clamped = Math.max(-1, Math.min(1, float32[i]));
      int16[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    }
  } else {
    const ratio = sourceRate / targetRate;
    const targetLength = Math.max(1, Math.floor(float32.length / ratio));
    int16 = new Int16Array(targetLength);
    for (let i = 0; i < targetLength; i++) {
      const pos = i * ratio;
      const idx0 = Math.floor(pos);
      const idx1 = Math.min(float32.length - 1, idx0 + 1);
      const frac = pos - idx0;
      const sample = float32[idx0] * (1 - frac) + float32[idx1] * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      int16[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    }
  }

  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function decode24kPcmBase64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

async function fileToCompressedJpegBase64(file: File): Promise<{ data: string; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Falha ao preparar imagem para a sessão ao vivo.');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  const base64 = dataUrl.split(',')[1] || '';
  return { data: base64, mimeType: 'image/jpeg' };
}

interface VoiceNotePlayerProps {
  src: string;
  label: string;
  accent?: 'emerald' | 'cyan';
  autoPlay?: boolean;
}

function VoiceNotePlayer({ src, label, accent = 'cyan', autoPlay = false }: VoiceNotePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.25 | 1.5>(1);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !autoPlay) return;
    el.play().catch(() => {
      // Browser autoplay policy may block until gesture; user can tap play cleanly
    });
  }, [src, autoPlay]);

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }

  function cycleRate() {
    setPlaybackRate((prev) => (prev === 1 ? 1.25 : prev === 1.25 ? 1.5 : 1));
  }

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const barColor = accent === 'emerald' ? 'bg-emerald-400' : 'bg-cyan-400';
  const btnTone =
    accent === 'emerald'
      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
      : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400';

  return (
    <div className="rounded-lg border border-white/10 bg-[#0B1018] px-3 py-2.5 flex items-center gap-3">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer ${btnTone}`}
      >
        {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-slate-200 truncate">{label}</span>
          <span className="font-mono text-slate-400 tabular-nums shrink-0">
            {formatTimerMMSS(isPlaying || currentTime > 0 ? currentTime : duration)}
          </span>
        </div>
        <div
          className="h-1.5 w-full rounded bg-white/10 overflow-hidden cursor-pointer"
          onClick={(e) => {
            const el = audioRef.current;
            if (!el || !duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            el.currentTime = ratio * duration;
            setCurrentTime(el.currentTime);
          }}
        >
          <div className={`h-full transition-all ${barColor}`} style={{ width: `${progress}%` }} />
        </div>
      </div>

      <button
        type="button"
        onClick={cycleRate}
        title="Velocidade da fala"
        className="px-2 py-1 rounded border border-white/10 bg-white/5 text-[11px] font-mono text-slate-300 hover:bg-white/10 tabular-nums shrink-0 cursor-pointer"
      >
        {playbackRate}x
      </button>
    </div>
  );
}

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
  const [waveLevels, setWaveLevels] = useState<number[]>([22, 36, 48, 30, 56, 40, 28, 44, 34, 24]);
  const [showSuggestionsPanel, setShowSuggestionsPanel] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCutsGalleryModal, setShowCutsGalleryModal] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [togglingMemoryAuth, setTogglingMemoryAuth] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveCallStatus>('idle');
  const [liveMuted, setLiveMuted] = useState(false);
  const [liveUserTranscript, setLiveUserTranscript] = useState('');
  const [liveHermesTranscript, setLiveHermesTranscript] = useState('');
  const [liveMicLevel, setLiveMicLevel] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const waveAnimRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const cancelRecordingFlagRef = useRef(false);
  const pointerHoldStartRef = useRef<number>(0);
  const lastAutoPlayedIdRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Real-time Gemini Live Voice WebSocket & Web Audio refs
  const liveWsRef = useRef<WebSocket | null>(null);
  const liveInputCtxRef = useRef<AudioContext | null>(null);
  const liveOutputCtxRef = useRef<AudioContext | null>(null);
  const liveProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const liveSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const liveSilentGainRef = useRef<GainNode | null>(null);
  const liveMicStreamRef = useRef<MediaStream | null>(null);
  const nextPlaybackTimeRef = useRef<number>(0);
  const activeLiveSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const liveMutedRef = useRef(false);
  const liveStatusRef = useRef<LiveCallStatus>('idle');
  const liveInterruptTimerRef = useRef<number | null>(null);
  const onDbUpdateRef = useRef(onDatabaseUpdate);
  onDbUpdateRef.current = onDatabaseUpdate;

  const dynamicSuggestions = useMemo<QuickSuggestionItem[]>(() => {
    const list: QuickSuggestionItem[] = [];
    if (selectedImage) {
      list.push(
        {
          id: 'ctx-img-1',
          label: 'Analisar enquadramento 9:16 e tensão',
          prompt:
            'Analise esta imagem em detalhes: avalie composição vertical 9:16, nível de tensão visual, risco de webcam/copyright e sugira o melhor corte.',
          category: 'criativo',
        },
        {
          id: 'ctx-img-2',
          label: 'Criar 3 ganchos + roteiro Phonk',
          prompt:
            'Com base nesta cena, crie 3 ganchos de abertura em PT-BR e um roteiro de 20s com narração de IA e trilha Phonk.',
          category: 'criativo',
        }
      );
    }

    if (db.videos.length > 0) {
      list.push({
        id: 'ctx-vid-1',
        label: 'Analisar último vídeo enviado',
        prompt: `Analise o vídeo "${db.videos[0].originalName}" e identifique os melhores trechos de alta tensão para Shorts.`,
        category: 'fluxo',
      });
    }

    list.push(
      {
        id: 'qs-today',
        label: 'Resumo de hoje (data, eventos e destaques)',
        prompt:
          'Que dia e hora são agora, quais eventos aconteceram hoje no estúdio e o que tem de bom hoje para produzir?',
        category: 'fluxo',
      },
      {
        id: 'qs-refine',
        label: 'Refinar agente de IA no sandbox',
        prompt:
          'Execute o refinamento de agente de IA no RADAR ou SELETOR em sandbox para aumentar a precisão dos cortes e me mostre o parecer.',
        category: 'auditoria',
      },
      {
        id: 'qs-flow',
        label: 'Executar fluxo completo (Procurar → Entregar)',
        prompt: 'Execute o fluxo completo PROCURAR, ANALISAR, CORTAR e ENTREGAR com os agentes.',
        category: 'fluxo',
      },
      {
        id: 'qs-radar-5',
        label: 'Radar: GTA 6, Wolverine, DS2 & Street Fighter',
        prompt:
          "Pesquise tendências e transmissões no Radar focando apenas em GTA 6, Marvel's Wolverine, Death Stranding 2, Phantom Blade Zero e Street Fighter live-action.",
        category: 'radar',
      },
      {
        id: 'qs-script',
        label: 'Roteiro Dark 60s (Voz IA + Phonk)',
        prompt:
          'Crie um roteiro completo de Short Dark 9:16 (45-60s) para GTA 6 com gancho de 3s, zoom de tensão, narração de IA e ritmo Phonk dentro das normas de fair use.',
        category: 'criativo',
      },
      {
        id: 'qs-audit',
        label: 'Auditar fair use e duplicações',
        prompt:
          'Verifique conformidade de fair use (sem republicação integral) e risco de sobreposição entre os cortes produzidos no histórico.',
        category: 'auditoria',
      }
    );

    if (db.cuts.length > 0) {
      list.push({
        id: 'ctx-cuts-1',
        label: `Revisar ${db.cuts.length} cortes prontos`,
        prompt: 'Avalie os últimos cortes produzidos e sugira melhorias nos títulos, legendas e ganchos para retenção máxima.',
        category: 'auditoria',
      });
    }

    return list.slice(0, 6);
  }, [db.videos, db.cuts.length, selectedImage]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [db.hermesMessages, isSending]);

  // Auto-play newly arrived Hermes voice response (when browser TTS fallback is needed)
  useEffect(() => {
    const lastMsg = db.hermesMessages[db.hermesMessages.length - 1];
    if (!lastMsg || lastMsg.role !== 'hermes') return;
    if (lastAutoPlayedIdRef.current === lastMsg.id) return;
    lastAutoPlayedIdRef.current = lastMsg.id;

    if (lastMsg.responseModality === 'voice' && !lastMsg.responseAudioUrl && lastMsg.responseVoiceFallback) {
      speakText(lastMsg.id, lastMsg.text);
    }
  }, [db.hermesMessages]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (waveAnimRef.current) window.cancelAnimationFrame(waveAnimRef.current);
      if (liveInterruptTimerRef.current) window.clearTimeout(liveInterruptTimerRef.current);
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      stopLiveVoiceSession();
    };
  }, []);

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
    const cleanSpeech = text
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/[*#_`]/g, '')
      .replace(/https?:\/\/\S+/g, '');
    const utterance = new SpeechSynthesisUtterance(cleanSpeech);
    utterance.lang = 'pt-BR';
    utterance.rate = 1.04;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  }

  function handleImageSelect(file: File | null) {
    if (!file) return;
    if (liveWsRef.current?.readyState === WebSocket.OPEN) {
      fileToCompressedJpegBase64(file)
        .then(({ data, mimeType }) => {
          if (liveWsRef.current?.readyState === WebSocket.OPEN && data) {
            liveWsRef.current.send(JSON.stringify({ type: 'image', data, mimeType }));
            setErrorMsg(null);
          }
        })
        .catch(() => {
          setErrorMsg('Não foi possível enviar a imagem para a conversa ao vivo.');
        });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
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

  function cleanupAudioMonitor() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (waveAnimRef.current) {
      window.cancelAnimationFrame(waveAnimRef.current);
      waveAnimRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }

  async function startWhatsAppVoiceRecording() {
    if (isRecording || isSending) return;
    setErrorMsg(null);
    cancelRecordingFlagRef.current = false;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Microfone não suportado neste navegador.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType = selectSupportedAudioMime();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      audioChunksRef.current = [];

      // Real-time audio waveform visualizer
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 32;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const tickWave = () => {
          analyser.getByteFrequencyData(dataArray);
          const bars: number[] = [];
          for (let i = 0; i < 12; i++) {
            const val = dataArray[i % dataArray.length] ?? 0;
            bars.push(Math.max(16, Math.min(100, Math.round((val / 255) * 100))));
          }
          setWaveLevels(bars);
          waveAnimRef.current = window.requestAnimationFrame(tickWave);
        };
        waveAnimRef.current = window.requestAnimationFrame(tickWave);
      } catch {
        // Fallback smoothly if Web Audio analyser isn't permitted
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        cleanupAudioMonitor();
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;

        if (cancelRecordingFlagRef.current) {
          audioChunksRef.current = [];
          return;
        }

        const recordedType = recorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: recordedType });
        audioChunksRef.current = [];

        if (audioBlob.size < 250) {
          setErrorMsg('Áudio muito curto. Segure ou grave por pelo menos 1 segundo.');
          return;
        }

        await submitVoiceBlob(audioBlob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(150);
      setRecordingSeconds(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg('Permissão de microfone negada ou dispositivo indisponível.');
    }
  }

  function stopAndSendVoiceRecording() {
    if (!isRecording) return;
    cancelRecordingFlagRef.current = false;
    setIsRecording(false);
    mediaRecorderRef.current?.stop();
  }

  function cancelVoiceRecording() {
    if (!isRecording) return;
    cancelRecordingFlagRef.current = true;
    setIsRecording(false);
    mediaRecorderRef.current?.stop();
  }

  async function submitVoiceBlob(audioBlob: Blob) {
    setIsSending(true);
    setErrorMsg(null);
    try {
      const result = await sendHermesChat({
        text: inputText.trim(),
        image: selectedImage,
        audio: audioBlob,
      });
      onDatabaseUpdate(result.db);
      setInputText('');
      clearSelectedImage();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao enviar áudio para Athena.');
    } finally {
      setIsSending(false);
    }
  }

  function updateLiveStatus(next: LiveCallStatus) {
    liveStatusRef.current = next;
    setLiveStatus(next);
  }

  function flushLiveAudioPlayback() {
    for (const source of activeLiveSourcesRef.current) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped source
      }
    }
    activeLiveSourcesRef.current.clear();
    const outCtx = liveOutputCtxRef.current;
    if (outCtx) {
      nextPlaybackTimeRef.current = outCtx.currentTime;
    } else {
      nextPlaybackTimeRef.current = 0;
    }
  }

  function enqueue24kPcmPlayback(base64Audio: string) {
    const outCtx = liveOutputCtxRef.current;
    if (!outCtx) return;
    if (outCtx.state === 'suspended') {
      outCtx.resume().catch(() => {});
    }

    const samples = decode24kPcmBase64ToFloat32(base64Audio);
    if (samples.length === 0) return;

    const audioBuffer = outCtx.createBuffer(1, samples.length, 24000);
    audioBuffer.getChannelData(0).set(samples);

    const source = outCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(outCtx.destination);

    const now = outCtx.currentTime;
    if (nextPlaybackTimeRef.current < now) {
      nextPlaybackTimeRef.current = now + 0.02;
    }
    const startAt = nextPlaybackTimeRef.current;
    nextPlaybackTimeRef.current = startAt + audioBuffer.duration;

    activeLiveSourcesRef.current.add(source);
    updateLiveStatus('speaking');

    source.onended = () => {
      activeLiveSourcesRef.current.delete(source);
      if (activeLiveSourcesRef.current.size === 0 && liveStatusRef.current === 'speaking') {
        updateLiveStatus('listening');
      }
    };

    source.start(startAt);
  }

  function stopLiveVoiceSession() {
    if (liveInterruptTimerRef.current) {
      window.clearTimeout(liveInterruptTimerRef.current);
      liveInterruptTimerRef.current = null;
    }
    flushLiveAudioPlayback();

    try {
      liveProcessorRef.current?.disconnect();
      if (liveProcessorRef.current) liveProcessorRef.current.onaudioprocess = null;
    } catch {
      // ignore
    }
    liveProcessorRef.current = null;

    try {
      liveSourceNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    liveSourceNodeRef.current = null;

    try {
      liveSilentGainRef.current?.disconnect();
    } catch {
      // ignore
    }
    liveSilentGainRef.current = null;

    liveMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    liveMicStreamRef.current = null;

    if (liveInputCtxRef.current) {
      liveInputCtxRef.current.close().catch(() => {});
      liveInputCtxRef.current = null;
    }
    if (liveOutputCtxRef.current) {
      liveOutputCtxRef.current.close().catch(() => {});
      liveOutputCtxRef.current = null;
    }

    const ws = liveWsRef.current;
    liveWsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Ended by user');
      }
    }

    liveMutedRef.current = false;
    setLiveMuted(false);
    setLiveMicLevel(0);
    setLiveUserTranscript('');
    setLiveHermesTranscript('');
    updateLiveStatus('idle');
  }

  function toggleLiveMute() {
    const next = !liveMutedRef.current;
    liveMutedRef.current = next;
    setLiveMuted(next);
    if (next) setLiveMicLevel(0);
  }

  async function startLiveVoiceSession() {
    if (liveStatusRef.current !== 'idle') {
      stopLiveVoiceSession();
      return;
    }

    setErrorMsg(null);
    if (isRecording) cancelVoiceRecording();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Microfone em tempo real não suportado neste navegador.');
      return;
    }

    updateLiveStatus('connecting');
    liveMutedRef.current = false;
    setLiveMuted(false);
    setLiveUserTranscript('');
    setLiveHermesTranscript('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      liveMicStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      const inputCtx = new AudioCtx({ sampleRate: 16000 });
      const outputCtx = new AudioCtx({ sampleRate: 24000 });
      await Promise.all([inputCtx.resume(), outputCtx.resume()]);
      liveInputCtxRef.current = inputCtx;
      liveOutputCtxRef.current = outputCtx;
      nextPlaybackTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/hermes/live`);
      liveWsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            data?: string;
            text?: string;
            fullText?: string;
            message?: string;
            db?: FactoryDatabaseState;
          };

          if (msg.type === 'ready') {
            updateLiveStatus('listening');
          } else if (msg.type === 'audio' && msg.data) {
            enqueue24kPcmPlayback(msg.data);
          } else if (msg.type === 'interrupted') {
            // Immediate barge-in flush: stop active audio playback right away so user takes the floor cleanly
            flushLiveAudioPlayback();
            updateLiveStatus('interrupted');
            setLiveHermesTranscript('');
            if (liveInterruptTimerRef.current) window.clearTimeout(liveInterruptTimerRef.current);
            liveInterruptTimerRef.current = window.setTimeout(() => {
              if (liveStatusRef.current === 'interrupted') {
                updateLiveStatus('listening');
              }
            }, 650);
          } else if (msg.type === 'input_transcript') {
            setLiveUserTranscript(msg.fullText ?? msg.text ?? '');
          } else if (msg.type === 'output_transcript') {
            setLiveHermesTranscript(msg.fullText ?? msg.text ?? '');
          } else if (msg.type === 'turn_complete') {
            if (activeLiveSourcesRef.current.size === 0 && liveStatusRef.current !== 'idle') {
              updateLiveStatus('listening');
            }
          } else if (msg.type === 'db_sync' && msg.db) {
            onDbUpdateRef.current(msg.db);
            setLiveUserTranscript('');
            setLiveHermesTranscript('');
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message || 'Erro na conexão de voz em tempo real.');
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        if (liveStatusRef.current !== 'idle') {
          setErrorMsg('Falha na conexão WebSocket de voz em tempo real.');
          stopLiveVoiceSession();
        }
      };

      ws.onclose = () => {
        if (liveStatusRef.current !== 'idle') {
          stopLiveVoiceSession();
        }
      };

      // Wire 16kHz continuous mic streaming once node is ready (zero-gain output avoids self-echo)
      const sourceNode = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (ev) => {
        if (liveMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
        const inputData = ev.inputBuffer.getChannelData(0);

        let sumSq = 0;
        for (let i = 0; i < inputData.length; i += 16) {
          sumSq += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, Math.ceil(inputData.length / 16)));
        setLiveMicLevel(Math.min(100, Math.round(rms * 420)));

        const base64Pcm = downsampleTo16kPcmBase64(inputData, inputCtx.sampleRate);
        ws.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
      };

      sourceNode.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      liveSourceNodeRef.current = sourceNode;
      liveProcessorRef.current = processor;
      liveSilentGainRef.current = silentGain;
    } catch {
      setErrorMsg('Não foi possível acessar o microfone ou iniciar a chamada em tempo real.');
      stopLiveVoiceSession();
    }
  }

  async function submitPrompt(overrideText?: string) {
    const textToSend = (overrideText ?? inputText).trim();
    if (!textToSend && !selectedImage) return;

    if (
      liveWsRef.current?.readyState === WebSocket.OPEN &&
      textToSend &&
      !selectedImage
    ) {
      liveWsRef.current.send(JSON.stringify({ type: 'text', text: textToSend }));
      if (!overrideText) setInputText('');
      setShowSuggestionsPanel(false);
      return;
    }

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
      setShowSuggestionsPanel(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao enviar mensagem para Athena.');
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

  const virtualMemoryAuthorized = db.settings.virtualMemoryAuthorized !== false;

  async function handleToggleVirtualMemory() {
    if (togglingMemoryAuth) return;
    setTogglingMemoryAuth(true);
    setErrorMsg(null);
    try {
      const res = await updateSettings({ virtualMemoryAuthorized: !virtualMemoryAuthorized });
      onDatabaseUpdate(res.db);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Falha ao atualizar autorização da memória virtual.'
      );
    } finally {
      setTogglingMemoryAuth(false);
    }
  }

  const lastMessageId = db.hermesMessages[db.hermesMessages.length - 1]?.id;

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[580px] border border-white/10 rounded-xl bg-[#111620] overflow-hidden">
      {/* Studio Header */}
      <div className="px-5 py-4 border-b border-white/10 bg-[#0E131B] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg border border-white/15 overflow-hidden shrink-0 bg-[#090B0F]">
            <img
              src="/src/assets/images/hermes_studio_emblem_1795747133596.jpg"
              alt="Emblema do Estúdio Athena"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">
              Estúdio Criativo Athena
            </h2>
            <p className="text-xs text-slate-400 truncate">
              Diretora de Produção · Voz ao Vivo (com interrupção) · WhatsApp · Texto & Visão
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={togglingMemoryAuth}
            onClick={handleToggleVirtualMemory}
            title="Autorizar ou bloquear acesso da Athena à memória virtual, eventos do dia e refinamento de agentes"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              virtualMemoryAuthorized
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                : 'border-amber-500/45 bg-amber-950/35 text-amber-200 hover:bg-amber-950/55'
            }`}
          >
            {virtualMemoryAuthorized ? (
              <>
                <BrainCircuit className="w-3.5 h-3.5" />
                <span>Memória Virtual: Autorizada</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" />
                <span>Autorizar Memória Virtual</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={startLiveVoiceSession}
            aria-label={liveStatus === 'idle' ? 'Iniciar conversa de voz em tempo real' : 'Encerrar conversa em tempo real'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              liveStatus === 'idle'
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-rose-500/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
            }`}
          >
            {liveStatus === 'idle' ? (
              <>
                <PhoneCall className="w-3.5 h-3.5" />
                <span>Voz ao Vivo</span>
              </>
            ) : (
              <>
                <PhoneOff className="w-3.5 h-3.5" />
                <span>Encerrar ao Vivo</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowCutsGalleryModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-950/30 text-xs text-cyan-200 hover:bg-cyan-950/50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Galeria de Cortes ({db.cuts.length})</span>
          </button>

          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Nova sessão</span>
          </button>
        </div>
      </div>

      {/* Live Real-Time Full-Duplex Call Bar */}
      {liveStatus !== 'idle' && (
        <div className="px-5 py-3 border-b border-emerald-500/30 bg-[#0B1618] flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Radio
                className={`w-4 h-4 shrink-0 ${
                  liveStatus === 'speaking'
                    ? 'text-cyan-400 animate-pulse'
                    : liveStatus === 'interrupted'
                      ? 'text-amber-400'
                      : 'text-emerald-400 animate-pulse'
                }`}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">
                  {liveStatus === 'connecting' && 'Conectando chamada ao vivo...'}
                  {liveStatus === 'listening' && 'Escutando em tempo real · pode falar ou interromper quando quiser'}
                  {liveStatus === 'speaking' && 'Athena falando ao vivo · fale para interromper naturalmente'}
                  {liveStatus === 'interrupted' && 'Interrupção detectada · Athena ouvindo você agora'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="w-16 h-2 rounded bg-white/10 overflow-hidden" title="Nível do microfone">
                <div
                  className={`h-full transition-all duration-75 ${
                    liveMuted ? 'bg-slate-600' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${liveMuted ? 0 : Math.max(6, liveMicLevel)}%` }}
                />
              </div>

              <button
                type="button"
                onClick={toggleLiveMute}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  liveMuted
                    ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                    : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                {liveMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{liveMuted ? 'Mutado' : 'Microfone ativo'}</span>
              </button>

              <button
                type="button"
                onClick={stopLiveVoiceSession}
                className="px-2.5 py-1.5 rounded-lg border border-rose-500/40 bg-rose-950/30 text-xs font-medium text-rose-200 hover:bg-rose-950/50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>Encerrar</span>
              </button>
            </div>
          </div>

          {(liveUserTranscript || liveHermesTranscript) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              {liveUserTranscript && (
                <div className="rounded-lg border border-emerald-500/25 bg-[#0F1B1D] px-3 py-2 text-emerald-100">
                  <span className="font-mono text-[10px] text-emerald-400 block mb-0.5">VOCÊ AO VIVO</span>
                  <span>{liveUserTranscript}</span>
                </div>
              )}
              {liveHermesTranscript && (
                <div className="rounded-lg border border-cyan-500/25 bg-[#111927] px-3 py-2 text-cyan-100">
                  <span className="font-mono text-[10px] text-cyan-400 block mb-0.5">ATHENA AO VIVO</span>
                  <span>{liveHermesTranscript}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {db.hermesMessages.length === 0 && (
          <div className="rounded-xl border border-cyan-500/35 bg-[#161C28]/90 p-5 space-y-3 text-slate-200 max-w-2xl mx-auto shadow-lg">
            <div className="flex items-center gap-2 text-cyan-400 font-semibold text-sm">
              <Sparkles className="w-4 h-4" />
              <span>Olá! Sou a Athena, Diretora de Produção do Estúdio GTA 6 Dark</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Envie texto para respostas estruturadas, grave um áudio pelo botão de voz estilo WhatsApp para receber resposta em áudio, ou anexe uma imagem/frame para análise visual avançada.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {dynamicSuggestions.slice(0, 4).map((qs) => (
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

        {db.hermesMessages.map((msg: HermesMessage) => {
          const isVoiceReply = msg.role === 'hermes' && msg.responseModality === 'voice';
          const isLatest = msg.id === lastMessageId;

          return (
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
                      {msg.role === 'hermes' ? 'ATHENA · Diretora de Produção' : 'Operador'}
                    </span>
                    {msg.role === 'hermes' && (
                      <button
                        type="button"
                        onClick={() => speakText(msg.id, msg.text)}
                        title={speakingMsgId === msg.id ? 'Parar leitura' : 'Ouvir leitura em voz'}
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
                    {msg.role === 'hermes' && msg.responseModality
                      ? `resposta ${msg.responseModality}`
                      : msg.inputModality}{' '}
                    · {formatDateTime(msg.timestamp)}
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

                {/* User's recorded WhatsApp audio bubble */}
                {msg.role === 'user' && msg.audioUrl && (
                  <VoiceNotePlayer
                    src={msg.audioUrl}
                    label="Mensagem de voz enviada"
                    accent="emerald"
                  />
                )}

                {/* Athena's synthesized audio response (only when user spoke in voice) */}
                {isVoiceReply && msg.responseAudioUrl && (
                  <VoiceNotePlayer
                    src={msg.responseAudioUrl}
                    label="Resposta em voz da Athena"
                    accent="cyan"
                    autoPlay={isLatest}
                  />
                )}

                {isVoiceReply && !msg.responseAudioUrl && msg.responseVoiceFallback && (
                  <div className="rounded-lg border border-cyan-500/25 bg-[#0B1018] px-3 py-2 flex items-center justify-between gap-3">
                    <span className="text-[11px] text-cyan-300">
                      Resposta em voz reproduzida via navegador (TTS de estúdio)
                    </span>
                    <button
                      type="button"
                      onClick={() => speakText(msg.id, msg.text)}
                      className="px-2.5 py-1 rounded border border-cyan-500/35 bg-cyan-500/15 text-[11px] text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                    >
                      {speakingMsgId === msg.id ? 'Parar' : 'Ouvir novamente'}
                    </button>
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
                      FLUXO ATHENA · PROCURAR → ANALISAR → CORTAR → ENTREGAR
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
                        <span>RADAR · Resultados ({msg.radarResults.length})</span>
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

                {(() => {
                  const uniqueActions = normalizeAndDedupeSuggestedActions(msg.suggestedActions);
                  if (uniqueActions.length === 0) return null;
                  return (
                    <div className="pt-1 flex flex-wrap gap-2">
                      {uniqueActions.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          disabled={isSending}
                          onClick={() => {
                            if (act.actionType === 'send_prompt' && act.prompt) {
                              submitPrompt(act.prompt);
                            } else {
                              onExecuteAction(act);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0D131D] border border-cyan-500/30 text-xs font-medium text-cyan-200 hover:bg-cyan-500/15 hover:border-cyan-400/60 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <span>{act.label}</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-cyan-400 font-mono">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Athena processando entrada multimodal...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Multimodal Studio Composer */}
      <div className="p-4 border-t border-white/10 bg-[#0E131B] space-y-3">
        {errorMsg && (
          <div className="px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300 flex items-center justify-between gap-2">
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

        {/* Active Suggestions Drawer (when toggled) */}
        {showSuggestionsPanel && (
          <div className="p-3 rounded-lg border border-cyan-500/25 bg-[#121824] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5" />
                <span>Ações e Sugestões Criativas do Estúdio</span>
              </span>
              <button
                type="button"
                onClick={() => setShowSuggestionsPanel(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {dynamicSuggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={isSending}
                  onClick={() => submitPrompt(item.prompt)}
                  className="text-left px-3 py-2 rounded-lg border border-white/10 bg-[#161C28] hover:border-cyan-400/50 hover:bg-cyan-950/25 text-xs text-slate-200 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="truncate">{item.label}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* WhatsApp Recording Bar OR Multimodal Composer */}
        {isRecording ? (
          <div className="flex items-center gap-3 p-2.5 rounded-xl border border-emerald-500/45 bg-emerald-950/25">
            <button
              type="button"
              onClick={cancelVoiceRecording}
              aria-label="Cancelar gravação de voz"
              className="h-10 px-3 rounded-lg border border-rose-500/35 bg-rose-950/35 text-xs font-medium text-rose-200 hover:bg-rose-950/60 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden sm:inline">Cancelar</span>
            </button>

            <div className="flex-1 flex items-center gap-3 min-w-0 px-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
              <span className="text-xs font-mono font-semibold text-white tabular-nums shrink-0">
                {formatTimerMMSS(recordingSeconds)}
              </span>
              <div className="flex-1 flex items-center gap-1 h-7 overflow-hidden">
                {waveLevels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className="flex-1 max-w-[6px] rounded-sm bg-emerald-400/85 transition-all duration-75"
                    style={{ height: `${lvl}%` }}
                  />
                ))}
              </div>
              <span className="text-[11px] text-emerald-300 hidden md:inline whitespace-nowrap">
                Gravando voz (Athena responderá em áudio)
              </span>
            </div>

            <button
              type="button"
              onClick={stopAndSendVoiceRecording}
              aria-label="Enviar mensagem de voz"
              className="h-10 px-4 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-lg shadow-emerald-500/20"
            >
              <Send className="w-4 h-4" />
              <span>Enviar áudio</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitPrompt();
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleImageSelect(e.target.files?.[0] ?? null)}
            />

            <div className="flex items-center gap-2">
              {/* Active Image Upload Button */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSending}
                title="Enviar imagem ou frame para análise visual"
                className="h-11 px-3 rounded-lg border border-white/15 bg-[#161C28] text-slate-200 hover:bg-white/10 inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 text-cyan-400" />
                <span>Imagem</span>
              </button>

              {/* Suggestions Toggle Button */}
              <button
                type="button"
                onClick={() => setShowSuggestionsPanel((prev) => !prev)}
                disabled={isSending}
                title="Abrir sugestões criativas de estúdio"
                className={`h-11 px-3 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showSuggestionsPanel
                    ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200'
                    : 'bg-[#161C28] border-white/15 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Wand2 className="w-4 h-4 text-cyan-400" />
                <span>Sugestões</span>
                {showSuggestionsPanel ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="flex-1 flex items-center gap-2">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Digite para resposta em texto, grave áudio no botão verde ou anexe um frame..."
                className="w-full h-11 px-4 rounded-lg bg-[#161C28] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />

              {/* WhatsApp-style Voice Button (tap to lock/record, or hold >400ms & release to send) */}
              <button
                type="button"
                disabled={isSending}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  pointerHoldStartRef.current = Date.now();
                  startWhatsAppVoiceRecording();
                }}
                onPointerUp={() => {
                  if (!isRecording) return;
                  const heldMs = Date.now() - pointerHoldStartRef.current;
                  if (heldMs >= 450) {
                    stopAndSendVoiceRecording();
                  }
                }}
                title="Botão de voz estilo WhatsApp: toque para gravar ou segure e solte para enviar"
                aria-label="Gravar mensagem de voz estilo WhatsApp"
                className="h-11 px-3.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
              >
                <Mic className="w-4 h-4" />
                <span className="hidden md:inline">Voz</span>
              </button>

              <button
                type="submit"
                disabled={isSending || (!inputText.trim() && !selectedImage)}
                className="h-11 px-4 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Enviar</span>
              </button>
            </div>
          </form>
        )}

        {/* Quick Suggestions Directly Below Text Input */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <span className="text-[11px] text-slate-400 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
            <Sparkles className="w-3 h-3 text-cyan-400" />
            <span>Sugestões rápidas:</span>
          </span>
          {dynamicSuggestions.slice(0, 4).map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={isSending || isRecording}
              onClick={() => submitPrompt(item.prompt)}
              className="px-2.5 py-1.5 rounded-lg border border-white/12 bg-white/[0.04] text-xs text-slate-200 hover:bg-cyan-500/15 hover:border-cyan-400/40 hover:text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            >
              {item.category === 'radar' ? (
                <Radar className="w-3 h-3 text-cyan-400" />
              ) : item.category === 'auditoria' ? (
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
              ) : (
                <Sparkles className="w-3 h-3 text-cyan-400" />
              )}
              <span>{item.label}</span>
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
                    Use o fluxo da Athena ou envie um vídeo para produzir Shorts 9:16.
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
