export type AgentId =
  | 'HERMES'
  | 'RADAR'
  | 'VERIFICADOR'
  | 'AQUISICAO'
  | 'CONTATO'
  | 'ANALISTA'
  | 'TRANSCRITOR'
  | 'SELETOR'
  | 'EDITOR'
  | 'NARRADOR'
  | 'LEGENDADOR'
  | 'REVISOR'
  | 'EXPORTADOR'
  | 'ENTREGADOR'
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
  approvedAt?: string;
  approvedBySessionId?: string;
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
  radarSourceId?: string;
  licenseReference?: string;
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
  tensionScore?: number; // 0..100
  relevanceScore?: number; // 0..100
  reactionCue?: string;
  fairUseEligible?: boolean;
  fairUseReason?: string;
  narrationCue?: string;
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

export interface MonetizationComplianceReport {
  checkedAt: string;
  eligible: boolean;
  status: 'eligible' | 'review_required' | 'blocked';
  checks: {
    rightsVerified: boolean;
    commercialLicense: boolean;
    noRestrictedMusic: boolean;
    transformativeAdded: boolean;
    antiDuplicationPassed: boolean;
    durationWithinShortsBounds: boolean;
    brandSafe: boolean;
    fairUseCommentaryEligible?: boolean;
    noIntegralReuploadPassed?: boolean;
  };
  transformativeSignals: string[];
  reason: string;
  recommendations: string[];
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
  dynamicEditing?: boolean;
  fastTransitions?: boolean;
  coloredSubtitles?: boolean;
  soundtrackMood?: 'none' | 'phonk_intense' | 'electronic_beat';
  reactionText?: string;
  tensionScore?: number;
  relevanceScore?: number;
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
  monetizationReport?: MonetizationComplianceReport | null;
  reviewNotes: string;
  createdAt: string;
  renderedAt: string | null;
  approvedAt: string | null;
  errorMessage?: string;
}

export type RightsAuditStatus =
  | 'pending_review'
  | 'permission_required'
  | 'permission_requested'
  | 'permission_received'
  | 'rights_verified'
  | 'rejected'
  | 'rejected_content_mismatch';

export interface DocumentaryProof {
  proofType:
    | 'written_contract'
    | 'signed_license'
    | 'verified_email_thread'
    | 'platform_dm_export'
    | 'verified_open_license';
  documentRef: string;
  evidenceSha256?: string;
  summary: string;
  recordedBy?: string;
  publishedBy?: string;
  licenseUrl?: string;
  repositoryProvider?: 'archive_org' | 'wikimedia_commons';
  verifiedByAgent?: string;
  verifiedByAdmin: boolean;
  verifiedAt?: string;
  sessionId?: string;
  approvedByRole?: 'admin' | 'verifier_agent';
}

export interface AuditEvidence {
  id: string;
  timestamp: string;
  auditorAgent: string;
  sourceType: 'youtube_video' | 'youtube_channel' | 'external_statement' | 'open_license_repository';
  recordedBy?: string;
  publishedBy?: string;
  hasRockstarCommercialRights: boolean;
  hasThirdPartyMusicRestrictions: boolean;
  declaredLicense?: string;
  evidenceNotes: string;
  decision: RightsAuditStatus;
  documentaryProof?: DocumentaryProof;
  approvedBySessionId?: string;
  revokedAt?: string;
  revocationReason?: string;
}

export interface ContactRecord {
  id?: string;
  recipient: string;
  recipientName?: string;
  channelUrl?: string;
  language?: 'pt' | 'en';
  sentAt: string;
  message: string;
  status: 'draft' | 'sent' | 'replied_approved' | 'replied_rejected' | 'failed' | 'no_reply';
  idempotencyKey?: string;
  reservationState?: 'reserved' | 'committed' | 'failed';
  replyReceivedAt?: string;
  rawReplyText?: string;
  replyInterpretation?: string;
  replyChannel?: 'email_reply' | 'youtube_studio' | 'official_dm';
  replyReference?: string;
  replyVerified?: boolean;
  integrationUsed?: 'official_email_draft' | 'smtp_gateway' | 'platform_inquiry_recorded';
  replyNote?: string;
}

export type RadarAcquisitionStatus =
  | 'not_acquired'
  | 'permission_pending'
  | 'downloading'
  | 'acquired'
  | 'blocked'
  | 'failed';

export interface RadarResult {
  id: string;
  title: string;
  channelTitle: string;
  channelId?: string;
  publishedAt: string;
  durationText: string;
  durationSec: number;
  url: string;
  thumbnailUrl: string;
  isLive: boolean;
  sourceProvider?: 'archive_org' | 'wikimedia_commons' | 'youtube' | 'manual';
  licenseUrl?: string;
  licenseShortName?: string;
  directMediaUrl?: string;
  mediaFileSizeBytes?: number;
  mediaAccessStatus:
    | 'youtube_link_only_requires_authorized_upload'
    | 'verified_open_license_downloadable'
    | 'license_incompatible_requires_permission'
    | 'rejected_content_mismatch';
  accessNotice: string;
  foundAt: string;
  rightsAuditStatus: RightsAuditStatus;
  acquisitionStatus?: RadarAcquisitionStatus;
  acquiredVideoId?: string;
  acquisitionError?: string;
  contactRecord: ContactRecord | null;
  auditEvidence?: AuditEvidence[];
  commercialViabilityScore?: number;
  longGameplaySuitable?: boolean;
  isLongBroadcast?: boolean;
  monitoredFranchise?:
    | 'GTA 6'
    | "Marvel's Wolverine"
    | 'Death Stranding 2'
    | 'Phantom Blade Zero'
    | 'Street Fighter (Live-Action)';
  trendMomentumScore?: number;
}

export interface AutonomousCycleReport {
  cycleId: string;
  timestamp: string;
  sourcesSearched: number;
  newSourcesFound: number;
  longStreamsDetected?: number;
  sourcesAudited: number;
  sourcesVerified?: number;
  sourcesAcquired?: number;
  enqueuedVideoIds?: string[];
  contactsDispatched: number;
  permissionsPending: number;
  verifiedReadyForProduction: number;
  blockedReason?: string | null;
  summaryText: string;
  radarResults: RadarResult[];
}

export interface PipelineStageState {
  stage: 'PROCURAR' | 'ANALISAR' | 'CORTAR' | 'ENTREGAR';
  agent: string;
  status: 'pending' | 'running' | 'completed' | 'blocked' | 'error';
  message: string;
  updatedAt: string;
}

export interface HermesSuggestedAction {
  id: string;
  label: string;
  actionType:
    | 'navigate'
    | 'run_pipeline'
    | 'orchestrate_all'
    | 'search_radar'
    | 'run_autonomous_cycle'
    | 'audit_source'
    | 'contact_source'
    | 'create_agent'
    | 'check_duplicates'
    | 'propose_upgrade'
    | 'send_prompt';
  targetView?: DashboardView;
  videoId?: string;
  agentId?: string;
  sourceId?: string;
  prompt?: string;
}

export interface HermesMessage {
  id: string;
  role: 'user' | 'hermes';
  timestamp: string;
  text: string;
  inputModality: 'text' | 'voice' | 'image' | 'multimodal';
  imageUrl?: string;
  audioUrl?: string;
  audioTranscript?: string;
  responseModality?: 'text' | 'voice';
  responseAudioUrl?: string;
  responseVoiceFallback?: boolean;
  visualAnalysis?: string;
  radarResults?: RadarResult[];
  deliveredCutIds?: string[];
  pipelineStages?: PipelineStageState[];
  suggestedActions?: HermesSuggestedAction[];
}

export type ProductionStrategy = 'mix_inteligente';

export type ProductionJobStatus =
  | 'queued'
  | 'analyzing'
  | 'rendering'
  | 'completed'
  | 'failed'
  | 'paused';

export interface ProductionJob {
  id: string;
  videoId: string;
  videoName: string;
  radarSourceId: string;
  strategy: 'MODO MIX INTELIGENTE';
  targetDurationSec: number;
  enableNarration: boolean;
  status: ProductionJobStatus;
  stage: string;
  attempts: number;
  maxAttempts: number;
  lastError?: string | null;
  retryAfter?: string | null;
  cutIds: string[];
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

export type PublicationStatus =
  | 'awaiting_approval'
  | 'ready_to_publish'
  | 'rejected'
  | 'published';

export interface PublicationQueueItem {
  id: string;
  cutId: string;
  videoId: string;
  title: string;
  description: string;
  tags: string[];
  platform: 'youtube_shorts';
  strategy: 'MODO MIX INTELIGENTE';
  status: PublicationStatus;
  filePath: string;
  outputUrl: string;
  durationSec: number;
  width: number;
  height: number;
  requiresOwnerAuthorization: true;
  youtubeOAuthConfigured: boolean;
  authorizedByOwnerAt?: string | null;
  authorizedBySessionId?: string | null;
  monetizationStatus?: 'eligible' | 'review_required' | 'blocked';
  monetizationSummary?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRuntimeState {
  mode: 'stopped' | 'running' | 'paused';
  pauseReason: string | null;
  blockedReason?: string | null;
  consecutiveFailures: number;
  maxConsecutiveFailures: number;
  pollIntervalMs: number;
  lastTickAt: string | null;
  nextTickAt: string | null;
  lastRadarScanAt: string | null;
  lastAcquisitionAt?: string | null;
  lastDiscoverySummary?: string | null;
  activeJobId: string | null;
  activeVideoId: string | null;
  totalCycles: number;
  totalSourcesAcquired?: number;
  totalJobsCompleted: number;
  totalJobsFailed: number;
  lastCycleSummary: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
}

export interface StudioSettings {
  maxTimestampOverlap: number; // 0.20 = 20%
  maxTranscriptSimilarity: number; // 0.65 = 65%
  maxSceneSimilarity: number; // 0.85 = 85%
  defaultNarratorVoice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  subtitleFontSize: number;
  autoRunReview: boolean;
  autonomousPipeline24h: boolean;
  targetShortDurationSec?: number;
  productionStrategy?: ProductionStrategy;
  alwaysUseAiNarration?: boolean;
  defaultSoundtrackMood?: 'none' | 'phonk_intense' | 'electronic_beat';
  virtualMemoryAuthorized?: boolean;
  studioTimezone?: string;
  maxStorageBytes?: number;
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
  youtubeConfigured: boolean;
  connectors?: {
    archiveOrg: boolean;
    wikimediaCommons: boolean;
    youtubeDataApi: boolean;
  };
  sessionSecretConfigured?: boolean;
  youtubeUploadOAuth?: {
    configured: boolean;
    requiredScopes: string[];
    statusDescription: string;
  };
  ffmpegConcurrency?: {
    active: number;
    queued: number;
    maxConcurrent: number;
  };
  availableModels?: string[];
  ttsAvailable?: boolean;
  configuredFallbackProviders?: Array<'groq' | 'nvidia' | 'openrouter'>;
  lastAiRoute?: {
    provider: string;
    model: string;
    task: string;
    at: string;
    fallbackUsed: boolean;
  } | null;
  storageDriver: 'local-json-firebase-ready';
  diskUsageBytes: number;
  storagePaths?: {
    outputsDir: string;
    uploadsDir: string;
  };
  emailIntegration?: {
    configured: boolean;
    provider: 'smtp' | 'gmail_oauth' | 'none';
    fromAddress: string | null;
    statusDescription: string;
    cooldownHours: number;
    sendEnabled?: boolean;
  };
}

export type DashboardView =
  | 'dashboard'
  | 'compliance'
  | 'hermes'
  | 'voicestudio'
  | 'thumbnail'
  | 'agents'
  | 'upload'
  | 'analysis'
  | 'editor'
  | 'gallery'
  | 'history'
  | 'settings';

export interface FactoryDatabaseState {
  videos: VideoRecord[];
  analyses: VideoAnalysis[];
  cuts: CutRecord[];
  radarResults: RadarResult[];
  agents: AgentProfile[];
  agentLogs: AgentLogEntry[];
  hermesMessages: HermesMessage[];
  productionQueue: ProductionJob[];
  publicationQueue: PublicationQueueItem[];
  automationState: AutomationRuntimeState;
  settings: StudioSettings;
}
