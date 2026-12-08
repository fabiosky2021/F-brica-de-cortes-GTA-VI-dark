import { useEffect, useState } from 'react';
import { CheckCircle2, Database, HardDrive, KeyRound, LogOut, Save, ShieldCheck } from 'lucide-react';
import { fetchActiveSessions, revokeAllSessions, revokeSession, updateSettings } from '../api';
import type { FactoryDatabaseState, StudioSettings, SystemDiagnostics } from '../types';
import { formatBytes, formatDateTime } from '../utils/format';

interface SettingsPanelProps {
  db: FactoryDatabaseState;
  diagnostics: SystemDiagnostics | null;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
}

export function SettingsPanel({
  db,
  diagnostics,
  onDatabaseUpdate,
}: SettingsPanelProps) {
  const [form, setForm] = useState<StudioSettings>(db.settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [sessions, setSessions] = useState<
    Array<{ sid: string; issuedAt: string; expiresAt: string; ip?: string; current: boolean }>
  >([]);
  const [sessionBusy, setSessionBusy] = useState(false);

  async function refreshSessions() {
    try {
      const res = await fetchActiveSessions();
      setSessions(res.sessions);
    } catch {
      // Ignore if session expired
    }
  }

  useEffect(() => {
    refreshSessions();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const res = await updateSettings(form);
      onDatabaseUpdate(res.db);
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h2 className="text-xl font-semibold text-white">Configurações e Diagnóstico</h2>
        <p className="text-sm text-slate-400">
          Parâmetros do pipeline FFmpeg, regras anti-duplicação e prontidão para Firebase
        </p>
      </div>

      {/* Real Environment Diagnostics */}
      <section className="border border-white/10 rounded-xl bg-[#111620] divide-y divide-white/[0.06]">
        <div className="p-5 flex items-center gap-2.5">
          <HardDrive className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-white">Diagnóstico real do ambiente</h3>
        </div>
        <div className="p-5 grid sm:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1">
            <p className="text-slate-400">Motor FFmpeg / FFprobe</p>
            <p className="font-mono text-slate-200">
              {diagnostics?.ffmpegAvailable ? 'Disponível' : 'Indisponível'} ·{' '}
              {diagnostics?.ffmpegVersion ?? '—'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-slate-400">Integração Gemini (Servidor)</p>
            <p className="font-mono text-slate-200">
              {diagnostics?.geminiConfigured
                ? 'Chave ativa no servidor (Settings > Secrets)'
                : 'Chave pendente em Settings > Secrets'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-slate-400">Uso de armazenamento local</p>
            <p className="font-mono tabular-nums text-slate-200">
              {formatBytes(diagnostics?.diskUsageBytes ?? 0)}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-slate-400">Camada de persistência</p>
            <p className="font-mono text-slate-200">
              Local JSON Store · Arquitetura pronta para Firebase
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-slate-400">YouTube Data API v3 (Agente RADAR)</p>
            <p className="font-mono text-slate-200">
              {diagnostics?.youtubeConfigured
                ? 'Chave YOUTUBE_API_KEY ativa no servidor (descoberta/leitura)'
                : 'Chave YOUTUBE_API_KEY pendente em Settings > Secrets'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-slate-400">Segredo de Sessão (SESSION_SECRET)</p>
            <p
              className={`font-mono ${
                diagnostics?.sessionSecretConfigured ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {diagnostics?.sessionSecretConfigured
                ? 'Configurado via variável de ambiente'
                : 'Chave efêmera em memória — configure SESSION_SECRET em Secrets'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-slate-400">Publicação YouTube Shorts (OAuth youtube.upload)</p>
            <p
              className={`font-mono ${
                diagnostics?.youtubeUploadOAuth?.configured ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {diagnostics?.youtubeUploadOAuth?.configured
                ? 'OAuth youtube.upload configurado (exige aprovação do proprietário)'
                : 'Pendente OAuth youtube.upload — Shorts ficam na Fila de Publicação'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-slate-400">Concorrência FFmpeg & SMTP Automático</p>
            <p className="font-mono text-slate-200">
              MAX_CONCURRENT_FFMPEG_JOBS={diagnostics?.ffmpegConcurrency?.maxConcurrent ?? 1} ·{' '}
              SMTP_SEND_ENABLED={diagnostics?.emailIntegration?.sendEnabled ? 'true' : 'false'}
            </p>
          </div>
          <div className="sm:col-span-2 space-y-1 pt-2 border-t border-white/[0.06]">
            <p className="text-slate-400">
              Modelos Gemini disponíveis na conta ({diagnostics?.availableModels?.length ?? 0}) · TTS opcional:{' '}
              <span className={diagnostics?.ttsAvailable ? 'text-emerald-400' : 'text-amber-400'}>
                {diagnostics?.ttsAvailable ? 'Disponível' : 'Indisponível nesta chave'}
              </span>
            </p>
            <p className="font-mono text-[11px] text-slate-300 leading-relaxed">
              {diagnostics?.availableModels && diagnostics.availableModels.length > 0
                ? diagnostics.availableModels.join(' · ')
                : 'Nenhum modelo listado no momento'}
            </p>
          </div>
        </div>
      </section>

      {/* Studio & Anti-Duplication Form */}
      <form
        onSubmit={handleSave}
        className="border border-white/10 rounded-xl bg-[#111620] p-6 space-y-6"
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-white">
            Limiares do Sistema Anti-Duplicação, Shorts e Automação
          </h3>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">
              Sobreposição máxima de tempo ({Math.round(form.maxTimestampOverlap * 100)}%)
            </span>
            <input
              type="range"
              min={0.05}
              max={0.5}
              step={0.05}
              value={form.maxTimestampOverlap}
              onChange={(e) =>
                setForm({ ...form, maxTimestampOverlap: Number(e.target.value) })
              }
              className="w-full accent-cyan-500"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">
              Similaridade máxima de fala ({Math.round(form.maxTranscriptSimilarity * 100)}%)
            </span>
            <input
              type="range"
              min={0.3}
              max={0.9}
              step={0.05}
              value={form.maxTranscriptSimilarity}
              onChange={(e) =>
                setForm({ ...form, maxTranscriptSimilarity: Number(e.target.value) })
              }
              className="w-full accent-cyan-500"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">
              Similaridade visual máxima ({Math.round(form.maxSceneSimilarity * 100)}%)
            </span>
            <input
              type="range"
              min={0.5}
              max={0.95}
              step={0.05}
              value={form.maxSceneSimilarity}
              onChange={(e) =>
                setForm({ ...form, maxSceneSimilarity: Number(e.target.value) })
              }
              className="w-full accent-cyan-500"
            />
          </label>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">Voz padrão do agente Narrador</span>
            <select
              value={form.defaultNarratorVoice}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultNarratorVoice: e.target.value as StudioSettings['defaultNarratorVoice'],
                })
              }
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
            >
              <option value="Kore">Kore</option>
              <option value="Puck">Puck</option>
              <option value="Charon">Charon</option>
              <option value="Fenrir">Fenrir</option>
              <option value="Zephyr">Zephyr</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">Tamanho da legenda PT-BR (px em 1080p)</span>
            <input
              type="number"
              min={36}
              max={96}
              value={form.subtitleFontSize}
              onChange={(e) =>
                setForm({ ...form, subtitleFontSize: Number(e.target.value) || 62 })
              }
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs font-mono tabular-nums text-white"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">Alvo de duração YouTube Shorts (15–60s)</span>
            <input
              type="number"
              min={15}
              max={60}
              value={form.targetShortDurationSec ?? 60}
              onChange={(e) =>
                setForm({
                  ...form,
                  targetShortDurationSec: Math.max(15, Math.min(60, Number(e.target.value) || 60)),
                })
              }
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs font-mono tabular-nums text-white"
            />
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">Trilha sonora rítmica padrão</span>
            <select
              value={form.defaultSoundtrackMood ?? 'phonk_intense'}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultSoundtrackMood: e.target.value as StudioSettings['defaultSoundtrackMood'],
                })
              }
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
            >
              <option value="phonk_intense">Phonk intenso (136 BPM)</option>
              <option value="electronic_beat">Batida eletrônica (128 BPM)</option>
              <option value="none">Sem trilha de fundo</option>
            </select>
          </label>

          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-white/10 bg-[#0B0F17]">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-white">Narração por voz de IA padrão</p>
              <p className="text-[11px] text-slate-400">
                Padroniza áudio contínuo PT-BR sem interrupções de direitos autorais
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={form.alwaysUseAiNarration ?? true}
                onChange={(e) => setForm({ ...form, alwaysUseAiNarration: e.target.checked })}
                className="accent-cyan-500 w-4 h-4"
              />
              <span>{form.alwaysUseAiNarration !== false ? 'Ativa' : 'Opcional'}</span>
            </label>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg border border-white/10 bg-[#0B0F17]">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-white">
              Automação Contínua (MODO MIX INTELIGENTE · 9:16 · 60s)
            </p>
            <p className="text-[11px] text-slate-400">
              Monitora fontes autorizadas e processa a fila persistente com circuit breaker e sem disparo SMTP automático
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={form.autonomousPipeline24h}
              onChange={(e) => setForm({ ...form, autonomousPipeline24h: e.target.checked })}
              className="accent-cyan-500 w-4 h-4"
            />
            <span>{form.autonomousPipeline24h ? 'Ativa' : 'Desativada'}</span>
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-white/10 bg-[#0B0F17]">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-white">Memória Virtual da Athena</p>
              <p className="text-[11px] text-slate-400">
                Autoriza responder data/hora, eventos do dia, destaques de hoje e refinamento de agentes
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={form.virtualMemoryAuthorized !== false}
                onChange={(e) => setForm({ ...form, virtualMemoryAuthorized: e.target.checked })}
                className="accent-cyan-500 w-4 h-4"
              />
              <span>{form.virtualMemoryAuthorized !== false ? 'Autorizada' : 'Bloqueada'}</span>
            </label>
          </div>

          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">Fuso horário oficial do estúdio</span>
            <select
              value={form.studioTimezone ?? 'America/Sao_Paulo'}
              onChange={(e) => setForm({ ...form, studioTimezone: e.target.value })}
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
            >
              <option value="America/Sao_Paulo">Brasília (America/Sao_Paulo)</option>
              <option value="America/Manaus">Manaus (America/Manaus)</option>
              <option value="America/Fortaleza">Nordeste (America/Fortaleza)</option>
              <option value="Europe/Lisbon">Lisboa (Europe/Lisbon)</option>
              <option value="UTC">UTC</option>
            </select>
          </label>
        </div>

        {/* Firebase Readiness Section */}
        <div className="pt-4 border-t border-white/[0.06] space-y-3">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            <h4 className="text-sm font-semibold text-white">
              Preparação para Firebase (Firestore + Storage)
            </h4>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Nenhum serviço pago foi ativado automaticamente. Os dados operam localmente com schema
            compatível com Firestore. Quando desejar migrar para nuvem 24h, mapeie seu projeto e
            coleções abaixo:
          </p>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="space-y-1 block">
              <span className="text-xs text-slate-400">Firebase Project ID (opcional)</span>
              <input
                type="text"
                value={form.firebaseConfig.projectId}
                onChange={(e) =>
                  setForm({
                    ...form,
                    firebaseConfig: { ...form.firebaseConfig, projectId: e.target.value },
                  })
                }
                placeholder="ex: fabrica-cortes-gta6-dark-prod"
                className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs font-mono text-white"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs text-slate-400">Storage Bucket (opcional)</span>
              <input
                type="text"
                value={form.firebaseConfig.storageBucket}
                onChange={(e) =>
                  setForm({
                    ...form,
                    firebaseConfig: { ...form.firebaseConfig, storageBucket: e.target.value },
                  })
                }
                placeholder="ex: fabrica-cortes-gta6-dark.appspot.com"
                className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs font-mono text-white"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          {savedNotice ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>Configurações salvas</span>
            </span>
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Salvando...' : 'Salvar configurações'}</span>
          </button>
        </div>
      </form>

      {/* Active Admin Sessions Control */}
      <section className="border border-white/10 rounded-xl bg-[#111620] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">Sessões Administrativas Ativas</h3>
              <p className="text-xs text-slate-400">
                Controle persistente de tokens e encerramento imediato de todas as sessões
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={sessionBusy}
            onClick={async () => {
              setSessionBusy(true);
              try {
                await revokeAllSessions();
                window.location.reload();
              } finally {
                setSessionBusy(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-950/30 text-xs font-semibold text-rose-200 hover:bg-rose-950/50 cursor-pointer disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Encerrar todas as sessões</span>
          </button>
        </div>

        <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg bg-[#0B0F17]">
          {sessions.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">Nenhuma sessão ativa listada.</p>
          ) : (
            sessions.map((s) => (
              <div key={s.sid} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-mono text-slate-200 truncate">
                    ID: {s.sid.slice(0, 12)}...{' '}
                    {s.current && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px]">
                        ATUAL
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Emitida: {formatDateTime(s.issuedAt)} · Expira: {formatDateTime(s.expiresAt)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={sessionBusy}
                  onClick={async () => {
                    setSessionBusy(true);
                    try {
                      await revokeSession(s.sid);
                      if (s.current) {
                        window.location.reload();
                      } else {
                        await refreshSessions();
                      }
                    } finally {
                      setSessionBusy(false);
                    }
                  }}
                  className="px-2.5 py-1 rounded border border-white/15 text-[11px] text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  Revogar
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
