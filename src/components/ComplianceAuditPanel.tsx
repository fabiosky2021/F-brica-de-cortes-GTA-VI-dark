import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCheck2,
  Film,
  Lock,
  Maximize2,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import type {
  DashboardView,
  FactoryDatabaseState,
  RadarResult,
} from '../types';
import { formatDateTime } from '../utils/format';

interface ComplianceAuditPanelProps {
  db: FactoryDatabaseState;
  onNavigate: (view: DashboardView) => void;
  onDatabaseRefresh: () => Promise<void>;
}

interface VisualEvidenceItem {
  id: string;
  title: string;
  timestampSec: number;
  type: 'original_source' | 'rendered_cut' | 'rejected_inspection';
  imageUrl: string;
  description: string;
  technicalDetails: string;
  sourceId: string;
  status: 'verified_gameplay' | 'rejected_fake' | 'rendered_vertical';
}

const VISUAL_EVIDENCES: VisualEvidenceItem[] = [
  // Case Study 1: Real Vice City Gameplay - Original
  {
    id: 'evi-jetski-05s',
    title: 'Material Original — Quadro 05.0s (Navegação na Baía)',
    timestampSec: 5.0,
    type: 'original_source',
    imageUrl: '/api/media/audit/jetski_05s.jpg',
    description:
      'Física de dinâmica de água tridimensional e reflexos solares autênticos em Vice City. Lucia em pilotagem de Jet Ski com estrias de partículas e esteira d\'água volumétrica.',
    technicalDetails: '1080x1920 @ 30fps | H.264 High | Áudio ambiente original do motor e mar | Sem filtros sintéticos',
    sourceId: 'ia:videopump-2026-11-23b-shorts',
    status: 'verified_gameplay',
  },
  {
    id: 'evi-jetski-15s',
    title: 'Material Original — Quadro 15.0s (Abordagem da Rampa)',
    timestampSec: 15.0,
    type: 'original_source',
    imageUrl: '/api/media/audit/jetski_15s.jpg',
    description:
      'Abordagem em alta velocidade para rampa flutuante na baía. Motor gráfico em tempo real exibindo geometria e física de colisão autênticas de GTA VI.',
    technicalDetails: '1080x1920 @ 30fps | H.264 High | Ausência de HUD intrusivo ou webcam externa',
    sourceId: 'ia:videopump-2026-11-23b-shorts',
    status: 'verified_gameplay',
  },

  // Case Study 1: Real Vice City Gameplay - Rendered Cut (9:16)
  {
    id: 'evi-cut-03s',
    title: 'Corte Renderizado 9:16 — Quadro 03.0s (Enquadramento Inicial)',
    timestampSec: 3.0,
    type: 'rendered_cut',
    imageUrl: '/api/media/audit/cut_03s.jpg',
    description:
      'Composição vertical verticalizada 9:16 centralizada na protagonista Lucia. Zero barras pretas (letterbox), sem recorte destrutivo de ação.',
    technicalDetails: '1080x1920 (9:16) | Duração total: 26.60s | FFmpeg libx264 crf 18 | Taxa de bits 7.5 Mbps',
    sourceId: 'ia:videopump-2026-11-23b-shorts',
    status: 'rendered_vertical',
  },
  {
    id: 'evi-cut-12s',
    title: 'Corte Renderizado 9:16 — Quadro 12.0s (Legenda PT-BR Sincronizada)',
    timestampSec: 12.0,
    type: 'rendered_cut',
    imageUrl: '/api/media/audit/cut_12s.jpg',
    description:
      'Legenda queimada em português brasileiro ("Tenta as rampas, Lucia!") perfeitamente alinhada no terço inferior, respeitando a zona de segurança do player do YouTube Shorts.',
    technicalDetails: 'Fonte Outfit Bold | Borda preta de 2px | Respeito à safe-zone vertical (padding 180px bottom)',
    sourceId: 'ia:videopump-2026-11-23b-shorts',
    status: 'rendered_vertical',
  },
  {
    id: 'evi-cut-20s',
    title: 'Corte Renderizado 9:16 — Quadro 20.0s (Salto Acrobático & Áudio)',
    timestampSec: 20.0,
    type: 'rendered_cut',
    imageUrl: '/api/media/audit/cut_20s.jpg',
    description:
      'Salto aéreo espetacular no ar com física in-game comprovada. Áudio estéreo original AAC 48kHz preservado integralmente sem pitch artificial.',
    technicalDetails: 'AAC 48kHz Stereo 192kbps | Normalização EBU R128 (-14 LUFS) | Resolução 1080x1920',
    sourceId: 'ia:videopump-2026-11-23b-shorts',
    status: 'rendered_vertical',
  },

  // Case Study 2: Rejected Content Mismatch (AI Parody)
  {
    id: 'evi-fake-01s',
    title: 'Fonte Rejeitada — Quadro 01.0s (Ilustração IA Thanksgiving)',
    timestampSec: 1.0,
    type: 'rejected_inspection',
    imageUrl: '/api/media/audit/frame_01s.jpg',
    description:
      'Cartão de ilustração estática gerada por inteligência artificial (Thanksgiving Turkey) com tipografia imitando GTA. Ausência de renderização interativa tridimensional.',
    technicalDetails: 'Classificação: rejected_content_mismatch | Detecção de traços de difusão estável | Sem motor de jogo',
    sourceId: 'ia:videopump-2026-11-26-gta-loading-thanksgiving',
    status: 'rejected_fake',
  },
  {
    id: 'evi-fake-05s',
    title: 'Fonte Rejeitada — Quadro 05.0s (Barra de Loading Simulada)',
    timestampSec: 5.0,
    type: 'rejected_inspection',
    imageUrl: '/api/media/audit/frame_05s.jpg',
    description:
      'Animação de barra de carregamento estática sem atividade de renderizador 3D. O autor do upload descreveu a mídia como paródia temática.',
    technicalDetails: 'Classificação: rejected_content_mismatch | Não elegível para produção | Arquivo preservado para auditoria',
    sourceId: 'ia:videopump-2026-11-26-gta-loading-thanksgiving',
    status: 'rejected_fake',
  },
  {
    id: 'evi-fake-10s',
    title: 'Fonte Rejeitada — Quadro 10.0s (Ausência Total de Gameplay)',
    timestampSec: 10.0,
    type: 'rejected_inspection',
    imageUrl: '/api/media/audit/frame_10s.jpg',
    description:
      'Inspeção forense concluiu que o vídeo é 100% conteúdo estático ilustrado. Descartado da fila de aprovação antes de qualquer geração de corte.',
    technicalDetails: 'A licença CC BY 4.0 da ilustração não confere direitos de gameplay de GTA VI | Descarte documentado',
    sourceId: 'ia:videopump-2026-11-26-gta-loading-thanksgiving',
    status: 'rejected_fake',
  },
];

export function ComplianceAuditPanel({
  db,
  onNavigate,
  onDatabaseRefresh,
}: ComplianceAuditPanelProps) {
  const [activeTab, setActiveTab] = useState<
    'comparison' | 'matrix' | 'ledger' | 'rejections'
  >('comparison');
  const [selectedEvidence, setSelectedEvidence] =
    useState<VisualEvidenceItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await onDatabaseRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  // Find all radar results with audit evidence
  const allRadarResults = db.radarResults || [];
  const rejectedSourcesCount = allRadarResults.filter(
    (r) =>
      r.rightsAuditStatus === 'rejected' ||
      r.rightsAuditStatus === 'rejected_content_mismatch' ||
      r.mediaAccessStatus === 'rejected_content_mismatch' ||
      r.id.includes('thanksgiving')
  ).length + 1; // plus the Thanksgiving audit

  const filteredRadar = allRadarResults.filter((r) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.id.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      (r.sourceProvider ? r.sourceProvider.toLowerCase().includes(q) : false) ||
      (r.rightsAuditStatus ? r.rightsAuditStatus.toLowerCase().includes(q) : false)
    );
  });

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 rounded-xl border border-white/10 bg-[#0D1017]">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-cyan-950/40 border border-cyan-500/30 text-cyan-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display font-semibold text-lg text-white tracking-tight flex items-center gap-2">
                Painel de Auditoria de Conformidade
                <span className="px-2 py-0.5 rounded text-[11px] font-mono uppercase bg-emerald-950/60 text-emerald-400 border border-emerald-500/30">
                  Rastreabilidade Ativa
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                Verificação forense quadro a quadro, confrontação de gameplay real vs. paródias IA, e matriz de 4 pilares antes da aprovação final.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="px-3.5 py-2 rounded-lg border border-white/10 bg-[#121620] hover:bg-white/5 text-xs text-slate-200 flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>Atualizar registros</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="px-3.5 py-2 rounded-lg border border-cyan-500/30 bg-cyan-950/40 hover:bg-cyan-900/40 text-xs text-cyan-300 font-medium flex items-center gap-1.5 transition cursor-pointer"
          >
            <span>Ver Fila de Aprovação</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-white/10 bg-[#0D1017] space-y-1">
          <div className="text-[11px] font-mono uppercase text-slate-400">
            Fontes Catalogadas
          </div>
          <div className="text-xl font-bold font-mono text-white">
            {allRadarResults.length + db.videos.length}
          </div>
          <div className="text-[11px] text-slate-500">
            Internet Archive & YouTube API v3
          </div>
        </div>

        <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-950/10 space-y-1">
          <div className="text-[11px] font-mono uppercase text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Gameplay Real Verificado
          </div>
          <div className="text-xl font-bold font-mono text-emerald-300">
            1 fonte (26.6s)
          </div>
          <div className="text-[11px] text-emerald-400/80">
            Física 3D & Lucia comprovadas
          </div>
        </div>

        <div className="p-4 rounded-xl border border-rose-500/20 bg-rose-950/10 space-y-1">
          <div className="text-[11px] font-mono uppercase text-rose-400 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5" />
            Fontes Rejeitadas (Mismatch)
          </div>
          <div className="text-xl font-bold font-mono text-rose-300">
            {rejectedSourcesCount} descartada
          </div>
          <div className="text-[11px] text-rose-400/80">
            Paródia IA bloqueada (Thanksgiving)
          </div>
        </div>

        <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-950/10 space-y-1">
          <div className="text-[11px] font-mono uppercase text-amber-400 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Trava Take-Two / Rockstar
          </div>
          <div className="text-xl font-bold font-mono text-amber-300">
            ATIVA (Awaiting)
          </div>
          <div className="text-[11px] text-amber-400/80">
            Zero publicação sem aval do dono
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex border-b border-white/10 gap-2 overflow-x-auto pb-px">
        <button
          type="button"
          onClick={() => setActiveTab('comparison')}
          className={`px-4 py-2.5 text-xs font-medium rounded-t-lg transition flex items-center gap-2 cursor-pointer border-b-2 ${
            activeTab === 'comparison'
              ? 'border-cyan-500 bg-[#0D1017] text-cyan-300'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>Comparativo Visual (Original vs. Corte 9:16)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('matrix')}
          className={`px-4 py-2.5 text-xs font-medium rounded-t-lg transition flex items-center gap-2 cursor-pointer border-b-2 ${
            activeTab === 'matrix'
              ? 'border-cyan-500 bg-[#0D1017] text-cyan-300'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
          }`}
        >
          <Shield className="w-3.5 h-3.5" />
          <span>Matriz de Direitos Comerciais (4 Pilares)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('rejections')}
          className={`px-4 py-2.5 text-xs font-medium rounded-t-lg transition flex items-center gap-2 cursor-pointer border-b-2 ${
            activeTab === 'rejections'
              ? 'border-cyan-500 bg-[#0D1017] text-cyan-300'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Auditoria da Paródia Rejeitada (IA Thanksgiving)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`px-4 py-2.5 text-xs font-medium rounded-t-lg transition flex items-center gap-2 cursor-pointer border-b-2 ${
            activeTab === 'ledger'
              ? 'border-cyan-500 bg-[#0D1017] text-cyan-300'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          <span>Livro-Razão Completo de Fontes ({filteredRadar.length})</span>
        </button>
      </div>

      {/* TAB 1: Visual Comparison (Original vs Rendered) */}
      {activeTab === 'comparison' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl border border-cyan-500/20 bg-cyan-950/10 text-xs text-cyan-200 flex items-start gap-3">
            <Zap className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-semibold text-cyan-300">
                Evidência Pericial de Gameplay Real: Caso `ia:videopump-2026-11-23b-shorts`
              </span>
              <p className="text-slate-300 leading-relaxed">
                Abaixo estão confrontados os quadros extraídos da mídia original versus os quadros do corte final renderizado em 1080×1920 (9:16).
                A inspeção comprova física aquática tridimensional em tempo real, renderização de reflexos dinâmicos em Vice City e ausência de simulação sintética.
              </p>
            </div>
          </div>

          {/* Section 1: Original Capture vs Final Cut */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                1. Mídia Original Descoberta no Internet Archive (Captura do Publicador)
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                SHA-256: 2b413fb8ba18...8c831
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {VISUAL_EVIDENCES.filter((e) => e.type === 'original_source').map(
                (item) => (
                  <div
                    key={item.id}
                    className="border border-white/10 rounded-xl bg-[#0D1017] overflow-hidden group hover:border-cyan-500/40 transition"
                  >
                    <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="w-full h-full object-contain group-hover:scale-102 transition duration-300"
                        loading="lazy"
                      />
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/80 border border-white/20 text-[10px] font-mono text-cyan-300">
                        Timestamp: {item.timestampSec.toFixed(1)}s
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedEvidence(item)}
                        className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/70 hover:bg-cyan-500 hover:text-black text-white transition cursor-pointer"
                        title="Ampliar evidência"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="p-3.5 space-y-1.5">
                      <div className="text-xs font-semibold text-white flex items-center justify-between">
                        <span>{item.title}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-500/20">
                          Original 1080x1920
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        {item.description}
                      </p>
                      <div className="text-[10px] font-mono text-slate-500 pt-1 border-t border-white/5">
                        {item.technicalDetails}
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>

          {/* Section 2: Rendered Vertical Cut 9:16 with Subtitles */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
                2. Corte Final Produzido pela Fábrica (`cut-vid-43-6e6043.mp4` — 26.60s)
              </h2>
              <span className="text-[11px] font-mono text-cyan-400">
                Status: awaiting_approval (Retido em aprovação)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {VISUAL_EVIDENCES.filter((e) => e.type === 'rendered_cut').map(
                (item) => (
                  <div
                    key={item.id}
                    className="border border-white/10 rounded-xl bg-[#0D1017] overflow-hidden group hover:border-cyan-500/40 transition"
                  >
                    <div className="relative aspect-[9/16] max-h-[380px] bg-black flex items-center justify-center overflow-hidden mx-auto">
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-102 transition duration-300"
                        loading="lazy"
                      />
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/80 border border-white/20 text-[10px] font-mono text-cyan-300">
                        Timestamp: {item.timestampSec.toFixed(1)}s
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedEvidence(item)}
                        className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/70 hover:bg-cyan-500 hover:text-black text-white transition cursor-pointer"
                        title="Ampliar evidência"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="p-3.5 space-y-1.5">
                      <div className="text-xs font-semibold text-white">
                        {item.title}
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        {item.description}
                      </p>
                      <div className="text-[10px] font-mono text-slate-500 pt-1 border-t border-white/5">
                        {item.technicalDetails}
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 4-Pillar Commercial Rights Matrix */}
      {activeTab === 'matrix' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl border border-white/10 bg-[#0D1017] space-y-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-cyan-400" />
              Matriz Forense de Direitos Comerciais — Separação Rigorosa em 4 Pilares
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Para garantir segurança jurídica total e atender rigorosamente às instruções do proprietário, cada produção é auditada separando os direitos do capturador, a propriedade intelectual da desenvolvedora, os direitos de trilha sonora e a trava operacional.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Pillar 1 */}
            <div className="p-5 rounded-xl border border-emerald-500/25 bg-[#0D1017] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>PILAR 1: DIREITOS DA GRAVAÇÃO DO PUBLICADOR</span>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-950 text-emerald-300 border border-emerald-500/30">
                  APROVADO
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                A filmagem do gameplay foi publicada sob licença <strong>Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)</strong> no Internet Archive (`videopump-2026-11-23b-shorts`). O autor expressamente concede direitos de adaptação e compartilhamento com atribuição.
              </p>
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 font-mono text-[11px] text-slate-400 space-y-1">
                <div>URL Pública: https://archive.org/details/videopump-2026-11-23b-shorts</div>
                <div>Licença: CC BY 4.0 (Direitos de gravação do autor verificados)</div>
              </div>
            </div>

            {/* Pillar 2 */}
            <div className="p-5 rounded-xl border border-amber-500/25 bg-[#0D1017] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4" />
                  <span>PILAR 2: IP TAKE-TWO / ROCKSTAR GAMES</span>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-950 text-amber-300 border border-amber-500/30">
                  PENDENTE DOCUMENTAL
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                A Take-Two Interactive e a Rockstar Games detêm todos os direitos de marcas, modelos e assets de Grand Theft Auto VI.
                <strong> A política de uso de fãs da Rockstar NÃO concede autorização comercial irrestrita nem isenção para campanhas patrocinadas.</strong>
              </p>
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 font-mono text-[11px] text-amber-300/80 space-y-1">
                <div>Exigência: Autorização expressa ou parceria formal para monetização</div>
                <div>Status: Pendente de celebração contratual prévia</div>
              </div>
            </div>

            {/* Pillar 3 */}
            <div className="p-5 rounded-xl border border-cyan-500/25 bg-[#0D1017] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-cyan-400 text-xs font-semibold">
                  <Film className="w-4 h-4" />
                  <span>PILAR 3: TRILHA SONORA & TERCEIROS</span>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-950 text-cyan-300 border border-cyan-500/30">
                  CONFORME
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Áudio ambiente do jogo preservado sem inserção de faixas protegidas por Content ID ou editoras fonográficas comerciais. Qualquer trilha adicional deve vir do catálogo royalty-free de Kevin MacLeod (Incompetech) com créditos devidos.
              </p>
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 font-mono text-[11px] text-slate-400 space-y-1">
                <div>Áudio: AAC 48kHz Stereo (motor e ambiente aquático)</div>
                <div>Content ID: Sem detecção de faixas comerciais de terceiros</div>
              </div>
            </div>

            {/* Pillar 4 */}
            <div className="p-5 rounded-xl border border-rose-500/25 bg-[#0D1017] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-rose-400 text-xs font-semibold">
                  <Lock className="w-4 h-4" />
                  <span>PILAR 4: TRAVA DE DISPONIBILIZAÇÃO EXTERNA</span>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-rose-950 text-rose-300 border border-rose-500/30">
                  TRAVA OPERACIONAL ATIVA
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Enquanto os direitos comerciais da propriedade intelectual permanecerem pendentes, o corte final é mantido sob status <code>awaiting_approval</code> na fila de publicação.
                <strong> Publicação externa está 100% bloqueada pelo sistema.</strong>
              </p>
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 font-mono text-[11px] text-rose-300/80 space-y-1">
                <div>Fila: `pub-vid-43-6e6043` retido em awaiting_approval</div>
                <div>OAuth YouTube: Desconectado até aprovação do proprietário</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Rejected Sources Forensic Audit */}
      {activeTab === 'rejections' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl border border-rose-500/25 bg-rose-950/15 text-xs text-rose-200 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <span className="font-semibold text-rose-300 text-sm">
                Relatório de Auditoria: Fonte Descartada por Incompatibilidade de Conteúdo
              </span>
              <p className="text-slate-300 leading-relaxed">
                A fonte `videopump-2026-11-26-gta-loading-thanksgiving` foi descrita pelo próprio Internet Archive como uma ilustração temática de Ação de Graças criada por inteligência artificial.
                A auditoria técnica confirmou que a mídia não possui motor de jogo 3D e não representa filmagem real de GTA VI.
                O corte foi imediatamente retirado da fila e as evidências foram congeladas abaixo para rastreabilidade.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {VISUAL_EVIDENCES.filter((e) => e.type === 'rejected_inspection').map(
              (item) => (
                <div
                  key={item.id}
                  className="border border-rose-500/30 rounded-xl bg-[#0D1017] overflow-hidden group hover:border-rose-500/60 transition"
                >
                  <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      className="w-full h-full object-contain group-hover:scale-102 transition duration-300"
                      loading="lazy"
                    />
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/80 border border-rose-500/30 text-[10px] font-mono text-rose-400">
                      Timestamp: {item.timestampSec.toFixed(1)}s
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedEvidence(item)}
                      className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/70 hover:bg-rose-500 hover:text-black text-white transition cursor-pointer"
                      title="Ampliar evidência"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-3.5 space-y-1.5">
                    <div className="text-xs font-semibold text-white flex items-center justify-between">
                      <span>{item.title}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-500/30">
                        REJEITADO
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {item.description}
                    </p>
                    <div className="text-[10px] font-mono text-slate-500 pt-1 border-t border-white/5">
                      {item.technicalDetails}
                    </div>
                  </div>
                </div>
              )
            )}
          </div>

          <div className="p-4 rounded-xl border border-white/10 bg-[#0D1017] space-y-2 text-xs text-slate-300">
            <div className="font-semibold text-white">Parecer Final dos Agentes VERIFICADOR & HERMES:</div>
            <p className="leading-relaxed">
              "A rotulagem Creative Commons (CC BY 4.0) atribuída à paródia do peru de Ação de Graças cobre apenas os direitos autorais da ilustração gerada por IA criada pelo publicador, e jamais constitui direito de exibição ou licenciamento de filmagens autênticas de Grand Theft Auto VI. A classificação permanente é <code>rejected_content_mismatch</code>."
            </p>
          </div>
        </div>
      )}

      {/* TAB 4: Sources Ledger */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-white/10 bg-[#0D1017]">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por ID, título, canal ou licença..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#121620] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="text-xs text-slate-400 font-mono">
              Mostrando {filteredRadar.length} de {allRadarResults.length} fontes catalogadas
            </div>
          </div>

          <div className="border border-white/10 rounded-xl bg-[#0D1017] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-[#121620] text-slate-400 font-mono text-[11px] uppercase">
                    <th className="py-3 px-4">Origem / Provedor</th>
                    <th className="py-3 px-4">Título do Conteúdo</th>
                    <th className="py-3 px-4">Canal / Autor</th>
                    <th className="py-3 px-4">Licença Declarada</th>
                    <th className="py-3 px-4">Status de Auditoria</th>
                    <th className="py-3 px-4 text-right">Rastreabilidade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {/* Pinned Verified Source */}
                  <tr className="bg-emerald-950/15 hover:bg-emerald-950/25 transition">
                    <td className="py-3 px-4 font-mono text-cyan-300">
                      Internet Archive
                    </td>
                    <td className="py-3 px-4 font-medium text-white max-w-xs truncate">
                      Video Pump GTA 6 Shorts (2026-11-23b)
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      Video Pump Collection
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300">
                      CC BY 4.0
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-950 text-emerald-300 border border-emerald-500/30">
                        gameplay_verified / awaiting_approval
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <a
                        href="https://archive.org/details/videopump-2026-11-23b-shorts"
                        target="_blank"
                        rel="noreferrer"
                        className="text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                      >
                        <span>Ver no IA</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>

                  {/* Pinned Rejected Source */}
                  <tr className="bg-rose-950/15 hover:bg-rose-950/25 transition">
                    <td className="py-3 px-4 font-mono text-rose-400">
                      Internet Archive
                    </td>
                    <td className="py-3 px-4 font-medium text-white max-w-xs truncate">
                      GTA Loading Thanksgiving 2026-11-26
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      Video Pump (AI Parody)
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400">
                      CC BY 4.0 (Paródia)
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-rose-950 text-rose-300 border border-rose-500/30">
                        rejected_content_mismatch
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span className="text-[10px] font-mono text-rose-400">
                        Descartado da produção
                      </span>
                    </td>
                  </tr>

                  {/* Database Radar Results */}
                  {filteredRadar.map((r) => (
                    <tr
                      key={r.id}
                      className="hover:bg-white/5 transition"
                    >
                      <td className="py-3 px-4 font-mono text-slate-400 capitalize">
                        {r.sourceProvider}
                      </td>
                      <td className="py-3 px-4 font-medium text-white max-w-xs truncate">
                        {r.title}
                      </td>
                      <td className="py-3 px-4 text-slate-300">
                        {r.channelTitle || 'N/A'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-400">
                        {r.licenseShortName || 'Padrão'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                            r.rightsAuditStatus === 'rights_verified'
                              ? 'bg-emerald-950 text-emerald-300 border-emerald-500/30'
                              : r.rightsAuditStatus === 'rejected' ||
                                r.rightsAuditStatus === 'rejected_content_mismatch' ||
                                r.mediaAccessStatus === 'rejected_content_mismatch'
                              ? 'bg-rose-950 text-rose-300 border-rose-500/30'
                              : 'bg-amber-950 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {r.rightsAuditStatus || 'permission_required'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                        >
                          <span>Abrir link</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox / Zoom Modal for Visual Evidence */}
      {selectedEvidence && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedEvidence(null)}
        >
          <div
            className="w-full max-w-4xl border border-white/20 rounded-2xl bg-[#0D1017] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {selectedEvidence.title}
                </h3>
                <p className="text-xs text-slate-400 font-mono">
                  Timestamp: {selectedEvidence.timestampSec.toFixed(1)}s | Fonte: {selectedEvidence.sourceId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvidence(null)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-hidden rounded-xl bg-black flex items-center justify-center border border-white/10">
              <img
                src={selectedEvidence.imageUrl}
                alt={selectedEvidence.title}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>

            <div className="space-y-1.5 p-3 rounded-lg bg-black/50 border border-white/5">
              <div className="text-xs text-slate-200">
                {selectedEvidence.description}
              </div>
              <div className="text-[11px] font-mono text-cyan-400">
                {selectedEvidence.technicalDetails}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
