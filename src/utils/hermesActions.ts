import type { DashboardView, HermesSuggestedAction } from '../types';

const VIEW_LABELS: Record<DashboardView, string> = {
  dashboard: 'Visão Geral do Estúdio',
  compliance: 'Auditoria & Fair Use',
  hermes: 'Estúdio Criativo',
  voicestudio: 'Estúdio de Voz IA',
  thumbnail: 'Gerador de Thumbnail',
  agents: 'Ver Central de Agentes',
  upload: 'Enviar Vídeo Autorizado',
  analysis: 'Central de Análise',
  editor: 'Abrir Editor 9:16',
  gallery: 'Abrir Galeria de Cortes',
  history: 'Histórico Anti-Duplicação',
  settings: 'Configurações do Estúdio',
};

const ACTION_TYPE_LABELS: Partial<Record<HermesSuggestedAction['actionType'], string>> = {
  run_autonomous_cycle: 'Executar 1 Ciclo Agora',
  search_radar: 'Buscar Fontes no Radar',
  orchestrate_all: 'Executar Fluxo Completo',
  run_pipeline: 'Produzir 3 Shorts 9:16',
  create_agent: 'Criar Novo Agente',
  check_duplicates: 'Histórico Anti-Duplicação',
  propose_upgrade: 'Refinar Agente em Sandbox',
  audit_source: 'Auditar Direitos da Fonte',
  contact_source: 'Contatar Criador',
};

const DISTINCT_FALLBACK_POOL: Array<Omit<HermesSuggestedAction, 'id'>> = [
  {
    label: 'Abrir Galeria de Cortes',
    actionType: 'navigate',
    targetView: 'gallery',
  },
  {
    label: 'Ver Central de Agentes',
    actionType: 'navigate',
    targetView: 'agents',
  },
  {
    label: 'Executar 1 Ciclo Agora',
    actionType: 'run_autonomous_cycle',
    prompt:
      'Execute 1 ciclo autônomo do Radar e verificação de direitos para GTA 6, Wolverine, Death Stranding 2, Phantom Blade Zero e Street Fighter.',
  },
  {
    label: 'Abrir Editor 9:16',
    actionType: 'navigate',
    targetView: 'editor',
  },
  {
    label: 'Enviar Vídeo Autorizado',
    actionType: 'navigate',
    targetView: 'upload',
  },
  {
    label: 'Histórico Anti-Duplicação',
    actionType: 'navigate',
    targetView: 'history',
  },
];

export function isGenericPanelLabel(rawLabel?: string | null): boolean {
  const norm = (rawLabel ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  return (
    !norm ||
    norm === 'abrir painel' ||
    norm === 'abrir o painel' ||
    norm === 'ver painel' ||
    norm === 'ir para painel' ||
    norm === 'ir para o painel' ||
    norm === 'painel' ||
    norm === 'abrir'
  );
}

function getActionSignature(action: {
  actionType: HermesSuggestedAction['actionType'];
  targetView?: DashboardView;
  videoId?: string;
  agentId?: string;
  sourceId?: string;
  prompt?: string;
}): string {
  if (action.actionType === 'navigate' && action.targetView) {
    return `navigate:${action.targetView}`;
  }
  if (action.actionType === 'send_prompt') {
    return `send_prompt:${(action.prompt || '').trim().toLowerCase()}`;
  }
  if (action.actionType === 'run_pipeline' || action.actionType === 'orchestrate_all') {
    return `${action.actionType}:${action.videoId || ''}`;
  }
  return `${action.actionType}:${action.targetView || ''}:${action.agentId || ''}:${action.sourceId || ''}`;
}

function resolveSpecificLabel(action: HermesSuggestedAction): string {
  const rawLabel = String(action.label || '').trim().slice(0, 60);
  if (!isGenericPanelLabel(rawLabel)) {
    return rawLabel;
  }
  if (action.actionType === 'navigate' && action.targetView && VIEW_LABELS[action.targetView]) {
    return VIEW_LABELS[action.targetView];
  }
  const byType = ACTION_TYPE_LABELS[action.actionType];
  if (byType) {
    return byType;
  }
  return 'Abrir Galeria de Cortes';
}

export function normalizeAndDedupeSuggestedActions(
  rawActions: HermesSuggestedAction[] | undefined | null,
  maxItems = 4
): HermesSuggestedAction[] {
  if (!Array.isArray(rawActions) || rawActions.length === 0) return [];

  const result: HermesSuggestedAction[] = [];
  const seenLabels = new Set<string>();
  const seenSignatures = new Set<string>();

  for (let i = 0; i < rawActions.length && result.length < maxItems; i++) {
    const item = rawActions[i];
    if (!item) continue;

    const resolvedLabel = resolveSpecificLabel(item);
    const labelKey = resolvedLabel.toLowerCase();
    const signature = getActionSignature(item);

    if (!seenLabels.has(labelKey) && !seenSignatures.has(signature) && !isGenericPanelLabel(resolvedLabel)) {
      seenLabels.add(labelKey);
      seenSignatures.add(signature);
      result.push({
        ...item,
        label: resolvedLabel,
      });
      continue;
    }

    // Remap duplicate / generic "Abrir painel" item to next distinct studio action
    const replacement = DISTINCT_FALLBACK_POOL.find((cand) => {
      const candLabelKey = cand.label.toLowerCase();
      const candSig = getActionSignature(cand);
      return !seenLabels.has(candLabelKey) && !seenSignatures.has(candSig);
    });

    if (replacement) {
      const repLabelKey = replacement.label.toLowerCase();
      const repSig = getActionSignature(replacement);
      seenLabels.add(repLabelKey);
      seenSignatures.add(repSig);
      result.push({
        ...replacement,
        id: item.id || `sact-dedup-${i}`,
      });
    }
  }

  return result;
}
