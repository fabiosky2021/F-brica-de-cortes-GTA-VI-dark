import { storage } from './storage.ts';
import type { AgentProfile } from '../src/types.ts';

export interface StudioClockSnapshot {
  isoTimestamp: string;
  timeZone: string;
  dateKey: string;
  dateLabelPtBr: string;
  timeLabelPtBr: string;
  weekdayPtBr: string;
  periodOfDay: 'madrugada' | 'manhã' | 'tarde' | 'noite';
}

export interface DailyEventEntry {
  timestamp: string;
  timePtBr: string;
  category: 'agent_log' | 'video_upload' | 'cut_render' | 'publication' | 'agent_memory';
  actor: string;
  summary: string;
  status: string;
}

export interface DailyVirtualMemoryReport {
  authorized: boolean;
  clock: StudioClockSnapshot;
  message?: string;
  summaryPtBr: string;
  todayEvents: DailyEventEntry[];
  todayHighlights: {
    bestRadarSources: Array<{
      id: string;
      title: string;
      channel: string;
      isLive: boolean;
      rightsAuditStatus: string;
      mediaAccessStatus?: string;
      url: string;
    }>;
    bestAnalysisMoments: Array<{
      videoTitle: string;
      title: string;
      tensionScore: number;
      relevanceScore: number;
      suggestedHook: string;
    }>;
    readyCuts: Array<{
      id: string;
      title: string;
      status: string;
      durationSec: number;
      tensionScore?: number;
      monetizationStatus?: string;
    }>;
    pendingUpgrades: Array<{
      agentId: string;
      proposedVersion: string;
      rationale: string;
      sandboxPassed: boolean | null;
    }>;
  };
  agentsMemory: Array<{
    id: string;
    name: string;
    role: string;
    version: string;
    status: string;
    tasksCompleted: number;
    tasksFailed: number;
    recentMemories: Array<{ timestamp: string; summary: string }>;
  }>;
}

export function resolveValidTimezone(candidate?: string | null): string {
  const tz = typeof candidate === 'string' && candidate.trim() ? candidate.trim() : 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return 'America/Sao_Paulo';
  }
}

export function getStudioClockSnapshot(
  preferredTimezone?: string | null,
  now: Date = new Date()
): StudioClockSnapshot {
  const timeZone = resolveValidTimezone(
    preferredTimezone ?? storage.getState().settings.studioTimezone
  );

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hourRaw = Number(getPart('hour')) % 24;
  const hourStr = String(hourRaw).padStart(2, '0');
  const minuteStr = getPart('minute');
  const secondStr = getPart('second');

  const dateKey = `${year}-${month}-${day}`;
  const timeLabelPtBr = `${hourStr}:${minuteStr}:${secondStr}`;

  const dateLabelPtBr = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  const weekdayPtBr = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    weekday: 'long',
  }).format(now);

  const periodOfDay: StudioClockSnapshot['periodOfDay'] =
    hourRaw < 6
      ? 'madrugada'
      : hourRaw < 12
        ? 'manhã'
        : hourRaw < 18
          ? 'tarde'
          : 'noite';

  return {
    isoTimestamp: now.toISOString(),
    timeZone,
    dateKey,
    dateLabelPtBr,
    timeLabelPtBr,
    weekdayPtBr,
    periodOfDay,
  };
}

function getDateKeyForIso(iso: string, timeZone: string): string | null {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(parsed);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return y && m && d ? `${y}-${m}-${d}` : null;
}

function formatTimeForIso(iso: string, timeZone: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '--:--';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(parsed);
}

export function isVirtualMemoryAuthorized(): boolean {
  return storage.getState().settings.virtualMemoryAuthorized !== false;
}

export function resolveAgentByIdentifier(rawQuery?: string | null): AgentProfile | undefined {
  const db = storage.getState();
  const q = (rawQuery || '').trim().toUpperCase();
  if (!q) return storage.getAgent('HERMES') ?? db.agents[0];

  const exact = db.agents.find((a) => a.id.toUpperCase() === q || a.name.toUpperCase() === q);
  if (exact) return exact;

  const fuzzy = db.agents.find(
    (a) =>
      q.includes(a.id.toUpperCase()) ||
      a.id.toUpperCase().includes(q) ||
      a.role.toUpperCase().includes(q)
  );
  return fuzzy ?? db.agents[0];
}

export function buildDailyVirtualMemoryReport(now: Date = new Date()): DailyVirtualMemoryReport {
  const db = storage.getState();
  const clock = getStudioClockSnapshot(db.settings.studioTimezone, now);
  const authorized = isVirtualMemoryAuthorized();

  if (!authorized) {
    return {
      authorized: false,
      clock,
      message:
        'A memória virtual do estúdio está bloqueada no momento. Autorize o acesso no botão "Autorizar Memória Virtual" no painel Hermes ou em Configurações para consultar eventos do dia, destaques de hoje e refinar agentes.',
      summaryPtBr: `Agora são ${clock.timeLabelPtBr} de ${clock.dateLabelPtBr} (${clock.timeZone}), mas a memória virtual está desautorizada para leitura de eventos e agentes.`,
      todayEvents: [],
      todayHighlights: {
        bestRadarSources: [],
        bestAnalysisMoments: [],
        readyCuts: [],
        pendingUpgrades: [],
      },
      agentsMemory: [],
    };
  }

  const todayEvents: DailyEventEntry[] = [];

  for (const log of db.agentLogs) {
    if (getDateKeyForIso(log.timestamp, clock.timeZone) === clock.dateKey) {
      todayEvents.push({
        timestamp: log.timestamp,
        timePtBr: formatTimeForIso(log.timestamp, clock.timeZone),
        category: 'agent_log',
        actor: `${log.fromAgent} → ${log.toAgent}`,
        summary: `[${log.action}] ${log.payloadSummary}`,
        status: log.status,
      });
    }
  }

  for (const video of db.videos) {
    if (getDateKeyForIso(video.uploadedAt, clock.timeZone) === clock.dateKey) {
      todayEvents.push({
        timestamp: video.uploadedAt,
        timePtBr: formatTimeForIso(video.uploadedAt, clock.timeZone),
        category: 'video_upload',
        actor: 'OPERADOR',
        summary: `Upload autorizado: ${video.originalName} (${Math.round(video.durationSec)}s)`,
        status: video.status,
      });
    }
  }

  for (const cut of db.cuts) {
    if (getDateKeyForIso(cut.createdAt, clock.timeZone) === clock.dateKey) {
      todayEvents.push({
        timestamp: cut.createdAt,
        timePtBr: formatTimeForIso(cut.createdAt, clock.timeZone),
        category: 'cut_render',
        actor: 'EDITOR/REVISOR',
        summary: `Corte 9:16 "${cut.title}" (${cut.durationSec}s)`,
        status: cut.status,
      });
    }
  }

  for (const pub of db.publicationQueue) {
    const refTs = pub.updatedAt || pub.createdAt;
    if (getDateKeyForIso(refTs, clock.timeZone) === clock.dateKey) {
      todayEvents.push({
        timestamp: refTs,
        timePtBr: formatTimeForIso(refTs, clock.timeZone),
        category: 'publication',
        actor: 'FILA_SHORTS',
        summary: `Short na fila de publicação: ${pub.title}`,
        status: pub.status,
      });
    }
  }

  for (const ag of db.agents) {
    for (const mem of ag.workingMemory.slice(0, 5)) {
      if (getDateKeyForIso(mem.timestamp, clock.timeZone) === clock.dateKey) {
        todayEvents.push({
          timestamp: mem.timestamp,
          timePtBr: formatTimeForIso(mem.timestamp, clock.timeZone),
          category: 'agent_memory',
          actor: ag.name,
          summary: mem.summary,
          status: 'ok',
        });
      }
    }
  }

  todayEvents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  const cappedEvents = todayEvents.slice(0, 30);

  // Best opportunities / "o que tem de bom hoje"
  const bestRadarSources = [...db.radarResults]
    .filter((r) => r.rightsAuditStatus !== 'rejected')
    .sort((a, b) => {
      const aScore =
        (a.rightsAuditStatus === 'rights_verified' ? 40 : 0) +
        (a.mediaAccessStatus === 'verified_open_license_downloadable' ? 25 : 0) +
        (a.isLive ? 20 : 0) +
        (a.isLongBroadcast ? 10 : 0);
      const bScore =
        (b.rightsAuditStatus === 'rights_verified' ? 40 : 0) +
        (b.mediaAccessStatus === 'verified_open_license_downloadable' ? 25 : 0) +
        (b.isLive ? 20 : 0) +
        (b.isLongBroadcast ? 10 : 0);
      return bScore - aScore;
    })
    .slice(0, 5)
    .map((r) => ({
      id: r.id,
      title: r.title,
      channel: r.channelTitle,
      isLive: r.isLive,
      rightsAuditStatus: r.rightsAuditStatus,
      mediaAccessStatus: r.mediaAccessStatus,
      url: r.url,
    }));

  const bestAnalysisMoments = db.analyses
    .flatMap((an) => {
      const vidName = db.videos.find((v) => v.id === an.videoId)?.originalName || an.videoId;
      return an.events.map((ev) => ({
        videoTitle: vidName,
        title: ev.title,
        tensionScore: ev.tensionScore ?? 70,
        relevanceScore: ev.relevanceScore ?? 70,
        suggestedHook: ev.suggestedHook,
      }));
    })
    .sort((a, b) => b.tensionScore + b.relevanceScore - (a.tensionScore + a.relevanceScore))
    .slice(0, 5);

  const readyCuts = db.cuts
    .filter((c) => c.status === 'approved' || c.status === 'review')
    .slice(0, 5)
    .map((c) => ({
      id: c.id,
      title: c.title,
      status: c.status,
      durationSec: c.durationSec,
      tensionScore: c.tensionScore,
      monetizationStatus: c.monetizationReport?.status,
    }));

  const pendingUpgrades = db.agents
    .filter((ag) => Boolean(ag.stagingUpgrade))
    .map((ag) => ({
      agentId: ag.id,
      proposedVersion: ag.stagingUpgrade!.proposedVersion,
      rationale: ag.stagingUpgrade!.rationale,
      sandboxPassed: ag.stagingUpgrade!.testResult
        ? Boolean(ag.stagingUpgrade!.testResult.passed)
        : null,
    }));

  const agentsMemory = db.agents.map((ag) => ({
    id: ag.id,
    name: ag.name,
    role: ag.role,
    version: ag.version,
    status: ag.status,
    tasksCompleted: ag.metrics.tasksCompleted,
    tasksFailed: ag.metrics.tasksFailed,
    recentMemories: ag.workingMemory.slice(0, 3).map((m) => ({
      timestamp: m.timestamp,
      summary: m.summary,
    })),
  }));

  const summaryParts = [
    `Hoje é ${clock.dateLabelPtBr}, ${clock.timeLabelPtBr} (${clock.timeZone}).`,
    `Eventos registrados hoje no estúdio: ${cappedEvents.length}.`,
    `Fontes úteis no Radar: ${bestRadarSources.length} (${bestRadarSources.filter((s) => s.isLive).length} ao vivo).`,
    `Cortes 9:16 prontos/em revisão: ${readyCuts.length}.`,
  ];
  if (pendingUpgrades.length > 0) {
    summaryParts.push(`Melhorias de agentes em staging: ${pendingUpgrades.length}.`);
  }

  return {
    authorized: true,
    clock,
    summaryPtBr: summaryParts.join(' '),
    todayEvents: cappedEvents,
    todayHighlights: {
      bestRadarSources,
      bestAnalysisMoments,
      readyCuts,
      pendingUpgrades,
    },
    agentsMemory,
  };
}
