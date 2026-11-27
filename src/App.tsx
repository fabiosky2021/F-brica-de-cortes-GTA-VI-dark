import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Film,
  History,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Scissors,
  Settings,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  analyzeVideo,
  fetchState,
  proposeAgentUpgrade,
  runVideoPipeline,
} from './api';
import { AgentsCenter } from './components/AgentsCenter';
import { AnalysisCenter } from './components/AnalysisCenter';
import { CutEditor } from './components/CutEditor';
import { HermesStudio } from './components/HermesStudio';
import { OverviewPanel } from './components/OverviewPanel';
import { ProductionHistory } from './components/ProductionHistory';
import { SettingsPanel } from './components/SettingsPanel';
import { UploadPanel } from './components/UploadPanel';
import type {
  DashboardView,
  FactoryDatabaseState,
  HermesSuggestedAction,
  SystemDiagnostics,
} from './types';

const NAV_ITEMS: Array<{
  id: DashboardView;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Painel principal', icon: LayoutDashboard },
  { id: 'hermes', label: 'Chat Hermes', icon: MessageSquare },
  { id: 'agents', label: 'Central de agentes', icon: Bot },
  { id: 'upload', label: 'Upload de vídeos', icon: UploadCloud },
  { id: 'analysis', label: 'Central de análise', icon: Activity },
  { id: 'editor', label: 'Editor de cortes', icon: Scissors },
  { id: 'history', label: 'Histórico de produções', icon: History },
  { id: 'settings', label: 'Configurações', icon: Settings },
];

export default function App() {
  const [view, setView] = useState<DashboardView>('dashboard');
  const [db, setDb] = useState<FactoryDatabaseState | null>(null);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedCutId, setSelectedCutId] = useState<string | null>(null);
  const [busyVideoId, setBusyVideoId] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const res = await fetchState();
      setDb(res.db);
      setDiagnostics(res.diagnostics);
      setSelectedVideoId((prev) => prev ?? res.db.videos[0]?.id ?? null);
      setSelectedCutId((prev) => prev ?? res.db.cuts[0]?.id ?? null);
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Falha ao conectar com o servidor.'
      );
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  async function handleAnalyzeVideo(videoId: string) {
    setBusyVideoId(videoId);
    setGlobalError(null);
    setGlobalNotice('Analisando vídeo com TRANSCRITOR e ANALISTA via Gemini...');
    try {
      const res = await analyzeVideo(videoId);
      setDb(res.db);
      setSelectedVideoId(videoId);
      setGlobalNotice(
        `Análise concluída: ${res.analysis.events.length} eventos reais detectados.`
      );
      setView('analysis');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Falha na análise.');
      setGlobalNotice(null);
    } finally {
      setBusyVideoId(null);
    }
  }

  async function handleRunPipeline(videoId: string, enableNarration = false) {
    setBusyVideoId(videoId);
    setGlobalError(null);
    setGlobalNotice(
      'Executando pipeline multiagente: análise Gemini, cortes FFmpeg 9:16, legendas PT-BR e auditoria anti-duplicação...'
    );
    try {
      const res = await runVideoPipeline(videoId, enableNarration);
      setDb(res.db);
      setSelectedVideoId(videoId);
      if (res.cuts[0]) {
        setSelectedCutId(res.cuts[0].id);
      }
      setGlobalNotice(
        `Pipeline concluído: ${res.cuts.length} cortes verticais 9:16 gerados e auditados.`
      );
      setView('editor');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Falha ao executar pipeline.');
      setGlobalNotice(null);
    } finally {
      setBusyVideoId(null);
    }
  }

  async function handleHermesSuggestedAction(action: HermesSuggestedAction) {
    if (action.actionType === 'navigate' && action.targetView) {
      setView(action.targetView);
      return;
    }
    if (action.actionType === 'orchestrate_all') {
      const targetVid = action.videoId || db?.videos[0]?.id;
      if (targetVid) {
        await handleRunPipeline(targetVid, false);
      } else {
        setView('upload');
      }
      return;
    }
    if (action.actionType === 'search_radar' || action.actionType === 'run_autonomous_cycle' || action.actionType === 'audit_source' || action.actionType === 'contact_source') {
      setView('upload');
      return;
    }
    if (action.actionType === 'run_pipeline') {
      const targetVid = action.videoId || db?.videos[0]?.id;
      if (targetVid) {
        await handleRunPipeline(targetVid, false);
      } else {
        setView('upload');
      }
      return;
    }
    if (action.actionType === 'check_duplicates') {
      setView('history');
      return;
    }
    if (action.actionType === 'create_agent') {
      setView('agents');
      return;
    }
    if (action.actionType === 'propose_upgrade') {
      const agentId = action.agentId || 'SELETOR';
      try {
        const res = await proposeAgentUpgrade(agentId);
        setDb(res.db);
        setView('agents');
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'Erro ao propor melhoria.');
      }
      return;
    }
    if (action.targetView) {
      setView(action.targetView);
    }
  }

  function navigateTo(nextView: DashboardView) {
    setView(nextView);
    setMobileNavOpen(false);
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === view) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#090B0F] text-[#E6EDF3] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-white/10 bg-[#0D1017]">
        <div className="h-16 px-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg overflow-hidden border border-white/15 shrink-0 bg-[#090B0F]">
            <img
              src="/src/assets/images/hermes_studio_emblem_1795747133596.jpg"
              alt="FÁBRICA DE CORTES GTA 6 DARK"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="font-display font-semibold text-xs leading-tight tracking-tight text-white">
            FÁBRICA DE CORTES GTA 6 DARK
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs text-slate-400 space-y-1">
          <p className="font-mono text-slate-300">
            FFmpeg {diagnostics?.ffmpegAvailable ? 'Pronto' : 'Ausente'}
          </p>
          <p className="font-mono text-slate-500">
            {db ? `${db.videos.length} vídeos · ${db.cuts.length} cortes` : 'Carregando...'}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#0D1017] border-r border-white/10 flex flex-col">
            <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between">
              <span className="font-display font-semibold text-xs leading-tight text-white">
                FÁBRICA DE CORTES GTA 6 DARK
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                        : 'text-slate-300 hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Bar */}
        <header className="h-16 px-4 md:px-8 border-b border-white/10 bg-[#0D1017]/90 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-1 rounded-lg border border-white/10 text-slate-300 hover:bg-white/10 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base md:text-lg font-semibold text-white truncate">
              {currentNav.label}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => navigateTo(view === 'upload' ? 'hermes' : 'upload')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {view === 'upload' ? (
              <>
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Estúdio Hermes</span>
              </>
            ) : (
              <>
                <Film className="w-3.5 h-3.5" />
                <span>Enviar vídeo</span>
              </>
            )}
          </button>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 md:p-8 max-w-[1360px] w-full mx-auto space-y-5">
          {globalError && (
            <div className="p-3.5 rounded-lg border border-rose-500/35 bg-rose-950/35 text-xs text-rose-200 flex items-center justify-between gap-3">
              <span>{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="text-rose-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {globalNotice && (
            <div className="p-3.5 rounded-lg border border-cyan-500/35 bg-cyan-950/30 text-xs text-cyan-200 flex items-center justify-between gap-3">
              <span>{globalNotice}</span>
              <button
                type="button"
                onClick={() => setGlobalNotice(null)}
                className="text-cyan-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {!db ? (
            <div className="p-10 text-center text-sm text-slate-400">
              Inicializando painéis e verificando FFmpeg...
            </div>
          ) : (
            <>
              {view === 'dashboard' && (
                <OverviewPanel
                  db={db}
                  diagnostics={diagnostics}
                  onNavigate={navigateTo}
                  onSelectVideoForAnalysis={(id) => {
                    setSelectedVideoId(id);
                    navigateTo('analysis');
                  }}
                  onSelectCutForEditor={(id) => {
                    setSelectedCutId(id);
                    navigateTo('editor');
                  }}
                  onRunPipeline={(id) => handleRunPipeline(id, false)}
                  busyVideoId={busyVideoId}
                />
              )}

              {view === 'hermes' && (
                <HermesStudio
                  db={db}
                  onDatabaseUpdate={(nextDb) => setDb(nextDb)}
                  onExecuteAction={handleHermesSuggestedAction}
                  onNavigate={navigateTo}
                  onOpenCutInEditor={(cutId) => {
                    setSelectedCutId(cutId);
                    navigateTo('editor');
                  }}
                />
              )}

              {view === 'agents' && (
                <AgentsCenter db={db} onDatabaseUpdate={(nextDb) => setDb(nextDb)} />
              )}

              {view === 'upload' && (
                <UploadPanel
                  db={db}
                  onDatabaseRefresh={loadState}
                  onRunPipeline={handleRunPipeline}
                  onAnalyzeOnly={handleAnalyzeVideo}
                  onNavigate={navigateTo}
                  busyVideoId={busyVideoId}
                />
              )}

              {view === 'analysis' && (
                <AnalysisCenter
                  db={db}
                  selectedVideoId={selectedVideoId}
                  onSelectVideo={(id) => setSelectedVideoId(id)}
                  onDatabaseUpdate={(nextDb) => setDb(nextDb)}
                  onAnalyzeVideo={handleAnalyzeVideo}
                  onRunPipeline={handleRunPipeline}
                  onOpenCutInEditor={(cutId) => {
                    setSelectedCutId(cutId);
                    navigateTo('editor');
                  }}
                  onNavigate={navigateTo}
                  busyVideoId={busyVideoId}
                />
              )}

              {view === 'editor' && (
                <CutEditor
                  db={db}
                  selectedCutId={selectedCutId}
                  onSelectCut={(id) => setSelectedCutId(id)}
                  onDatabaseUpdate={(nextDb) => setDb(nextDb)}
                  onNavigate={navigateTo}
                />
              )}

              {view === 'history' && (
                <ProductionHistory
                  db={db}
                  onDatabaseRefresh={loadState}
                  onOpenInEditor={(cutId) => {
                    setSelectedCutId(cutId);
                    navigateTo('editor');
                  }}
                />
              )}

              {view === 'settings' && (
                <SettingsPanel
                  db={db}
                  diagnostics={diagnostics}
                  onDatabaseUpdate={(nextDb) => setDb(nextDb)}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
