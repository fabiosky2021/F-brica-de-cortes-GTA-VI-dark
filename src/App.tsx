import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Eye,
  EyeOff,
  Film,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Scissors,
  Settings,
  ShieldCheck,
  UploadCloud,
  Volume2,
  X,
} from 'lucide-react';
import {
  analyzeVideo,
  fetchAuthStatus,
  fetchState,
  loginAdminPasscode,
  logoutAdmin,
  proposeAgentUpgrade,
  registerUnauthorizedHandler,
  runAutonomousRadarCycle,
  runVideoPipeline,
  searchRadar,
  setupAdminPasscode,
} from './api';
import { AgentsCenter } from './components/AgentsCenter';
import { AnalysisCenter } from './components/AnalysisCenter';
import { ComplianceAuditPanel } from './components/ComplianceAuditPanel';
import { CutEditor } from './components/CutEditor';
import { CutsGallery } from './components/CutsGallery';
import { HermesStudio } from './components/HermesStudio';
import { OverviewPanel } from './components/OverviewPanel';
import { ProductionHistory } from './components/ProductionHistory';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SettingsPanel } from './components/SettingsPanel';
import { UploadPanel } from './components/UploadPanel';
import { VoiceStudioPanel } from './components/VoiceStudioPanel';
import { ThumbnailGenerator } from './components/ThumbnailGenerator';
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
  { id: 'compliance', label: 'Auditoria de conformidade', icon: ShieldCheck },
  { id: 'hermes', label: 'Chat Hermes', icon: MessageSquare },
  { id: 'voicestudio', label: 'VoiceStudio Pro (TTS)', icon: Volume2 },
  { id: 'thumbnail', label: 'Gerador de Capas (Thumb)', icon: ImageIcon },
  { id: 'agents', label: 'Central de agentes', icon: Bot },
  { id: 'upload', label: 'Upload de vídeos', icon: UploadCloud },
  { id: 'analysis', label: 'Central de análise', icon: Activity },
  { id: 'editor', label: 'Editor de cortes', icon: Scissors },
  { id: 'gallery', label: 'Galeria de Cortes', icon: LayoutGrid },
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

  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await fetchState();
      const safeDb = res?.db ?? { videos: [], cuts: [] };
      setDb(safeDb as FactoryDatabaseState);
      setDiagnostics(res?.diagnostics ?? null);
      setSelectedVideoId((prev) => prev ?? safeDb.videos?.[0]?.id ?? null);
      setSelectedCutId((prev) => prev ?? safeDb.cuts?.[0]?.id ?? null);
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Falha ao conectar com o servidor.'
      );
    }
  }, []);

  const checkSession = useCallback(async () => {
    setAuthChecking(true);
    try {
      const status = await fetchAuthStatus();
      setAuthenticated(status.authenticated);
      setNeedsSetup(status.needsSetup);
      setEnvPasscodeConfigured(status.envPasscodeConfigured);
      if (status.authenticated) {
        await loadState();
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Falha ao verificar status de autenticação.'
      );
    } finally {
      setAuthChecking(false);
    }
  }, [loadState]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setAuthenticated(false);
      setDb(null);
      setAuthError('Sessão administrativa expirada ou encerrada. Faça login novamente.');
    });
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (!authenticated || db?.automationState?.mode !== 'running') {
      return;
    }
    const timer = window.setInterval(() => {
      void loadState();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [authenticated, db?.automationState?.mode, loadState]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (needsSetup) {
      if (passcodeInput.length < 8) {
        setAuthError('A senha administrativa deve conter pelo menos 8 caracteres.');
        return;
      }
      if (passcodeInput !== confirmPasscodeInput) {
        setAuthError('As senhas digitadas não conferem.');
        return;
      }
    } else if (!passcodeInput) {
      setAuthError('Informe a senha administrativa.');
      return;
    }

    setAuthSubmitting(true);
    try {
      if (needsSetup) {
        await setupAdminPasscode(passcodeInput);
      } else {
        await loginAdminPasscode(passcodeInput);
      }
      setPasscodeInput('');
      setConfirmPasscodeInput('');
      setShowPasscode(false);
      setNeedsSetup(false);
      setAuthenticated(true);
      await loadState();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha na autenticação.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    await logoutAdmin();
    setAuthenticated(false);
    setDb(null);
    setGlobalNotice(null);
    setGlobalError(null);
    await checkSession();
  }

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
    if (action.actionType === 'search_radar') {
      setGlobalError(null);
      setGlobalNotice('RADAR pesquisando fontes monitoradas (GTA 6, Wolverine, Death Stranding 2, Phantom Blade Zero, Street Fighter)...');
      try {
        const res = await searchRadar(action.prompt);
        setDb(res.db);
        setGlobalNotice(`RADAR concluiu a busca: ${res.results.length} fonte(s) encontrada(s).`);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'Erro ao executar Radar.');
        setGlobalNotice(null);
      }
      return;
    }
    if (action.actionType === 'run_autonomous_cycle') {
      setGlobalError(null);
      setGlobalNotice('Executando ciclo autônomo do RADAR e verificação de direitos...');
      try {
        const res = await runAutonomousRadarCycle({ query: action.prompt });
        setDb(res.db);
        setGlobalNotice(res.report.summaryText);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'Erro no ciclo autônomo do Radar.');
        setGlobalNotice(null);
      }
      return;
    }
    if (action.actionType === 'audit_source' || action.actionType === 'contact_source') {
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

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#090B0F] text-[#E6EDF3] flex items-center justify-center p-6">
        <div className="text-sm font-mono text-slate-400">
          Verificando sessão administrativa segura...
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-[#090B0F] text-[#E6EDF3] flex items-center justify-center p-4">
        <div className="w-full max-w-md border border-white/10 rounded-xl bg-[#0D1017] p-6 space-y-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg overflow-hidden border border-white/15 shrink-0 bg-[#090B0F]">
              <img
                src="/src/assets/images/hermes_studio_emblem_1795747133596.jpg"
                alt="FÁBRICA DE CORTES GTA 6 DARK"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <h1 className="font-display font-semibold text-sm text-white tracking-tight">
                FÁBRICA DE CORTES GTA 6 DARK
              </h1>
              <p className="text-xs text-slate-400">
                {needsSetup
                  ? 'Configuração Inicial do Administrador'
                  : 'Acesso Administrativo Protegido'}
              </p>
            </div>
          </div>

          <div className="p-3 rounded-lg border border-cyan-500/25 bg-cyan-950/20 text-xs text-cyan-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {needsSetup
                ? 'Defina a senha administrativa inicial para proteger APIs, agentes, uploads e envios SMTP. Você também pode definir ADMIN_PASSCODE em Settings > Secrets antes de publicar.'
                : 'Informe a senha administrativa para acessar o estúdio multiagente, Radar e mídia do servidor.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-300 font-medium">
                {needsSetup ? 'Nova senha administrativa (mín. 8 caracteres)' : 'Senha administrativa'}
              </span>
              <div className="relative">
                <input
                  type={showPasscode ? 'text' : 'password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Digite a senha de acesso..."
                  className="w-full h-10 pl-3 pr-10 rounded-lg bg-[#090B0F] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((prev) => !prev)}
                  aria-label={showPasscode ? 'Ocultar senha' : 'Mostrar senha'}
                  title={showPasscode ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-white cursor-pointer"
                >
                  {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            {needsSetup && (
              <label className="block space-y-1.5">
                <span className="text-xs text-slate-300 font-medium">Confirmar senha</span>
                <div className="relative">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPasscodeInput}
                    onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                    placeholder="Repita a senha administrativa..."
                    className="w-full h-10 pl-3 pr-10 rounded-lg bg-[#090B0F] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    aria-label={showPasscode ? 'Ocultar senha' : 'Mostrar senha'}
                    title={showPasscode ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
            )}

            {authError && (
              <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-950/35 text-xs text-rose-200">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full h-10 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <span>
                {authSubmitting
                  ? 'Validando...'
                  : needsSetup
                    ? 'Configurar senha e entrar'
                    : 'Entrar no estúdio'}
              </span>
            </button>
          </form>

          {!envPasscodeConfigured && !needsSetup && (
            <p className="text-[11px] text-slate-500 text-center">
              Defina <code className="text-slate-400">ADMIN_PASSCODE</code> em Settings &gt; Secrets para gerenciar a senha via variáveis de ambiente.
            </p>
          )}
        </div>
      </div>
    );
  }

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

        <div className="p-4 border-t border-white/10 text-xs text-slate-400 space-y-2">
          <div className="space-y-1">
            <p className="font-mono text-slate-300">
              FFmpeg {diagnostics?.ffmpegAvailable ? 'Pronto' : 'Ausente'}
            </p>
            <p className="font-mono text-slate-500">
              {db ? `${db.videos.length} vídeos · ${db.cuts.length} cortes` : 'Carregando...'}
            </p>
          </div>
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Encerrar sessão</span>
          </button>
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
            <div className="p-3 border-t border-white/10 space-y-2">
              <PWAInstallButton />
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Encerrar sessão</span>
              </button>
            </div>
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

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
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
          </div>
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
                  onDatabaseUpdate={(nextDb) => setDb(nextDb)}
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

              {view === 'compliance' && (
                <ComplianceAuditPanel
                  db={db}
                  onNavigate={navigateTo}
                  onDatabaseRefresh={loadState}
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

              {view === 'gallery' && (
                <CutsGallery
                  db={db}
                  diagnostics={diagnostics}
                  onDatabaseUpdate={(nextDb) => setDb(nextDb)}
                  onDatabaseRefresh={loadState}
                  onOpenInEditor={(cutId) => {
                    setSelectedCutId(cutId);
                    navigateTo('editor');
                  }}
                  onNavigate={navigateTo}
                />
              )}

              {view === 'history' && (
                <ProductionHistory
                  db={db}
                  diagnostics={diagnostics}
                  onDatabaseRefresh={loadState}
                  onDatabaseUpdate={(nextDb) => setDb(nextDb)}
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

              {view === 'voicestudio' && (
                <VoiceStudioPanel db={db} />
              )}

              {view === 'thumbnail' && (
                <ThumbnailGenerator db={db} />
              )}
            </>
          )}
        </main>
      </div>
      <OfflineIndicator />
    </div>
  );
}
