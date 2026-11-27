export type AgentId =
  | 'HERMES'
  | 'ANALISTA'
  | 'TRANSCRITOR'
  | 'SELETOR'
  | 'EDITOR'
  | 'NARRADOR'
  | 'LEGENDADOR'
  | 'REVISOR'
  | 'EXPORTADOR'
  | string;

export type AgentStatus = 'idle' | 'active' | 'testing' | 'error';

export interface AgentMemoryEntry {
  id: string;
  timestamp: string;
  taskId: string;
  summary: string;
  data?: Record<string, unknown>;
}

export interface AgentStagingUpgrade {
  id: string;
  proposedVersion: string;
  proposedInstruction: string;
  rationale: string;
  createdAt: string;
  testResult?: {
    testedAt: string;
    scenario: string;
    v1Output: string;
    v2Output: string;
    passed: boolean;
    notes: string;
  };
}

export interface AgentProfile {
  id: AgentId;
  name: string;
  role: string;
  description: string;
  systemInstruction: string;
  model: string;
  status: AgentStatus;
  version: string;
  isCustom: boolean;
  workingMemory: AgentMemoryEntry[];
  metrics: {
    tasksCompleted: number;
    tasksFailed: number;
    avgLatencyMs: number;
    lastRunAt: string | null;
  };
  stagingUpgrade: AgentStagingUpgrade | null;
}

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  fromAgent: string;
  toAgent: string;
  taskId: string;
  action: string;
  payloadSummary: string;
  status: 'ok' | 'warning' | 'error';
  latencyMs: number;
}

export interface VideoRecord {
  id: string;
  originalName: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sha256: string;
  authorizedByUser: boolean;
  uploadedAt: string;
  thumbnailUrl: string | null;
  status: 'uploaded' | 'analyzing' | 'analyzed' | 'cutting' | 'completed' | 'error';
  errorMessage?: string;
  analysisId?: string;
}

export interface DetectedEvent {
  id: string;
  startSec: number;
  endSec: number;
  category: 'acao' | 'dialogo' | 'descoberta' | 'humor' | 'tensao';
  title: string;
  visualDescription: string;
  dialogueTranscript: string;
  whyInteresting: string;
  suggestedHook: string;
  recommendedForCut: boolean;
}

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  speaker: string;
  text: string;
}

export interface VideoAnalysis {
  id: string;
  videoId: string;
  createdAt: string;
  summary: string;
  audioLanguage: string;
  transcript: TranscriptSegment[];
  events: DetectedEvent[];
  selectedMomentsCount: number;
  modelUsed: string;
}

export interface CaptionSegment {
  id: string;
  startSec: number; // relative to cut start (0 .. duration)
  endSec: number;
  text: string;
}

export interface DeduplicationReport {
  checkedAt: string;
  passed: boolean;
  maxTimestampOverlapRatio: number; // 0..1
  maxTranscriptSimilarity: number; // 0..1
  maxSceneSimilarity: number; // 0..1
  conflictingCutIds: string[];
  reason: string;
}

export interface CutRecord {
  id: string;
  videoId: string;
  videoName: string;
  videoSha256: string;
  eventId?: string;
  title: string;
  category: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  cropPan: number; // -1.0 (left) to 1.0 (right), 0 = center
  transcript: string;
  visualSummary: string;
  captions: CaptionSegment[];
  narrationEnabled: boolean;
  narrationText: string;
  narrationVoice: string;
  narrationAudioUrl: string | null;
  outputUrl: string | null;
  srtUrl: string | null;
  thumbnailUrl: string | null;
  outputSizeBytes: number;
  width: number;
  height: number;
  frameSignature: number[];
  status: 'draft' | 'rendering' | 'review' | 'approved' | 'rejected';
  deduplicationReport: DeduplicationReport | null;
  reviewNotes: string;
  createdAt: string;
  renderedAt: string | null;
  approvedAt: string | null;
  errorMessage?: string;
}

export interface HermesSuggestedAction {
  id: string;
  label: string;
  actionType:
    | 'navigate'
    | 'run_pipeline'
    | 'create_agent'
    | 'check_duplicates'
    | 'propose_upgrade'
    | 'send_prompt';
  targetView?: DashboardView;
  videoId?: string;
  agentId?: string;
  prompt?: string;
}

export interface HermesMessage {
  id: string;
  role: 'user' | 'hermes';
  timestamp: string;
  text: string;
  inputModality: 'text' | 'voice' | 'image' | 'multimodal';
  imageUrl?: string;
  audioTranscript?: string;
  visualAnalysis?: string;
  suggestedActions?: HermesSuggestedAction[];
}

export interface StudioSettings {
  maxTimestampOverlap: number; // 0.20 = 20%
  maxTranscriptSimilarity: number; // 0.65 = 65%
  maxSceneSimilarity: number; // 0.85 = 85%
  defaultNarratorVoice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  subtitleFontSize: number;
  autoRunReview: boolean;
  autonomousPipeline24h: boolean;
  firebaseConfig: {
    enabled: boolean;
    projectId: string;
    storageBucket: string;
    firestoreCollections: {
      videos: string;
      analyses: string;
      cuts: string;
      agents: string;
      agentLogs: string;
    };
  };
}

export interface SystemDiagnostics {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegVersion: string;
  geminiConfigured: boolean;
  availableModels?: string[];
  ttsAvailable?: boolean;
  storageDriver: 'local-json-firebase-ready';
  diskUsageBytes: number;
}

export type DashboardView =
  | 'dashboard'
  | 'hermes'
  | 'agents'
  | 'upload'
  | 'analysis'
  | 'editor'
  | 'history'
  | 'settings';

export interface FactoryDatabaseState {
  videos: VideoRecord[];
  analyses: VideoAnalysis[];
  cuts: CutRecord[];
  agents: AgentProfile[];
  agentLogs: AgentLogEntry[];
  hermesMessages: HermesMessage[];
  settings: StudioSettings;
}
