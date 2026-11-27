import { useState } from 'react';
import { CheckCircle2, Database, HardDrive, Save, ShieldCheck } from 'lucide-react';
import { updateSettings } from '../api';
import type { FactoryDatabaseState, StudioSettings, SystemDiagnostics } from '../types';
import { formatBytes } from '../utils/format';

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
          <div className="space-y-1 sm:col-span-2">
            <p className="text-slate-400">YouTube Data API v3 (Agente RADAR)</p>
            <p className="font-mono text-slate-200">
              {diagnostics?.youtubeConfigured
                ? 'Chave YOUTUBE_API_KEY ativa no servidor (busca automática habilitada)'
                : 'Chave YOUTUBE_API_KEY pendente em Settings > Secrets (upload manual autorizado ativo)'}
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
            Limiares do Sistema Anti-Duplicação e Exportação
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

        <div className="grid sm:grid-cols-2 gap-4">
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
              max={84}
              value={form.subtitleFontSize}
              onChange={(e) =>
                setForm({ ...form, subtitleFontSize: Number(e.target.value) || 54 })
              }
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs font-mono tabular-nums text-white"
            />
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
    </div>
  );
}
