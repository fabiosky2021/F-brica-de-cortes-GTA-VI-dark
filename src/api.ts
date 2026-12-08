import type {
  AgentProfile,
  AuditEvidence,
  AutonomousCycleReport,
  AutomationRuntimeState,
  CaptionSegment,
  ContactRecord,
  CutRecord,
  FactoryDatabaseState,
  HermesMessage,
  ProductionJob,
  PublicationQueueItem,
  RadarResult,
  RightsAuditStatus,
  StudioSettings,
  SystemDiagnostics,
  VideoAnalysis,
  VideoRecord,
} from './types';

let inMemoryAuthToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function registerUnauthorizedHandler(handler: () => void) {
  unauthorizedHandler = handler;
}

async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryAuthToken) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }
  const res = await fetch(input, {
    ...init,
    headers,
    credentials: 'same-origin',
  });
  if (res.status === 401 && unauthorizedHandler) {
    inMemoryAuthToken = null;
    unauthorizedHandler();
  }
  return res;
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchAuthStatus(): Promise<{
  authenticated: boolean;
  envPasscodeConfigured: boolean;
  needsSetup: boolean;
  expiresAt: string | null;
}> {
  const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
  return handleJson(res);
}

export async function setupAdminPasscode(
  passcode: string
): Promise<{ ok: boolean; token: string; expiresAt: string }> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'same-origin',
    body: JSON.stringify({ passcode }),
  });
  const data = await handleJson<{ ok: boolean; token: string; expiresAt: string }>(res);
  setAuthToken(data.token);
  return data;
}

export async function loginAdminPasscode(
  passcode: string
): Promise<{ ok: boolean; token: string; expiresAt: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'same-origin',
    body: JSON.stringify({ passcode }),
  });
  const data = await handleJson<{ ok: boolean; token: string; expiresAt: string }>(res);
  setAuthToken(data.token);
  return data;
}

export async function logoutAdmin(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    setAuthToken(null);
  }
}

export async function fetchActiveSessions(): Promise<{
  currentSessionId: string | null;
  sessions: Array<{
    sid: string;
    issuedAt: string;
    expiresAt: string;
    ip?: string;
    userAgent?: string;
    current: boolean;
  }>;
}> {
  const res = await apiFetch('/api/auth/sessions');
  return handleJson(res);
}

export async function revokeAllSessions(): Promise<{ ok: boolean }> {
  const res = await apiFetch('/api/auth/sessions/revoke-all', { method: 'POST' });
  const data = await handleJson<{ ok: boolean }>(res);
  setAuthToken(null);
  return data;
}

export async function revokeSession(sid: string): Promise<{ ok: boolean }> {
  const res = await apiFetch(`/api/auth/sessions/${encodeURIComponent(sid)}/revoke`, {
    method: 'POST',
  });
  return handleJson(res);
}

export async function fetchState(): Promise<{
  db: FactoryDatabaseState;
  diagnostics: SystemDiagnostics;
}> {
  const res = await apiFetch('/api/state');
  return handleJson(res);
}

export function uploadGameplayVideo(
  file: File,
  authorizedByUser: boolean,
  onProgress: (pct: number) => void,
  options?: { radarSourceId?: string; licenseReference?: string }
): Promise<{ video: VideoRecord }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos/upload');
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryAuthToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${inMemoryAuthToken}`);
    }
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
          if (xhr.status === 401 && unauthorizedHandler) {
            inMemoryAuthToken = null;
            unauthorizedHandler();
          }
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
    if (options?.radarSourceId) {
      form.append('radarSourceId', options.radarSourceId);
    }
    if (options?.licenseReference) {
      form.append('licenseReference', options.licenseReference);
    }
    xhr.send(form);
  });
}

export async function analyzeVideo(
  videoId: string
): Promise<{ analysis: VideoAnalysis; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/videos/${videoId}/analyze`, { method: 'POST' });
  return handleJson(res);
}

export async function runVideoPipeline(
  videoId: string,
  enableNarration: boolean
): Promise<{ analysis: VideoAnalysis; cuts: CutRecord[]; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/videos/${videoId}/pipeline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enableNarration }),
  });
  return handleJson(res);
}

export async function deleteVideo(videoId: string): Promise<{ db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/videos/${videoId}`, { method: 'DELETE' });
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
  dynamicEditing?: boolean;
  fastTransitions?: boolean;
  coloredSubtitles?: boolean;
  soundtrackMood?: CutRecord['soundtrackMood'];
  narrationEnabled?: boolean;
  narrationText?: string;
  tensionScore?: number;
  reactionText?: string;
}): Promise<{ cut: CutRecord; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/cuts', {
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
  const res = await apiFetch(`/api/cuts/${cutId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleJson(res);
}

export async function renderCut(
  cutId: string
): Promise<{ cut: CutRecord; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/cuts/${cutId}/render`, { method: 'POST' });
  return handleJson(res);
}

export async function reviewCut(
  cutId: string,
  decision: 'approved' | 'rejected',
  notes?: string
): Promise<{ cut: CutRecord; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/cuts/${cutId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, notes }),
  });
  return handleJson(res);
}

export async function deleteCut(cutId: string): Promise<{ ok: boolean }> {
  const res = await apiFetch(`/api/cuts/${cutId}`, { method: 'DELETE' });
  return handleJson(res);
}

function audioFilenameForBlob(blob: Blob, prefix: string): string {
  const t = (blob.type || '').toLowerCase();
  if (t.includes('mp4') || t.includes('m4a')) return `${prefix}.m4a`;
  if (t.includes('ogg')) return `${prefix}.ogg`;
  if (t.includes('wav')) return `${prefix}.wav`;
  if (t.includes('mpeg') || t.includes('mp3')) return `${prefix}.mp3`;
  return `${prefix}.webm`;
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
    form.append('audio', payload.audio, audioFilenameForBlob(payload.audio, 'voice-command'));
  }
  const res = await apiFetch('/api/hermes/chat', {
    method: 'POST',
    body: form,
  });
  return handleJson(res);
}

export async function transcribeVoiceAudio(audio: Blob): Promise<{ transcript: string }> {
  const form = new FormData();
  form.append('audio', audio, audioFilenameForBlob(audio, 'mic-recording'));
  const res = await apiFetch('/api/hermes/voice-transcribe', {
    method: 'POST',
    body: form,
  });
  return handleJson(res);
}

export async function clearHermesHistory(): Promise<{ db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/hermes/clear', { method: 'POST' });
  return handleJson(res);
}

export async function searchRadar(query?: string): Promise<{
  results: import('./types').RadarResult[];
  skippedDuplicates: number;
  liveCount: number;
  queryUsed: string;
  db: FactoryDatabaseState;
}> {
  const res = await apiFetch('/api/radar/search', {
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
  const res = await apiFetch('/api/hermes/orchestrate', {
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
  const res = await apiFetch('/api/agents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function proposeAgentUpgrade(
  agentId: string,
  focus?: string
): Promise<{ agent: AgentProfile; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/agents/${agentId}/propose-upgrade`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(focus ? { focus } : {}),
  });
  return handleJson(res);
}

export async function testAgentUpgrade(
  agentId: string,
  scenario?: string
): Promise<{ agent: AgentProfile; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/agents/${agentId}/test-upgrade`, {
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
  const res = await apiFetch(`/api/agents/${agentId}/approve-upgrade`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approve }),
  });
  return handleJson(res);
}

export async function updateSettings(
  patch: Partial<StudioSettings>
): Promise<{ settings: StudioSettings; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/settings', {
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
  const res = await apiFetch(url);
  return handleJson(res);
}

export async function fetchRadarSource(
  id: string
): Promise<{ source: RadarResult; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/radar/sources/${id}`);
  return handleJson(res);
}

export async function auditRadarSource(
  id: string,
  manualEvidence?: Partial<AuditEvidence>
): Promise<{ source: RadarResult; evidence: AuditEvidence; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/radar/sources/${id}/audit`, {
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
    confirmSend?: boolean;
  }
): Promise<{ source: RadarResult; contact: ContactRecord; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/radar/sources/${id}/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  return handleJson(res);
}

export async function replyRadarSource(
  id: string,
  replyText: string,
  verification?: {
    replyChannel?: ContactRecord['replyChannel'];
    replyReference?: string;
  }
): Promise<{ source: RadarResult; contact: ContactRecord; interpretation?: string; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/radar/sources/${id}/reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      replyText,
      replyChannel: verification?.replyChannel,
      replyReference: verification?.replyReference,
    }),
  });
  return handleJson(res);
}

export async function registerManualRadarSource(payload: {
  title: string;
  channelTitle: string;
  url?: string;
}): Promise<{ source: RadarResult; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/radar/sources/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function revokeRadarSourceRights(
  id: string,
  reason: string
): Promise<{ source: RadarResult; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/radar/sources/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleJson(res);
}

export async function verifyRadarSource(
  id: string
): Promise<{ source: RadarResult; verified: boolean; reason: string; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/radar/sources/${encodeURIComponent(id)}/verify`, {
    method: 'POST',
  });
  return handleJson(res);
}

export async function acquireRadarSource(
  id: string
): Promise<{ video: VideoRecord; source: RadarResult; deduplicated: boolean; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/radar/sources/${encodeURIComponent(id)}/acquire`, {
    method: 'POST',
  });
  return handleJson(res);
}

export async function runAutonomousRadarCycle(payload?: {
  query?: string;
  forceReAudit?: boolean;
  autoContactCandidates?: boolean;
  autoAcquireVerified?: boolean;
  maxSourcesToAcquire?: number;
}): Promise<{ report: AutonomousCycleReport; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/radar/autonomous-cycle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  return handleJson(res);
}

export async function fetchFactoryStatus(): Promise<{
  automationState: AutomationRuntimeState;
  queue: ProductionJob[];
  publicationQueue: PublicationQueueItem[];
  tickInFlight: boolean;
  db: FactoryDatabaseState;
}> {
  const res = await apiFetch('/api/factory/status');
  return handleJson(res);
}

export async function startFactoryAutomation(options?: {
  pollIntervalMs?: number;
  runImmediateTick?: boolean;
}): Promise<{ automationState: AutomationRuntimeState; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/factory/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options ?? {}),
  });
  return handleJson(res);
}

export async function pauseFactoryAutomation(
  reason?: string
): Promise<{ automationState: AutomationRuntimeState; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/factory/pause', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleJson(res);
}

export async function resumeFactoryAutomation(options?: {
  runImmediateTick?: boolean;
}): Promise<{ automationState: AutomationRuntimeState; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/factory/resume', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options ?? {}),
  });
  return handleJson(res);
}

export async function stopFactoryAutomation(
  reason?: string
): Promise<{ automationState: AutomationRuntimeState; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/factory/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleJson(res);
}

export async function runFactoryTick(forceRadar = false): Promise<{
  ran: boolean;
  summary: string;
  skippedReason?: string;
  automationState: AutomationRuntimeState;
  db: FactoryDatabaseState;
}> {
  const res = await apiFetch('/api/factory/tick', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ forceRadar }),
  });
  return handleJson(res);
}

export async function enqueueProductionVideo(
  videoId: string,
  options?: { enableNarration?: boolean; force?: boolean }
): Promise<{ job: ProductionJob; created: boolean; db: FactoryDatabaseState }> {
  const res = await apiFetch('/api/production-queue/enqueue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoId, ...options }),
  });
  return handleJson(res);
}

export async function retryProductionJob(
  jobId: string
): Promise<{ job: ProductionJob; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/production-queue/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
  });
  return handleJson(res);
}

export async function deleteProductionJob(
  jobId: string
): Promise<{ ok: boolean; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/production-queue/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
  return handleJson(res);
}

export async function decidePublicationItem(
  itemId: string,
  decision: 'approve' | 'reject',
  metadata?: { title?: string; description?: string; tags?: string[]; notes?: string }
): Promise<{ item: PublicationQueueItem; db: FactoryDatabaseState }> {
  const res = await apiFetch(`/api/publication-queue/${encodeURIComponent(itemId)}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, ...metadata }),
  });
  return handleJson(res);
}
