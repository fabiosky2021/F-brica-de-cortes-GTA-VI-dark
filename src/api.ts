import type {
  AgentProfile,
  AuditEvidence,
  AutonomousCycleReport,
  CaptionSegment,
  ContactRecord,
  CutRecord,
  FactoryDatabaseState,
  HermesMessage,
  RadarResult,
  RightsAuditStatus,
  StudioSettings,
  SystemDiagnostics,
  VideoAnalysis,
  VideoRecord,
} from './types';

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchState(): Promise<{
  db: FactoryDatabaseState;
  diagnostics: SystemDiagnostics;
}> {
  const res = await fetch('/api/state');
  return handleJson(res);
}

export function uploadGameplayVideo(
  file: File,
  authorizedByUser: boolean,
  onProgress: (pct: number) => void
): Promise<{ video: VideoRecord }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos/upload');
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || `Falha no upload (${xhr.status})`));
        }
      } catch {
        reject(new Error('Resposta inválida do servidor ao enviar vídeo.'));
      }
    };
    xhr.onerror = () => reject(new Error('Erro de rede durante o envio do vídeo.'));

    const form = new FormData();
    form.append('video', file);
    form.append('authorizedByUser', String(authorizedByUser));
    xhr.send(form);
  });
}

export async function analyzeVideo(
  videoId: string
): Promise<{ analysis: VideoAnalysis; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/videos/${videoId}/analyze`, { method: 'POST' });
  return handleJson(res);
}

export async function runVideoPipeline(
  videoId: string,
  enableNarration: boolean
): Promise<{ analysis: VideoAnalysis; cuts: CutRecord[]; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/videos/${videoId}/pipeline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enableNarration }),
  });
  return handleJson(res);
}

export async function deleteVideo(videoId: string): Promise<{ db: FactoryDatabaseState }> {
  const res = await fetch(`/api/videos/${videoId}`, { method: 'DELETE' });
  return handleJson(res);
}

export async function createCut(payload: {
  videoId: string;
  title: string;
  category: string;
  startSec: number;
  endSec: number;
  transcript?: string;
  visualSummary?: string;
  captions?: CaptionSegment[];
}): Promise<{ cut: CutRecord; db: FactoryDatabaseState }> {
  const res = await fetch('/api/cuts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function updateCut(
  cutId: string,
  patch: Partial<CutRecord>
): Promise<{ cut: CutRecord; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/cuts/${cutId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleJson(res);
}

export async function renderCut(
  cutId: string
): Promise<{ cut: CutRecord; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/cuts/${cutId}/render`, { method: 'POST' });
  return handleJson(res);
}

export async function reviewCut(
  cutId: string,
  decision: 'approved' | 'rejected',
  notes?: string
): Promise<{ cut: CutRecord; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/cuts/${cutId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, notes }),
  });
  return handleJson(res);
}

export async function deleteCut(cutId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/cuts/${cutId}`, { method: 'DELETE' });
  return handleJson(res);
}

export async function sendHermesChat(payload: {
  text: string;
  image?: File | null;
  audio?: Blob | null;
}): Promise<{ hermesReply: HermesMessage; db: FactoryDatabaseState }> {
  const form = new FormData();
  form.append('text', payload.text);
  if (payload.image) {
    form.append('image', payload.image);
  }
  if (payload.audio) {
    form.append('audio', payload.audio, 'voice-command.webm');
  }
  const res = await fetch('/api/hermes/chat', {
    method: 'POST',
    body: form,
  });
  return handleJson(res);
}

export async function transcribeVoiceAudio(audio: Blob): Promise<{ transcript: string }> {
  const form = new FormData();
  form.append('audio', audio, 'mic-recording.webm');
  const res = await fetch('/api/hermes/voice-transcribe', {
    method: 'POST',
    body: form,
  });
  return handleJson(res);
}

export async function clearHermesHistory(): Promise<{ db: FactoryDatabaseState }> {
  const res = await fetch('/api/hermes/clear', { method: 'POST' });
  return handleJson(res);
}

export async function searchRadar(query?: string): Promise<{
  results: import('./types').RadarResult[];
  skippedDuplicates: number;
  liveCount: number;
  queryUsed: string;
  db: FactoryDatabaseState;
}> {
  const res = await fetch('/api/radar/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  return handleJson(res);
}

export async function orchestrateHermes(payload: {
  command?: string;
  videoId?: string;
  radarQuery?: string;
  enableNarration?: boolean;
  skipRadar?: boolean;
}): Promise<{
  stages: import('./types').PipelineStageState[];
  radarResults: import('./types').RadarResult[];
  videoId: string | null;
  analysis: VideoAnalysis | null;
  cuts: CutRecord[];
  summaryText: string;
  db: FactoryDatabaseState;
}> {
  const res = await fetch('/api/hermes/orchestrate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function createAgent(payload: {
  name: string;
  role: string;
  objective: string;
}): Promise<{ agent: AgentProfile; db: FactoryDatabaseState }> {
  const res = await fetch('/api/agents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function proposeAgentUpgrade(
  agentId: string
): Promise<{ agent: AgentProfile; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/agents/${agentId}/propose-upgrade`, { method: 'POST' });
  return handleJson(res);
}

export async function testAgentUpgrade(
  agentId: string,
  scenario?: string
): Promise<{ agent: AgentProfile; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/agents/${agentId}/test-upgrade`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario }),
  });
  return handleJson(res);
}

export async function approveAgentUpgrade(
  agentId: string,
  approve: boolean
): Promise<{ agent: AgentProfile; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/agents/${agentId}/approve-upgrade`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approve }),
  });
  return handleJson(res);
}

export async function updateSettings(
  patch: Partial<StudioSettings>
): Promise<{ settings: StudioSettings; db: FactoryDatabaseState }> {
  const res = await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleJson(res);
}

export async function fetchRadarSources(
  status?: RightsAuditStatus
): Promise<{ sources: RadarResult[]; count: number; db: FactoryDatabaseState }> {
  const url = status ? `/api/radar/sources?status=${encodeURIComponent(status)}` : '/api/radar/sources';
  const res = await fetch(url);
  return handleJson(res);
}

export async function fetchRadarSource(
  id: string
): Promise<{ source: RadarResult; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/radar/sources/${id}`);
  return handleJson(res);
}

export async function auditRadarSource(
  id: string,
  manualEvidence?: {
    reviewer?: string;
    notes?: string;
    sourceOwner?: string;
    licenseType?: string;
    commercialAllowed?: boolean;
  }
): Promise<{ source: RadarResult; evidence: AuditEvidence; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/radar/sources/${id}/audit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ manualEvidence }),
  });
  return handleJson(res);
}

export async function contactRadarSource(
  id: string,
  payload?: {
    channelUrl?: string;
    creatorEmail?: string;
    customMessage?: string;
    language?: 'pt' | 'en';
  }
): Promise<{ source: RadarResult; contact: ContactRecord; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/radar/sources/${id}/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  return handleJson(res);
}

export async function replyRadarSource(
  id: string,
  replyText: string
): Promise<{ source: RadarResult; contact: ContactRecord; interpretation?: string; db: FactoryDatabaseState }> {
  const res = await fetch(`/api/radar/sources/${id}/reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ replyText }),
  });
  return handleJson(res);
}

export async function runAutonomousRadarCycle(payload?: {
  query?: string;
  forceReAudit?: boolean;
  autoContactCandidates?: boolean;
}): Promise<{ report: AutonomousCycleReport; db: FactoryDatabaseState }> {
  const res = await fetch('/api/radar/autonomous-cycle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  return handleJson(res);
}
