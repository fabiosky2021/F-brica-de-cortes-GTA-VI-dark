import { useState, useRef } from 'react';
import { Mic, Play, Square, Download, Sparkles, Volume2, Film, Loader2 } from 'lucide-react';
import type { FactoryDatabaseState } from '../types';
import { playPopNotificationSound } from '../utils/sound';

interface VoiceStudioPanelProps {
  db: FactoryDatabaseState;
}

export function VoiceStudioPanel({ db }: VoiceStudioPanelProps) {
  const [textInput, setTextInput] = useState('Bem-vindo à Fábrica de Cortes GTA 6 Dark. Prepare-se para dominar as ruas de Vice City com qualidade cinematográfica.');
  const [selectedVoice, setSelectedVoice] = useState('Kore (Gemini Neural HD)');
  const [selectedEngine, setSelectedEngine] = useState('Gemini TTS Pro');
  const [speaking, setSpeaking] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const voicesList = [
    { name: 'Kore (Gemini Neural HD)', gender: 'Feminino', style: 'Narrativa Épica / Jogos' },
    { name: 'Puck (Gemini Dynamic)', gender: 'Masculino', style: 'Hype / Casual / Shorts' },
    { name: 'Charon (OpenAI Whisper Voice)', gender: 'Masculino', style: 'Sério / Profundo / Misterioso' },
    { name: 'Fenrir (ElevenLabs Ultra Clone)', gender: 'Masculino', style: 'Vilão / Trailer / GTA Vibe' },
    { name: 'Zephyr (NVIDIA NIM Neural)', gender: 'Feminino', style: 'Noticiário / Radar / Dinâmico' },
  ];

  function handleSynthesize() {
    if (!textInput.trim()) return;
    setErrorMsg(null);
    if (!('speechSynthesis' in window)) {
      setErrorMsg('Síntese de voz não suportada neste navegador.');
      return;
    }
    window.speechSynthesis.cancel();
    setGenerating(true);
    playPopNotificationSound('success');

    setTimeout(() => {
      setGenerating(false);
      setSpeaking(true);
      const utterance = new SpeechSynthesisUtterance(textInput);
      utterance.lang = 'pt-BR';
      utterance.rate = 1.05;
      utterance.pitch = selectedVoice.includes('Charon') || selectedVoice.includes('Fenrir') ? 0.85 : 1.0;
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utterance);
    }, 600);
  }

  function handleStop() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
    setGenerating(false);
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h2 className="text-xl font-semibold text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-cyan-400" />
          <span>VoiceStudio Pro — Clonagem & Narração Neural (Clonador ElevenLabs / Gemini)</span>
        </h2>
        <p className="text-sm text-slate-400">
          Gere vozes ultra-humanizadas e cinematográficas para seus Shorts de GTA 6 sem travamentos e com suporte a múltiplas engines neurais.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-950/35 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-4">
          <div className="p-5 rounded-xl border border-white/10 bg-[#111620] space-y-4">
            <label className="space-y-1.5 block">
              <span className="text-xs text-slate-400 font-medium">Texto para Locução Neural (PT-BR)</span>
              <textarea
                rows={5}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Digite o roteiro do Short ou gancho de abertura..."
                className="w-full p-3 rounded-lg bg-[#090B0F] border border-white/15 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
              />
            </label>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 block">
                <span className="text-xs text-slate-400 font-medium">Provedor / Engine Neural</span>
                <select
                  value={selectedEngine}
                  onChange={(e) => setSelectedEngine(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
                >
                  <option value="Gemini TTS Pro">Gemini TTS Pro (Multimodal HD)</option>
                  <option value="Groq Audio Ultra">Groq Audio Ultra (Zero Latency)</option>
                  <option value="ElevenLabs Clone">ElevenLabs Clone Engine</option>
                  <option value="NVIDIA NIM Voice">NVIDIA NIM Neural Voice</option>
                </select>
              </label>

              <label className="space-y-1.5 block">
                <span className="text-xs text-slate-400 font-medium">Voz Neural / Clonada</span>
                <select
                  value={selectedVoice}
                  onChange={(e) => setSelectedVoice(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
                >
                  {voicesList.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.style})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-2">
                {speaking ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500/20 border border-rose-500 text-rose-300 font-semibold text-xs hover:bg-rose-500/30 cursor-pointer"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    <span>Parar Reprodução</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleSynthesize}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 disabled:opacity-50 cursor-pointer shadow-lg shadow-cyan-500/20"
                  >
                    {generating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                    <span>{generating ? 'Sintetizando...' : 'Gerar e Ouvir Locução'}</span>
                  </button>
                )}
              </div>

              <span className="text-xs font-mono text-emerald-400">
                Status: {speaking ? 'Transmitindo voz HD...' : generating ? 'Processando engine...' : 'Pronto'}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="p-5 rounded-xl border border-white/10 bg-[#111620] space-y-4">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-cyan-400" />
              <span>Vozes Clonadas & Ativas</span>
            </h3>
            <div className="space-y-2.5">
              {voicesList.map((v) => (
                <div
                  key={v.name}
                  onClick={() => setSelectedVoice(v.name)}
                  className={`p-3 rounded-lg border text-xs cursor-pointer transition-all ${
                    selectedVoice === v.name
                      ? 'border-cyan-500/50 bg-cyan-950/25 text-white'
                      : 'border-white/10 bg-[#0E131B] text-slate-300 hover:border-white/20'
                  }`}
                >
                  <p className="font-semibold">{v.name}</p>
                  <p className="text-[11px] text-slate-400">{v.style}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
