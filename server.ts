import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import type {
  CaptionSegment,
  ContactRecord,
  CutRecord,
  RadarResult,
  RightsAuditStatus,
  StudioSettings,
  SystemDiagnostics,
  VideoRecord,
} from './src/types.ts';
import {
  analyzeVideoOnly,
  approveAgentUpgradeHuman,
  createAutonomousAgent,
  evaluateAntiDuplication,
  handleHermesChat,
  orchestrateFactoryFlow,
  proposeAgentImprovement,
  renderAndReviewCut,
  runRadarDiscovery,
  runThreeCutPipeline,
  syncCutToPublicationQueue,
  testAgentUpgradeIsolated,
} from './server/agents.ts';
import {
  factoryAutomation,
  getYoutubePublicationReadiness,
} from './server/automation.ts';
import {
  acquireVerifiedSourceVideo,
  verifySourceLicenseAutonomous,
} from './server/acquisition.ts';
import {
  ALL_VALID_AUDIT_STATUSES,
  auditSourceRights,
  executeAutonomousRadarCycle,
  generateAndSendContactInquiry,
  processContactReply,
  revokeSourceRights,
  sanitizeUntrustedText,
} from './server/contactAgent.ts';
import {
  checkAuthBruteForce,
  claimInitialAdminPasscode,
  clearAuthFailure,
  clearSessionCookie,
  createRateLimiter,
  extractSessionFromRequest,
  getAdminSessionId,
  getAuthStatusState,
  issueSessionToken,
  listActiveSessions,
  recordAuthFailure,
  requireAdminAuth,
  revokeSessionById,
  revokeSessionToken,
  rotateSessionGeneration,
  setSessionCookie,
  verifyAdminPasscode,
} from './server/auth.ts';
import { ConflictError, ffmpegSemaphore, TimeoutError } from './server/concurrency.ts';
import {
  isAllowedUploadDescriptor,
  SAFE_MEDIA_MIME_BY_EXT,
  sanitizeOriginalFilename,
  verifyFileMagicSignature,
} from './server/fileSecurity.ts';
import {
  checkFfmpegDiagnostics,
  extractThumbnail,
  probeVideo,
  validateProbedVideo,
} from './server/ffmpeg.ts';
import {
  formatGeminiError,
  getConfiguredFallbackProviders,
  getLastAiRouteDiagnostics,
  isGeminiConfigured,
  listAvailableModels,
  resolveTtsModel,
  transcribeAudioFile,
} from './server/gemini.ts';
import { attachLiveVoiceWebSocket } from './server/liveVoice.ts';
import { isYouTubeConfigured } from './server/radar.ts';
import { getEmailIntegrationDiagnostics, verifySmtpTransport } from './server/communication.ts';
import {
  assertRadarSourceVerifiedForProduction,
  assertVideoAuthorizedForProduction,
  evaluateMonetizationCompliance,
  RightsGuardError,
} from './server/rightsGuard.ts';
import {
  AUDIT_FRAMES_DIR,
  ensureDirectories,
  OUTPUTS_DIR,
  storage,
  THUMBS_DIR,
  TMP_DIR,
  UPLOADS_DIR,
  VOICE_DIR,
} from './server/storage.ts';
import { buildDailyVirtualMemoryReport } from './server/virtualMemory.ts';

function parseTrustProxy(raw?: string): boolean | number {
  const val = (raw || '').trim().toLowerCase();
  if (!val || val === 'false' || val === '0') return false;
  if (val === 'true') return true;
  const num = Number(val);
  if (Number.isInteger(num) && num > 0) return num;
  return false;
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
}

export function buildContentSecurityPolicy(isProd: boolean): string {
  const scriptSrc = isProd
    ? "script-src 'self'"
    : "script-src 'self' 'unsafe-inline'";
  const frameAncestors = isProd
    ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.run.app"
    : "frame-ancestors 'self' https: http:";
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://i.ytimg.com https://yt3.ggpht.com https://archive.org https://*.archive.org https://upload.wikimedia.org",
    "media-src 'self' blob: data:",
    "connect-src 'self' ws: wss: https: data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestors,
  ].join('; ');
}

function safeMultiDecodeUriPath(rawPath: string): string | null {
  let current = rawPath;
  for (let i = 0; i < 3; i++) {
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) break;
      current = decoded;
    } catch {
      return null;
    }
  }
  return current;
}

export function isBlockedInternalRequest(rawUrl: string): boolean {
  const qIdx = rawUrl.indexOf('?');
  const rawPathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  const rawQuery = qIdx >= 0 ? rawUrl.slice(qIdx).toLowerCase() : '';

  if (rawPathname.includes('\0')) return true;

  const decoded = safeMultiDecodeUriPath(rawPathname);
  if (decoded === null) return true;

  const normalizedSlashes = decoded.replace(/\\+/g, '/');
  if (normalizedSlashes.includes('..')) return true;

  const collapsed = path.posix.normalize(normalizedSlashes.replace(/\/{2,}/g, '/'));
  const lowerPath = collapsed.toLowerCase();

  // Handle Vite /@fs/ filesystem prefix strictly
  if (lowerPath.startsWith('/@fs/') || lowerPath === '/@fs') {
    const fsTarget = lowerPath.slice('/@fs'.length);
    const projectRoot = process.cwd().replace(/\\+/g, '/').toLowerCase();
    const allowedSrcPrefix = `${projectRoot}/src/`;
    const allowedModulesPrefix = `${projectRoot}/node_modules/`;
    const isAllowed =
      (fsTarget.startsWith(allowedSrcPrefix) || fsTarget.startsWith(allowedModulesPrefix)) &&
      !fsTarget.includes('/.env') &&
      !fsTarget.includes('/data/') &&
      !fsTarget.includes('/server/');
    return !isAllowed;
  }

  const blockedPrefixes = [
    '/data',
    '/server',
    '/scripts',
    '/tests',
    '/.git',
    '/.aistudio',
    '/dist',
  ];
  for (const prefix of blockedPrefixes) {
    if (lowerPath === prefix || lowerPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }

  const blockedExactFiles = new Set([
    '/server.ts',
    '/server.js',
    '/package.json',
    '/package-lock.json',
    '/tsconfig.json',
    '/vite.config.ts',
    '/vite.config.js',
    '/metadata.json',
    '/bun.lock',
    '/yarn.lock',
    '/pnpm-lock.yaml',
    '/readme.md',
    '/install.sh',
    '/install.ps1',
    '/instalar.bat',
    '/atualizar.sh',
    '/atualizar.bat',
    '/iniciar-estudio.sh',
    '/iniciar-estudio.bat',
    '/contexto.md',
  ]);
  if (blockedExactFiles.has(lowerPath)) {
    return true;
  }

  // Block dotfiles anywhere in path (e.g. /.env, /.env.local, /src/.secret), except .well-known or .vite inside node_modules
  const segments = lowerPath.split('/').filter(Boolean);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.startsWith('.')) {
      if (seg === '.well-known') continue;
      if (seg === '.vite' && i > 0 && segments[i - 1] === 'node_modules') continue;
      return true;
    }
  }

  // Block Vite ?raw / ?import / ?url / ?direct queries outside /src/ & /node_modules/
  const isViteTransformQuery =
    rawQuery.includes('raw') ||
    rawQuery.includes('import') ||
    rawQuery.includes('url') ||
    rawQuery.includes('direct');
  if (
    isViteTransformQuery &&
    !lowerPath.startsWith('/src/') &&
    !lowerPath.startsWith('/node_modules/') &&
    !lowerPath.startsWith('/@')
  ) {
    return true;
  }

  return false;
}

function resolveConfinedPath(baseDir: string, filename: string): string | null {
  const cleanName = path.basename(filename);
  if (!cleanName || cleanName !== filename) {
    return null;
  }
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  try {
    const realBase = fs.realpathSync(baseDir);
    if (fs.existsSync(resolved)) {
      const realTarget = fs.realpathSync(resolved);
      if (!realTarget.startsWith(realBase + path.sep)) {
        return null;
      }
    }
  } catch {
    return null;
  }
  return resolved;
}

function computeFileSha256Stream(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function getDiagnostics(): Promise<SystemDiagnostics> {
  const ff = await checkFfmpegDiagnostics();
  let availableModels: string[] = [];
  let ttsAvailable = false;
  if (isGeminiConfigured()) {
    try {
      const models = await listAvailableModels();
      availableModels = models.map((m) => m.name);
      ttsAvailable = Boolean(await resolveTtsModel());
    } catch {
      availableModels = [];
    }
  }
  const sessionSecretVal = (process.env.SESSION_SECRET || '').trim();
  return {
    ...ff,
    geminiConfigured: isGeminiConfigured(),
    youtubeConfigured: isYouTubeConfigured(),
    connectors: {
      archiveOrg: true,
      wikimediaCommons: true,
      youtubeDataApi: isYouTubeConfigured(),
    },
    sessionSecretConfigured: sessionSecretVal.length >= 16,
    youtubeUploadOAuth: getYoutubePublicationReadiness(),
    ffmpegConcurrency: ffmpegSemaphore.getStats(),
    availableModels,
    ttsAvailable,
    configuredFallbackProviders: getConfiguredFallbackProviders(),
    lastAiRoute: getLastAiRouteDiagnostics(),
    storageDriver: 'local-json-firebase-ready',
    diskUsageBytes: storage.getDiskUsageBytes(),
    storagePaths: {
      outputsDir: OUTPUTS_DIR,
      uploadsDir: UPLOADS_DIR,
    },
    emailIntegration: getEmailIntegrationDiagnostics(),
  };
}

function sendErrorResponse(res: express.Response, err: unknown, fallbackMessage: string) {
  if (err instanceof RightsGuardError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof ConflictError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof TimeoutError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  const msg = formatGeminiError(err) || fallbackMessage;
  res.status(500).json({ error: msg });
}

export async function createApp(options?: {
  isProd?: boolean;
  enableVite?: boolean;
}): Promise<{ app: express.Express; vite: ViteDevServer | null }> {
  ensureDirectories();

  const isProd = options?.isProd ?? process.env.NODE_ENV === 'production';
  const enableVite = options?.enableVite ?? !isProd;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
  app.use(express.json({ limit: '10mb' }));

  // Global defensive HTTP headers + strict CSP on non-API documents
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
    if (!req.path.startsWith('/api/')) {
      res.setHeader('Content-Security-Policy', buildContentSecurityPolicy(isProd));
    }
    next();
  });

  // Configure Multer disk storage for videos, images, and voice recordings
  const diskStorage = multer.diskStorage({
    destination: (_req, file, cb) => {
      if (file.fieldname === 'video') {
        cb(null, UPLOADS_DIR);
      } else if (file.fieldname === 'image') {
        cb(null, THUMBS_DIR);
      } else {
        cb(null, TMP_DIR);
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
      cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
    },
  });

  const uploadVideo = multer({
    storage: diskStorage,
    limits: { fileSize: 500 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const check = isAllowedUploadDescriptor('video', file.originalname, file.mimetype);
      if (check.allowed) {
        cb(null, true);
      } else {
        cb(new Error(check.reason || 'Formato inválido. Envie vídeos MP4, MOV, WebM ou MKV.'));
      }
    },
  });

  const uploadHermesMedia = multer({
    storage: diskStorage,
    limits: { fileSize: 30 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const check = isAllowedUploadDescriptor(file.fieldname, file.originalname, file.mimetype);
      if (check.allowed) {
        cb(null, true);
      } else {
        cb(new Error(check.reason || 'Arquivo bloqueado por política de segurança.'));
      }
    },
  });

  // Rate limiters
  const uploadLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: parsePositiveIntEnv('RATE_LIMIT_UPLOAD_PER_MIN', 10),
    keyScope: '/api/videos/upload',
    errorMessage: 'Limite de uploads por minuto atingido. Aguarde alguns segundos.',
  });

  const mediaLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: parsePositiveIntEnv('RATE_LIMIT_MEDIA_PER_MIN', 120),
    keyScope: '/api/media/:bucket/:filename',
    errorMessage: 'Limite de requisições de mídia atingido temporariamente.',
  });

  const readStateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: parsePositiveIntEnv('RATE_LIMIT_READ_PER_MIN', 90),
    keyScope: '/api/state',
    errorMessage: 'Limite de leitura de estado atingido temporariamente.',
  });

  const heavyOperationLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: parsePositiveIntEnv('RATE_LIMIT_HEAVY_PER_MIN', 20),
    errorMessage: 'Limite de operações de IA/FFmpeg por minuto atingido. Aguarde alguns segundos.',
  });

  const contactOperationLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: parsePositiveIntEnv('RATE_LIMIT_CONTACT_PER_MIN', 10),
    errorMessage: 'Limite de operações de contato externo atingido por minuto.',
  });

  // =========================================================================
  // AUTHENTICATION ROUTES
  // =========================================================================
  const PUBLIC_AUTH_ROUTES = new Set(['/auth/status', '/auth/setup', '/auth/login']);

  app.get('/api/auth/status', (req, res) => {
    const { payload } = extractSessionFromRequest(req);
    const state = getAuthStatusState();
    res.json({
      authenticated: Boolean(payload),
      ...state,
      expiresAt: payload ? new Date(payload.exp).toISOString() : null,
      sessionId: payload ? payload.sid : null,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const throttle = checkAuthBruteForce(req);
    if (!throttle.allowed) {
      res.status(429).json({
        error: `Muitas tentativas. Aguarde ${throttle.retryAfterSec}s antes de tentar novamente.`,
      });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = claimInitialAdminPasscode(passcode);
    if (!result.ok) {
      recordAuthFailure(req);
      res.status(result.error?.includes('já está configurada') ? 403 : 400).json({
        error: result.error,
      });
      return;
    }
    clearAuthFailure(req);
    const { token, expiresAt } = issueSessionToken({
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    });
    setSessionCookie(req, res, token);
    res.json({ ok: true, token, expiresAt });
  });

  app.post('/api/auth/login', (req, res) => {
    const throttle = checkAuthBruteForce(req);
    if (!throttle.allowed) {
      res.status(429).json({
        error: `Muitas tentativas de login. Aguarde ${throttle.retryAfterSec}s.`,
      });
      return;
    }
    const authState = getAuthStatusState();
    if (authState.needsSetup) {
      res.status(409).json({
        error: 'Configuração inicial necessária: defina a senha administrativa antes de entrar.',
        needsSetup: true,
      });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!verifyAdminPasscode(passcode)) {
      recordAuthFailure(req);
      res.status(401).json({ error: 'Senha administrativa inválida.' });
      return;
    }

    clearAuthFailure(req);
    const { token, expiresAt } = issueSessionToken({
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    });
    setSessionCookie(req, res, token);
    res.json({ ok: true, token, expiresAt });
  });

  // Protect non-public /api/* endpoints while allowing static preview thumbnails and audit evidence in partitioned iframes
  app.use('/api', (req, res, next) => {
    if (
      PUBLIC_AUTH_ROUTES.has(req.path) ||
      req.path.startsWith('/media/thumbs/') ||
      req.path.startsWith('/media/audit/') ||
      req.path.startsWith('/media/audit_frames/')
    ) {
      next();
      return;
    }
    requireAdminAuth(req, res, next);
  });

  app.post('/api/auth/logout', (req, res) => {
    const { rawToken } = extractSessionFromRequest(req);
    revokeSessionToken(rawToken);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/sessions', (req, res) => {
    const currentSid = getAdminSessionId(req);
    res.json({
      currentSessionId: currentSid ?? null,
      sessions: listActiveSessions(currentSid),
    });
  });

  app.post('/api/auth/sessions/revoke-all', (req, res) => {
    const nextGen = rotateSessionGeneration();
    clearSessionCookie(req, res);
    res.json({ ok: true, sessionGeneration: nextGen });
  });

  app.post('/api/auth/sessions/:sid/revoke', (req, res) => {
    const targetSid = req.params.sid;
    if (!targetSid || targetSid.length > 80) {
      res.status(400).json({ error: 'Identificador de sessão inválido.' });
      return;
    }
    revokeSessionById(targetSid);
    if (targetSid === getAdminSessionId(req)) {
      clearSessionCookie(req, res);
    }
    res.json({ ok: true });
  });

  // Serve confined media files (authenticated + rate-limited + strict safe MIME & sandbox headers)
  app.get('/api/media/:bucket/:filename', mediaLimiter, (req, res) => {
    const { bucket, filename } = req.params;
    const bucketMap: Record<string, string> = {
      uploads: UPLOADS_DIR,
      outputs: OUTPUTS_DIR,
      thumbs: THUMBS_DIR,
      audit: AUDIT_FRAMES_DIR,
      audit_frames: AUDIT_FRAMES_DIR,
      voice: VOICE_DIR,
    };
    const baseDir = bucketMap[bucket];
    if (!baseDir) {
      res.status(404).json({ error: 'Bucket inválido.' });
      return;
    }
    const target = resolveConfinedPath(baseDir, filename);
    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Arquivo de mídia não encontrado.' });
      return;
    }
    const ext = path.extname(target).toLowerCase();
    const safeMime =
      bucket === 'voice' && ext === '.webm' ? 'audio/webm' : SAFE_MEDIA_MIME_BY_EXT[ext];
    if (!safeMime) {
      res.status(403).json({ error: 'Tipo de mídia não autorizado para exibição.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Type', safeMime);

    if (req.query.download === '1') {
      res.download(target, path.basename(target));
      return;
    }
    res.sendFile(target);
  });

  app.get('/api/state', readStateLimiter, async (_req, res) => {
    try {
      const diagnostics = await getDiagnostics();
      res.json({ db: storage.getState(), diagnostics });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro interno.' });
    }
  });

  app.get('/api/diagnostics', readStateLimiter, async (_req, res) => {
    const diagnostics = await getDiagnostics();
    res.json(diagnostics);
  });

  app.get('/api/models', readStateLimiter, async (_req, res) => {
    try {
      const models = await listAvailableModels();
      res.json({ models });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar modelos.' });
    }
  });

  // ETAPA 1 — RECEBER VÍDEO (com cota de disco, verificação de fonte rights_verified, magic-bytes, poliglotas e ffprobe estrito)
  app.post('/api/videos/upload', uploadLimiter, uploadVideo.single('video'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Nenhum arquivo de vídeo enviado.' });
        return;
      }

      const maxStorageBytes = storage.getMaxStorageBytes();
      const currentUsage = storage.getDiskUsageBytes();
      if (currentUsage > maxStorageBytes) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(507).json({
          error: `Cota máxima de armazenamento local atingida (${Math.round(maxStorageBytes / (1024 * 1024))} MB). Remova vídeos antigos antes de enviar novos arquivos.`,
          code: 'STORAGE_QUOTA_EXCEEDED',
        });
        return;
      }

      const authorized = req.body?.authorizedByUser === 'true' || req.body?.authorizedByUser === true;
      if (!authorized) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(400).json({
          error: 'É obrigatório confirmar que o vídeo de gameplay é autorizado para edição.',
        });
        return;
      }

      const radarSourceId =
        typeof req.body?.radarSourceId === 'string' ? req.body.radarSourceId.trim() : '';
      if (!radarSourceId) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(403).json({
          error: 'Upload bloqueado: vincule uma fonte auditada com status "rights_verified" e comprovação documental (radarSourceId obrigatório).',
          code: 'RIGHTS_SOURCE_REQUIRED',
        });
        return;
      }

      try {
        assertRadarSourceVerifiedForProduction(
          radarSourceId,
          'POST /api/videos/upload',
          getAdminSessionId(req)
        );
      } catch (guardErr) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        sendErrorResponse(res, guardErr, 'Fonte sem direitos verificados.');
        return;
      }

      const ext = path.extname(file.originalname || file.filename).toLowerCase();
      const magic = verifyFileMagicSignature(file.path, 'video', ext);
      if (!magic.valid) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(400).json({ error: magic.reason || 'Assinatura binária de vídeo inválida.' });
        return;
      }

      const probe = await probeVideo(file.path);
      const probeCheck = validateProbedVideo(probe);
      if (!probeCheck.valid) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(400).json({ error: probeCheck.reason || 'Stream de vídeo inválido.' });
        return;
      }

      const licenseReference =
        typeof req.body?.licenseReference === 'string'
          ? req.body.licenseReference.trim().slice(0, 200)
          : '';
      const sha256 = await computeFileSha256Stream(file.path);
      const videoId = `vid-${crypto.randomUUID().slice(0, 10)}`;
      const thumbFilename = `${videoId}.jpg`;
      const thumbPath = path.join(THUMBS_DIR, thumbFilename);
      const thumbOk = await extractThumbnail(
        file.path,
        thumbPath,
        Math.min(probe.durationSec * 0.25, 3)
      );

      const extMimeMap: Record<string, string> = {
        '.mp4': 'video/mp4',
        '.mov': 'video/quicktime',
        '.webm': 'video/webm',
        '.mkv': 'video/x-matroska',
      };
      const normalizedMime = extMimeMap[ext] ?? 'video/mp4';
      const cleanOriginalName = sanitizeOriginalFilename(file.originalname);

      const record: VideoRecord = {
        id: videoId,
        originalName: cleanOriginalName,
        filename: file.filename,
        mimeType: normalizedMime,
        sizeBytes: file.size,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        hasAudio: probe.hasAudio,
        sha256,
        authorizedByUser: true,
        uploadedAt: new Date().toISOString(),
        thumbnailUrl: thumbOk ? `/api/media/thumbs/${thumbFilename}` : null,
        status: 'uploaded',
        radarSourceId,
        licenseReference: licenseReference || undefined,
      };

      storage.addVideo(record);
      storage.addAgentLog({
        fromAgent: 'OPERADOR_HUMANO',
        toAgent: 'HERMES',
        taskId: `upload-${videoId}`,
        action: 'VIDEO_RECEBIDO',
        payloadSummary: `${record.originalName} (${record.width}x${record.height}, ${record.durationSec.toFixed(1)}s, SHA256 ${sha256.slice(0, 8)}, fonte ${radarSourceId})`,
        status: 'ok',
        latencyMs: 0,
      });

      res.json({ video: record });
    } catch (err) {
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao processar upload de vídeo.',
      });
    }
  });

  app.post('/api/videos/:id/analyze', heavyOperationLimiter, async (req, res) => {
    try {
      assertVideoAuthorizedForProduction({
        videoId: req.params.id,
        operation: 'POST /api/videos/:id/analyze',
        sessionId: getAdminSessionId(req),
      });
      const analysis = await analyzeVideoOnly(req.params.id, {
        sessionId: getAdminSessionId(req),
      });
      res.json({ analysis, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Falha na análise do vídeo.');
    }
  });

  app.post('/api/videos/:id/pipeline', heavyOperationLimiter, async (req, res) => {
    try {
      assertVideoAuthorizedForProduction({
        videoId: req.params.id,
        operation: 'POST /api/videos/:id/pipeline',
        sessionId: getAdminSessionId(req),
      });
      const defaultNarration = storage.getState().settings.alwaysUseAiNarration ?? true;
      const enableNarration =
        typeof req.body?.enableNarration === 'boolean'
          ? req.body.enableNarration
          : defaultNarration;
      const result = await runThreeCutPipeline(req.params.id, {
        enableNarration,
        sessionId: getAdminSessionId(req),
      });
      res.json({ ...result, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Falha no pipeline de produção.');
    }
  });

  app.delete('/api/videos/:id', (req, res) => {
    const video = storage.getVideo(req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Vídeo não encontrado.' });
      return;
    }
    const fileTarget = resolveConfinedPath(UPLOADS_DIR, video.filename);
    if (fileTarget && fs.existsSync(fileTarget)) {
      fs.unlinkSync(fileTarget);
    }
    const db = storage.getState();
    const orphanCuts = db.cuts.filter((c) => c.videoId === video.id);
    for (const cut of orphanCuts) {
      for (const maybeUrl of [cut.outputUrl, cut.srtUrl, cut.narrationAudioUrl]) {
        if (!maybeUrl) continue;
        const p = resolveConfinedPath(OUTPUTS_DIR, path.basename(maybeUrl));
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      storage.deletePublicationByCutId(cut.id);
      storage.deleteCut(cut.id);
    }
    const orphanJobs = db.productionQueue.filter((j) => j.videoId === video.id);
    for (const job of orphanJobs) {
      storage.deleteProductionJob(job.id);
    }
    db.videos = db.videos.filter((v) => v.id !== video.id);
    db.analyses = db.analyses.filter((a) => a.videoId !== video.id);
    storage.updateSettings({});
    res.json({ ok: true, db: storage.getState() });
  });

  // Create & edit cuts (protected by centralized rights guard)
  app.post('/api/cuts', async (req, res) => {
    try {
      const {
        videoId,
        title,
        category,
        startSec,
        endSec,
        transcript,
        visualSummary,
        captions,
        dynamicEditing,
        fastTransitions,
        coloredSubtitles,
        soundtrackMood,
        narrationEnabled,
        narrationText,
        tensionScore,
        reactionText,
      } = req.body as {
        videoId: string;
        title?: string;
        category?: string;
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
      };

      const { video } = assertVideoAuthorizedForProduction({
        videoId: typeof videoId === 'string' ? videoId : '',
        operation: 'POST /api/cuts',
        sessionId: getAdminSessionId(req),
      });

      const s = Math.max(0, Math.min(video.durationSec - 0.5, Number(startSec) || 0));
      const e = Math.max(s + 0.5, Math.min(video.durationSec, Number(endSec) || video.durationSec));
      const cutId = `${video.id.slice(0, 6)}-${crypto.randomUUID().slice(0, 6)}`;
      const currentSettings = storage.getState().settings;

      const safeCaptions: CaptionSegment[] =
        Array.isArray(captions) && captions.length > 0
          ? captions
              .filter(
                (c) =>
                  c &&
                  typeof c.text === 'string' &&
                  Number.isFinite(Number(c.startSec)) &&
                  Number.isFinite(Number(c.endSec))
              )
              .map((c, idx) => ({
                id: typeof c.id === 'string' ? c.id : `cap-${idx}`,
                startSec: Math.max(0, Number(c.startSec)),
                endSec: Math.max(0.3, Number(c.endSec)),
                text: c.text.trim().slice(0, 140),
              }))
          : [
              {
                id: `cap-${crypto.randomUUID().slice(0, 6)}`,
                startSec: 0,
                endSec: Math.min(e - s, 3.5),
                text: (typeof title === 'string' ? title.trim() : '') || 'Momento selecionado',
              },
            ];

      const validMood =
        soundtrackMood === 'none' ||
        soundtrackMood === 'phonk_intense' ||
        soundtrackMood === 'electronic_beat'
          ? soundtrackMood
          : currentSettings.defaultSoundtrackMood ?? 'phonk_intense';

      const cut: CutRecord = {
        id: cutId,
        videoId: video.id,
        videoName: video.originalName,
        videoSha256: video.sha256,
        title: (typeof title === 'string' ? title.trim() : '') || `Corte ${cutId}`,
        category: typeof category === 'string' ? category.trim().slice(0, 40) : 'acao',
        startSec: Math.round(s * 100) / 100,
        endSec: Math.round(e * 100) / 100,
        durationSec: Math.round((e - s) * 100) / 100,
        cropPan: 0,
        dynamicEditing: dynamicEditing !== false,
        fastTransitions: fastTransitions !== false,
        coloredSubtitles: coloredSubtitles !== false,
        soundtrackMood: validMood,
        tensionScore:
          typeof tensionScore === 'number' && Number.isFinite(tensionScore)
            ? Math.max(0, Math.min(100, Math.round(tensionScore)))
            : undefined,
        reactionText: typeof reactionText === 'string' ? reactionText.trim().slice(0, 100) : '',
        transcript: typeof transcript === 'string' ? transcript : '',
        visualSummary: typeof visualSummary === 'string' ? visualSummary : '',
        captions: safeCaptions,
        narrationEnabled:
          typeof narrationEnabled === 'boolean'
            ? narrationEnabled
            : currentSettings.alwaysUseAiNarration ?? true,
        narrationText: typeof narrationText === 'string' ? narrationText.slice(0, 1000) : '',
        narrationVoice: currentSettings.defaultNarratorVoice,
        narrationAudioUrl: null,
        outputUrl: null,
        srtUrl: null,
        thumbnailUrl: video.thumbnailUrl,
        outputSizeBytes: 0,
        width: 1080,
        height: 1920,
        frameSignature: [],
        status: 'draft',
        deduplicationReport: null,
        monetizationReport: null,
        reviewNotes: '',
        createdAt: new Date().toISOString(),
        renderedAt: null,
        approvedAt: null,
      };

      storage.addCut(cut);
      res.json({ cut, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Erro ao criar corte.');
    }
  });

  app.patch('/api/cuts/:id', (req, res) => {
    const existing = storage.getCut(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const video = storage.getVideo(existing.videoId);
    const maxDur = video ? video.durationSec : existing.endSec;

    const patch: Partial<CutRecord> = {};
    if (typeof req.body.title === 'string') patch.title = req.body.title.trim().slice(0, 160);
    if (typeof req.body.startSec === 'number' && Number.isFinite(req.body.startSec)) {
      patch.startSec = Math.max(0, Math.min(maxDur - 0.5, req.body.startSec));
    }
    if (typeof req.body.endSec === 'number' && Number.isFinite(req.body.endSec)) {
      const startRef = patch.startSec ?? existing.startSec;
      patch.endSec = Math.max(startRef + 0.5, Math.min(maxDur, req.body.endSec));
    }
    if (patch.startSec !== undefined || patch.endSec !== undefined) {
      patch.durationSec =
        Math.round(((patch.endSec ?? existing.endSec) - (patch.startSec ?? existing.startSec)) * 100) /
        100;
    }
    if (typeof req.body.cropPan === 'number' && Number.isFinite(req.body.cropPan)) {
      patch.cropPan = Math.max(-1, Math.min(1, req.body.cropPan));
    }
    if (typeof req.body.dynamicEditing === 'boolean') {
      patch.dynamicEditing = req.body.dynamicEditing;
    }
    if (typeof req.body.fastTransitions === 'boolean') {
      patch.fastTransitions = req.body.fastTransitions;
    }
    if (typeof req.body.coloredSubtitles === 'boolean') {
      patch.coloredSubtitles = req.body.coloredSubtitles;
    }
    if (
      typeof req.body.soundtrackMood === 'string' &&
      ['none', 'phonk_intense', 'electronic_beat'].includes(req.body.soundtrackMood)
    ) {
      patch.soundtrackMood = req.body.soundtrackMood as CutRecord['soundtrackMood'];
    }
    if (typeof req.body.reactionText === 'string') {
      patch.reactionText = req.body.reactionText.trim().slice(0, 100);
    }
    if (Array.isArray(req.body.captions)) {
      const sanitizedCaptions: CaptionSegment[] = req.body.captions
        .filter(
          (c: unknown): c is CaptionSegment =>
            Boolean(c) &&
            typeof (c as CaptionSegment).text === 'string' &&
            Number.isFinite(Number((c as CaptionSegment).startSec)) &&
            Number.isFinite(Number((c as CaptionSegment).endSec))
        )
        .slice(0, 120)
        .map((c: CaptionSegment, idx: number) => ({
          id: typeof c.id === 'string' ? c.id.slice(0, 40) : `cap-${idx}`,
          startSec: Math.max(0, Number(c.startSec)),
          endSec: Math.max(0.2, Number(c.endSec)),
          text: c.text.trim().slice(0, 160),
        }));
      patch.captions = sanitizedCaptions;
    }
    if (typeof req.body.narrationEnabled === 'boolean') {
      patch.narrationEnabled = req.body.narrationEnabled;
    }
    if (typeof req.body.narrationText === 'string') {
      patch.narrationText = req.body.narrationText.slice(0, 1000);
    }
    if (
      typeof req.body.narrationVoice === 'string' &&
      ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(req.body.narrationVoice)
    ) {
      patch.narrationVoice = req.body.narrationVoice;
    }
    if (typeof req.body.transcript === 'string') {
      patch.transcript = req.body.transcript.slice(0, 5000);
    }

    const updated = storage.updateCut(existing.id, patch);
    res.json({ cut: updated, db: storage.getState() });
  });

  app.post('/api/cuts/:id/render', heavyOperationLimiter, async (req, res) => {
    const existing = storage.getCut(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', onClose);
    try {
      assertVideoAuthorizedForProduction({
        videoId: existing.videoId,
        operation: 'POST /api/cuts/:id/render',
        sessionId: getAdminSessionId(req),
      });
      const updated = await renderAndReviewCut({
        cutId: req.params.id,
        sessionId: getAdminSessionId(req),
        signal: controller.signal,
      });
      res.json({ cut: updated, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Falha na renderização do corte.');
    } finally {
      res.off('close', onClose);
    }
  });

  app.post('/api/cuts/:id/review', (req, res) => {
    const cut = storage.getCut(req.params.id);
    if (!cut) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const decision = req.body?.decision as 'approved' | 'rejected';
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Decisão inválida.' });
      return;
    }

    if (decision === 'approved') {
      if (!cut.outputUrl || cut.outputSizeBytes <= 4096) {
        res.status(400).json({
          error: 'Não é possível aprovar um corte sem MP4 real renderizado e verificado.',
        });
        return;
      }
      const dedup = evaluateAntiDuplication(
        cut,
        storage.getState().cuts,
        storage.getState().settings
      );
      if (!dedup.passed) {
        const rejected = storage.updateCut(cut.id, {
          status: 'rejected',
          deduplicationReport: dedup,
          reviewNotes: `Bloqueado pelo sistema anti-duplicação: ${dedup.reason}`,
        });
        if (rejected) {
          syncCutToPublicationQueue(rejected, getAdminSessionId(req));
        }
        res.status(409).json({
          error: `Anti-duplicação bloqueou a aprovação: ${dedup.reason}`,
          cut: rejected,
          db: storage.getState(),
        });
        return;
      }
      let sourceEvidence;
      try {
        sourceEvidence = assertVideoAuthorizedForProduction({
          videoId: cut.videoId,
          operation: 'POST /api/cuts/:id/review',
          sessionId: getAdminSessionId(req),
        });
      } catch (guardErr) {
        sendErrorResponse(res, guardErr, 'Fonte sem direitos verificados.');
        return;
      }

      const monetization = evaluateMonetizationCompliance({
        cut: { ...cut, deduplicationReport: dedup },
        source: sourceEvidence.source,
        evidence: sourceEvidence.evidence,
      });
      if (!monetization.eligible) {
        const nextStatus = monetization.status === 'blocked' ? 'rejected' : 'review';
        const updatedBlock = storage.updateCut(cut.id, {
          status: nextStatus,
          deduplicationReport: dedup,
          monetizationReport: monetization,
          reviewNotes: `Conformidade de monetização (${monetization.status}): ${monetization.reason}`,
        });
        if (updatedBlock) {
          syncCutToPublicationQueue(updatedBlock, getAdminSessionId(req));
        }
        res.status(409).json({
          error: `Política de monetização bloqueou a aprovação: ${monetization.reason}`,
          cut: updatedBlock,
          db: storage.getState(),
        });
        return;
      }

      const approved = storage.updateCut(cut.id, {
        status: 'approved',
        deduplicationReport: dedup,
        monetizationReport: monetization,
        approvedAt: new Date().toISOString(),
        reviewNotes:
          (typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 500) : '') ||
          'Aprovado pelo operador após revisão de anti-duplicação e monetização.',
      });
      if (approved) {
        syncCutToPublicationQueue(approved, getAdminSessionId(req));
      }
      storage.addAgentLog({
        fromAgent: 'OPERADOR_HUMANO',
        toAgent: 'EXPORTADOR',
        taskId: `approve-${cut.id}`,
        action: 'APROVAR_CORTE',
        payloadSummary: `Corte "${cut.title}" aprovado (anti-duplicação + monetização OK) e liberado na Fila de Publicação YouTube Shorts.`,
        status: 'ok',
        latencyMs: 0,
      });
      res.json({ cut: approved, db: storage.getState() });
      return;
    }

    const rejected = storage.updateCut(cut.id, {
      status: 'rejected',
      reviewNotes:
        (typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 500) : '') ||
        'Rejeitado pelo operador.',
    });
    if (rejected) {
      syncCutToPublicationQueue(rejected, getAdminSessionId(req));
    }
    res.json({ cut: rejected, db: storage.getState() });
  });

  app.delete('/api/cuts/:id', (req, res) => {
    const cut = storage.getCut(req.params.id);
    if (!cut) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    for (const maybeUrl of [cut.outputUrl, cut.srtUrl, cut.narrationAudioUrl]) {
      if (!maybeUrl) continue;
      const fname = path.basename(maybeUrl);
      const p = resolveConfinedPath(OUTPUTS_DIR, fname);
      if (p && fs.existsSync(p)) fs.unlinkSync(p);
    }
    storage.deletePublicationByCutId(cut.id);
    storage.deleteCut(cut.id);
    res.json({ ok: true, db: storage.getState() });
  });

  // Multimodal Hermes Studio Chat (with strict magic-byte/polyglot validation + imageFile cleanup on error)
  app.post(
    '/api/hermes/chat',
    heavyOperationLimiter,
    uploadHermesMedia.fields([
      { name: 'image', maxCount: 1 },
      { name: 'audio', maxCount: 1 },
    ]),
    async (req, res) => {
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const imageFile = files?.image?.[0];
      const audioFile = files?.audio?.[0];
      let savedVoicePath: string | null = null;
      let succeeded = false;

      try {
        if (imageFile) {
          const imgExt = path.extname(imageFile.originalname || imageFile.filename).toLowerCase();
          const check = verifyFileMagicSignature(imageFile.path, 'image', imgExt);
          if (!check.valid) {
            res.status(400).json({ error: check.reason || 'Assinatura de imagem inválida.' });
            return;
          }
        }

        let voicePublicUrl: string | undefined;
        if (audioFile) {
          const audExt = path.extname(audioFile.originalname || audioFile.filename).toLowerCase();
          const check = verifyFileMagicSignature(audioFile.path, 'audio', audExt);
          if (!check.valid) {
            res.status(400).json({ error: check.reason || 'Assinatura de áudio inválida.' });
            return;
          }
          const voiceFilename = `user-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${audExt || '.webm'}`;
          savedVoicePath = path.join(VOICE_DIR, voiceFilename);
          fs.copyFileSync(audioFile.path, savedVoicePath);
          voicePublicUrl = `/api/media/voice/${voiceFilename}`;
        }

        const text = typeof req.body?.text === 'string' ? req.body.text : '';
        if (!text.trim() && !imageFile && !audioFile) {
          res.status(400).json({ error: 'Envie texto, áudio de microfone ou imagem.' });
          return;
        }

        const result = await handleHermesChat({
          text,
          imageFile: imageFile
            ? {
                path: imageFile.path,
                mimeType: imageFile.mimetype || 'image/jpeg',
                publicUrl: `/api/media/thumbs/${imageFile.filename}`,
              }
            : null,
          audioFile: audioFile
            ? {
                path: audioFile.path,
                mimeType: audioFile.mimetype || 'audio/webm',
                publicUrl: voicePublicUrl,
              }
            : null,
        });

        succeeded = true;
        res.json({ ...result, db: storage.getState() });
      } catch (err) {
        res.status(500).json({
          error: formatGeminiError(err),
        });
      } finally {
        if (audioFile && fs.existsSync(audioFile.path)) {
          fs.unlinkSync(audioFile.path);
        }
        if (!succeeded && savedVoicePath && fs.existsSync(savedVoicePath)) {
          fs.unlinkSync(savedVoicePath);
        }
        if (!succeeded && imageFile && fs.existsSync(imageFile.path)) {
          fs.unlinkSync(imageFile.path);
        }
      }
    }
  );

  app.post(
    '/api/hermes/voice-transcribe',
    heavyOperationLimiter,
    uploadHermesMedia.single('audio'),
    async (req, res) => {
      const audioFile = req.file;
      try {
        if (!audioFile) {
          res.status(400).json({ error: 'Nenhum áudio gravado recebido.' });
          return;
        }
        const audExt = path.extname(audioFile.originalname || audioFile.filename).toLowerCase();
        const check = verifyFileMagicSignature(audioFile.path, 'audio', audExt);
        if (!check.valid) {
          res.status(400).json({ error: check.reason || 'Assinatura de áudio inválida.' });
          return;
        }
        const transcript = await transcribeAudioFile(
          audioFile.path,
          audioFile.mimetype || 'audio/webm',
          'Transcreva o áudio gravado pelo microfone em português brasileiro natural, corrigindo pontuação.'
        );
        res.json({ transcript });
      } catch (err) {
        res.status(500).json({
          error: formatGeminiError(err),
        });
      } finally {
        if (audioFile && fs.existsSync(audioFile.path)) {
          fs.unlinkSync(audioFile.path);
        }
      }
    }
  );

  app.post('/api/hermes/clear', (_req, res) => {
    storage.clearHermesMessages();
    res.json({ db: storage.getState() });
  });

  // RADAR: Descoberta Multi-Conector Autônoma (Internet Archive + Wikimedia + YouTube API v3)
  app.post('/api/radar/search', heavyOperationLimiter, async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.slice(0, 140) : undefined;
      const result = await runRadarDiscovery(query, { sessionId: getAdminSessionId(req) });
      res.json({ ...result, db: storage.getState() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha na pesquisa do RADAR.';
      const isPolicyReject =
        msg.includes('Restrição de Monitoramento') ||
        msg.includes('fora do escopo permitido') ||
        msg.includes('não monitorado');
      res.status(isPolicyReject ? 400 : 500).json({
        error: msg,
        youtubeConfigured: isYouTubeConfigured(),
        db: storage.getState(),
      });
    }
  });

  // COMUNICAÇÃO EXTERNA: Diagnóstico SMTP / Gmail OAuth (somente admin autenticado)
  app.get('/api/communication/status', contactOperationLimiter, async (req, res) => {
    const base = getEmailIntegrationDiagnostics();
    if (req.query.verify === '1') {
      const verification = await verifySmtpTransport();
      res.json({ ...base, verification });
      return;
    }
    res.json(base);
  });

  app.get('/api/radar/sources', readStateLimiter, (req, res) => {
    try {
      const rawStatus = typeof req.query?.status === 'string' ? req.query.status.trim() : undefined;
      if (rawStatus && !ALL_VALID_AUDIT_STATUSES.has(rawStatus as RightsAuditStatus)) {
        res.status(400).json({
          error: `Status de auditoria inválido: "${rawStatus}". Valores aceitos: ${Array.from(ALL_VALID_AUDIT_STATUSES).join(', ')}.`,
        });
        return;
      }
      const status = rawStatus as RightsAuditStatus | undefined;
      const sources = status
        ? storage.getRadarSourcesByStatus(status)
        : (storage.getState().radarResults ?? []);
      res.json({ sources, count: sources.length, db: storage.getState() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Falha ao consultar fontes.' });
    }
  });

  app.get('/api/radar/sources/:id', readStateLimiter, (req, res) => {
    const source = storage.getRadarSource(req.params.id);
    if (!source) {
      res.status(404).json({ error: `Fonte "${req.params.id}" não encontrada no histórico do RADAR.` });
      return;
    }
    res.json({ source, db: storage.getState() });
  });

  // Registrar fonte manual (inicia sempre como pending_review até auditoria documental)
  app.post('/api/radar/sources/register', (req, res) => {
    try {
      const title = sanitizeUntrustedText(req.body?.title, 180);
      const channelTitle = sanitizeUntrustedText(req.body?.channelTitle, 120);
      const url = sanitizeUntrustedText(req.body?.url, 240) || 'https://youtube.com';
      if (title.length < 3 || channelTitle.length < 2) {
        res.status(400).json({
          error: 'Informe título da fonte e nome do canal/titular para registro.',
        });
        return;
      }
      const id = `manual-${crypto.randomUUID().slice(0, 8)}`;
      const entry: RadarResult = {
        id,
        title,
        channelTitle,
        publishedAt: new Date().toISOString(),
        durationText: sanitizeUntrustedText(req.body?.durationText, 24) || '00:00',
        durationSec: Math.max(0, Number(req.body?.durationSec) || 0),
        url,
        thumbnailUrl: '',
        isLive: false,
        mediaAccessStatus: 'youtube_link_only_requires_authorized_upload',
        accessNotice: 'Fonte registrada aguardando auditoria documental para liberação.',
        foundAt: new Date().toISOString(),
        rightsAuditStatus: 'pending_review',
        contactRecord: null,
        auditEvidence: [],
      };
      storage.saveRadarResults([entry]);
      res.json({ source: storage.getRadarSource(id), db: storage.getState() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao registrar fonte.' });
    }
  });

  // RADAR & CONTATO: Auditoria rigorosa de direitos (exige prova documental com SHA-256 para rights_verified)
  app.post('/api/radar/sources/:id/audit', heavyOperationLimiter, async (req, res) => {
    try {
      const existing = storage.getRadarSource(req.params.id);
      if (!existing) {
        res.status(404).json({ error: `Fonte "${req.params.id}" não encontrada para auditoria.` });
        return;
      }
      const manualEvidence = req.body?.manualEvidence;
      if (manualEvidence !== undefined && (typeof manualEvidence !== 'object' || manualEvidence === null)) {
        res.status(400).json({ error: 'Formato inválido para manualEvidence.' });
        return;
      }
      const result = await auditSourceRights(req.params.id, manualEvidence, {
        sessionId: getAdminSessionId(req),
      });
      res.json({
        source: result.source,
        evidence: result.evidence,
        db: storage.getState(),
      });
    } catch (err) {
      const msg = formatGeminiError(err);
      const isValidationError =
        msg.includes('inválid') ||
        msg.includes('obrigatóri') ||
        msg.includes('caracteres') ||
        msg.includes('SHA-256');
      res.status(isValidationError ? 400 : 500).json({ error: msg });
    }
  });

  app.post('/api/radar/sources/:id/revoke', (req, res) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const updated = revokeSourceRights(req.params.id, reason, getAdminSessionId(req));
      res.json({ source: updated, db: storage.getState() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao revogar direitos.';
      res.status(msg.includes('não encontrada') ? 404 : 400).json({ error: msg });
    }
  });

  // CONTATO: Preparar e (somente se SMTP_SEND_ENABLED=true E confirmSend=true) enviar solicitação
  app.post('/api/radar/sources/:id/contact', contactOperationLimiter, async (req, res) => {
    try {
      const existing = storage.getRadarSource(req.params.id);
      if (!existing) {
        res.status(404).json({ error: `Fonte "${req.params.id}" não encontrada para contato.` });
        return;
      }
      const { channelUrl, creatorEmail, customMessage, language, confirmSend, idempotencyKey } =
        req.body ?? {};
      if (language !== undefined && language !== 'pt' && language !== 'en') {
        res.status(400).json({ error: 'Idioma inválido. Utilize "pt" ou "en".' });
        return;
      }
      if (typeof creatorEmail === 'string' && creatorEmail.trim()) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(creatorEmail.trim())) {
          res.status(400).json({ error: 'Endereço de e-mail do criador inválido.' });
          return;
        }
      }
      const result = await generateAndSendContactInquiry(req.params.id, {
        manualRecipient:
          typeof creatorEmail === 'string' && creatorEmail.trim()
            ? creatorEmail.trim()
            : typeof channelUrl === 'string'
              ? channelUrl.trim()
              : undefined,
        manualMessage: typeof customMessage === 'string' ? customMessage : undefined,
        language,
        confirmSend: confirmSend === true,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
      });
      res.json({
        source: result.source,
        contact: result.contact,
        db: storage.getState(),
      });
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao registrar contato com o criador.',
      });
    }
  });

  // CONTATO: Monitoramento e interpretação de respostas (exige contato com status=sent e proveniência verificável)
  app.post('/api/radar/sources/:id/reply', heavyOperationLimiter, async (req, res) => {
    try {
      const existing = storage.getRadarSource(req.params.id);
      if (!existing) {
        res.status(404).json({ error: `Fonte "${req.params.id}" não encontrada para registro de resposta.` });
        return;
      }
      const replyText = typeof req.body?.replyText === 'string' ? req.body.replyText.trim() : '';
      if (!replyText) {
        res.status(400).json({ error: 'Envie o texto real da resposta recebida do criador.' });
        return;
      }
      const replyChannel = req.body?.replyChannel as ContactRecord['replyChannel'] | undefined;
      const replyReference =
        typeof req.body?.replyReference === 'string' ? req.body.replyReference.trim() : undefined;

      const result = await processContactReply(req.params.id, replyText, {
        replyChannel,
        replyReference,
      });
      res.json({
        source: result.source,
        contact: result.contact,
        interpretation: result.interpretation,
        db: storage.getState(),
      });
    } catch (err) {
      const msg = formatGeminiError(err);
      const isBadRequest =
        msg.includes('solicitação de contato prévia') ||
        msg.includes('status "sent"') ||
        msg.includes('rejeitada') ||
        msg.includes('vazio');
      res.status(isBadRequest ? 400 : 500).json({ error: msg });
    }
  });

  // VERIFICADOR: Validação jurídica/documental automática em repositório aberto oficial
  app.post('/api/radar/sources/:id/verify', heavyOperationLimiter, async (req, res) => {
    try {
      const result = await verifySourceLicenseAutonomous(req.params.id, {
        sessionId: getAdminSessionId(req),
      });
      res.json({ ...result, db: storage.getState() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao verificar licença da fonte.';
      res.status(msg.includes('não encontrada') ? 404 : 400).json({ error: msg });
    }
  });

  // AQUISIÇÃO: Download legal automático exclusivo para fontes rights_verified
  app.post('/api/radar/sources/:id/acquire', heavyOperationLimiter, async (req, res) => {
    try {
      const result = await acquireVerifiedSourceVideo(req.params.id, {
        sessionId: getAdminSessionId(req),
      });
      res.json({ ...result, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Falha na aquisição legal da mídia.');
    }
  });

  // RADAR + VERIFICADOR + AQUISIÇÃO + CONTATO: Ciclo Autônomo (prepara rascunhos sem disparo SMTP automático)
  app.post('/api/radar/autonomous-cycle', heavyOperationLimiter, async (req, res) => {
    try {
      const { query, autoContactCandidates, autoAcquireVerified, maxSourcesToAcquire } = req.body ?? {};
      const report = await executeAutonomousRadarCycle({
        query: typeof query === 'string' ? query.slice(0, 140) : undefined,
        maxContactsToDispatch: autoContactCandidates ? 3 : 1,
        autoAcquireVerified: autoAcquireVerified !== false,
        maxSourcesToAcquire:
          typeof maxSourcesToAcquire === 'number' && Number.isFinite(maxSourcesToAcquire)
            ? maxSourcesToAcquire
            : 1,
        sessionId: getAdminSessionId(req),
      });
      res.json({ report, db: storage.getState() });
    } catch (err) {
      res.status(500).json({
        error: formatGeminiError(err),
      });
    }
  });

  // HERMES Single-Command Central Orchestration
  app.post('/api/hermes/orchestrate', heavyOperationLimiter, async (req, res) => {
    try {
      const { command, videoId, radarQuery, enableNarration, skipRadar } = req.body as {
        command?: string;
        videoId?: string;
        radarQuery?: string;
        enableNarration?: boolean;
        skipRadar?: boolean;
      };
      const defaultNarration = storage.getState().settings.alwaysUseAiNarration ?? true;
      const result = await orchestrateFactoryFlow({
        command: typeof command === 'string' ? command.slice(0, 500) : undefined,
        videoId: typeof videoId === 'string' ? videoId : undefined,
        radarQuery: typeof radarQuery === 'string' ? radarQuery.slice(0, 140) : undefined,
        enableNarration:
          typeof enableNarration === 'boolean' ? enableNarration : defaultNarration,
        skipRadar: Boolean(skipRadar),
        sessionId: getAdminSessionId(req),
      });
      res.json({ ...result, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Falha na orquestração.');
    }
  });

  // Autonomous Agents & Sandbox Self-Improvement (admin-only)
  app.post('/api/agents', heavyOperationLimiter, async (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
      const role = typeof req.body?.role === 'string' ? req.body.role.trim().slice(0, 120) : '';
      const objective =
        typeof req.body?.objective === 'string' ? req.body.objective.trim().slice(0, 400) : '';
      if (!name || !role || !objective) {
        res.status(400).json({ error: 'Preencha nome, papel e objetivo do novo agente.' });
        return;
      }
      const agent = await createAutonomousAgent({ name, role, objective });
      res.json({ agent, db: storage.getState() });
    } catch (err) {
      const msg = formatGeminiError(err);
      res.status(msg.includes('inválido') ? 400 : 500).json({ error: msg });
    }
  });

  app.get('/api/hermes/daily-briefing', readStateLimiter, (_req, res) => {
    res.json(buildDailyVirtualMemoryReport());
  });

  app.post('/api/agents/:id/propose-upgrade', heavyOperationLimiter, async (req, res) => {
    try {
      const focus =
        typeof req.body?.focus === 'string' ? req.body.focus.trim().slice(0, 360) : undefined;
      const agent = await proposeAgentImprovement(req.params.id, focus);
      res.json({ agent, db: storage.getState() });
    } catch (err) {
      const msg = formatGeminiError(err);
      res.status(msg.includes('não encontrado') ? 404 : 500).json({ error: msg });
    }
  });

  app.post('/api/agents/:id/test-upgrade', heavyOperationLimiter, async (req, res) => {
    try {
      const scenario = typeof req.body?.scenario === 'string' ? req.body.scenario.slice(0, 500) : undefined;
      const agent = await testAgentUpgradeIsolated(req.params.id, scenario);
      res.json({ agent, db: storage.getState() });
    } catch (err) {
      const msg = formatGeminiError(err);
      res.status(msg.includes('não encontrad') ? 404 : 500).json({ error: msg });
    }
  });

  app.post('/api/agents/:id/approve-upgrade', (req, res) => {
    if (typeof req.body?.approve !== 'boolean') {
      res.status(400).json({ error: 'Informe approve como booleano (true/false).' });
      return;
    }
    try {
      const agent = approveAgentUpgradeHuman(
        req.params.id,
        req.body.approve,
        getAdminSessionId(req)
      );
      res.json({ agent, db: storage.getState() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao processar aprovação.',
      });
    }
  });

  app.patch('/api/settings', (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Payload de configurações inválido.' });
      return;
    }

    const sanitizedPatch: Partial<StudioSettings> = {};

    if (body.maxTimestampOverlap !== undefined) {
      const val = Number(body.maxTimestampOverlap);
      if (!Number.isFinite(val) || val < 0.05 || val > 0.5) {
        res.status(400).json({ error: 'maxTimestampOverlap deve estar entre 0.05 e 0.50.' });
        return;
      }
      sanitizedPatch.maxTimestampOverlap = val;
    }

    if (body.maxTranscriptSimilarity !== undefined) {
      const val = Number(body.maxTranscriptSimilarity);
      if (!Number.isFinite(val) || val < 0.3 || val > 0.9) {
        res.status(400).json({ error: 'maxTranscriptSimilarity deve estar entre 0.30 e 0.90.' });
        return;
      }
      sanitizedPatch.maxTranscriptSimilarity = val;
    }

    if (body.maxSceneSimilarity !== undefined) {
      const val = Number(body.maxSceneSimilarity);
      if (!Number.isFinite(val) || val < 0.5 || val > 0.95) {
        res.status(400).json({ error: 'maxSceneSimilarity deve estar entre 0.50 e 0.95.' });
        return;
      }
      sanitizedPatch.maxSceneSimilarity = val;
    }

    if (body.defaultNarratorVoice !== undefined) {
      if (!['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(body.defaultNarratorVoice)) {
        res.status(400).json({ error: 'Voz padrão de narração inválida.' });
        return;
      }
      sanitizedPatch.defaultNarratorVoice = body.defaultNarratorVoice;
    }

    if (body.subtitleFontSize !== undefined) {
      const val = Number(body.subtitleFontSize);
      if (!Number.isFinite(val) || val < 28 || val > 96) {
        res.status(400).json({ error: 'subtitleFontSize deve estar entre 28 e 96.' });
        return;
      }
      sanitizedPatch.subtitleFontSize = Math.round(val);
    }

    if (body.maxStorageBytes !== undefined) {
      const val = Number(body.maxStorageBytes);
      if (!Number.isFinite(val) || val < 50 * 1024 * 1024 || val > 100 * 1024 * 1024 * 1024) {
        res.status(400).json({ error: 'maxStorageBytes deve estar entre 50 MB e 100 GB.' });
        return;
      }
      sanitizedPatch.maxStorageBytes = Math.round(val);
    }

    if (typeof body.autoRunReview === 'boolean') {
      sanitizedPatch.autoRunReview = body.autoRunReview;
    }

    if (body.targetShortDurationSec !== undefined) {
      const val = Number(body.targetShortDurationSec);
      if (!Number.isFinite(val) || val < 15 || val > 60) {
        res.status(400).json({ error: 'targetShortDurationSec deve estar entre 15 e 60 segundos (teto YouTube Shorts).' });
        return;
      }
      sanitizedPatch.targetShortDurationSec = Math.round(val);
    }

    if (body.productionStrategy !== undefined) {
      if (body.productionStrategy !== 'mix_inteligente') {
        res.status(400).json({ error: 'Estratégia inválida. Utilize mix_inteligente.' });
        return;
      }
      sanitizedPatch.productionStrategy = 'mix_inteligente';
    }

    if (typeof body.autonomousPipeline24h === 'boolean') {
      sanitizedPatch.autonomousPipeline24h = body.autonomousPipeline24h;
    }

    if (typeof body.alwaysUseAiNarration === 'boolean') {
      sanitizedPatch.alwaysUseAiNarration = body.alwaysUseAiNarration;
    }

    if (body.defaultSoundtrackMood !== undefined) {
      if (!['none', 'phonk_intense', 'electronic_beat'].includes(body.defaultSoundtrackMood)) {
        res.status(400).json({ error: 'defaultSoundtrackMood inválido.' });
        return;
      }
      sanitizedPatch.defaultSoundtrackMood = body.defaultSoundtrackMood;
    }

    if (body.firebaseConfig && typeof body.firebaseConfig === 'object') {
      const currentFb = storage.getState().settings.firebaseConfig;
      sanitizedPatch.firebaseConfig = {
        ...currentFb,
        enabled:
          typeof body.firebaseConfig.enabled === 'boolean'
            ? body.firebaseConfig.enabled
            : currentFb.enabled,
        projectId:
          typeof body.firebaseConfig.projectId === 'string'
            ? body.firebaseConfig.projectId.trim().slice(0, 120)
            : currentFb.projectId,
        storageBucket:
          typeof body.firebaseConfig.storageBucket === 'string'
            ? body.firebaseConfig.storageBucket.trim().slice(0, 160)
            : currentFb.storageBucket,
      };
    }

    if (typeof body.virtualMemoryAuthorized === 'boolean') {
      sanitizedPatch.virtualMemoryAuthorized = body.virtualMemoryAuthorized;
    }

    if (body.studioTimezone !== undefined) {
      const tz = typeof body.studioTimezone === 'string' ? body.studioTimezone.trim() : '';
      let validTz = false;
      if (tz && tz.length <= 80) {
        try {
          new Intl.DateTimeFormat('pt-BR', { timeZone: tz }).format(new Date());
          validTz = true;
        } catch {
          validTz = false;
        }
      }
      if (!validTz) {
        res.status(400).json({ error: 'Fuso horário inválido (ex: America/Sao_Paulo).' });
        return;
      }
      sanitizedPatch.studioTimezone = tz;
    }

    const prevMemoryAuth = storage.getState().settings.virtualMemoryAuthorized !== false;
    const updated = storage.updateSettings(sanitizedPatch);
    if (
      typeof body.virtualMemoryAuthorized === 'boolean' &&
      body.virtualMemoryAuthorized !== prevMemoryAuth
    ) {
      storage.addAgentLog({
        fromAgent: 'OPERADOR_HUMANO',
        toAgent: 'HERMES',
        taskId: `vmem-${Date.now()}`,
        action: 'ATUALIZAR_MEMORIA_VIRTUAL',
        payloadSummary: body.virtualMemoryAuthorized
          ? 'Memória virtual e acesso aos eventos diários AUTORIZADOS para Hermes.'
          : 'Memória virtual e histórico diário BLOQUEADOS para Hermes.',
        status: body.virtualMemoryAuthorized ? 'ok' : 'warning',
        latencyMs: 0,
      });
    }
    if (typeof body.autonomousPipeline24h === 'boolean') {
      const sid = getAdminSessionId(req);
      if (body.autonomousPipeline24h) {
        factoryAutomation.start({ sessionId: sid, runImmediateTick: false });
      } else {
        factoryAutomation.stop('Automação contínua desativada nas configurações.', sid);
      }
    }
    res.json({ settings: updated, db: storage.getState() });
  });

  // =========================================================================
  // AUTONOMOUS FACTORY 24H + PRODUCTION & YOUTUBE SHORTS PUBLICATION QUEUES
  // =========================================================================
  app.get('/api/factory/status', readStateLimiter, (_req, res) => {
    res.json({ ...factoryAutomation.getStatus(), db: storage.getState() });
  });

  app.post('/api/factory/start', (req, res) => {
    const rawInterval = req.body?.pollIntervalMs;
    const pollIntervalMs =
      typeof rawInterval === 'number' && Number.isFinite(rawInterval) ? rawInterval : undefined;
    const runImmediateTick = req.body?.runImmediateTick !== false;
    const automationState = factoryAutomation.start({
      sessionId: getAdminSessionId(req),
      pollIntervalMs,
      runImmediateTick,
    });
    res.json({ automationState, db: storage.getState() });
  });

  app.post('/api/factory/pause', (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const automationState = factoryAutomation.pause(reason, getAdminSessionId(req));
    res.json({ automationState, db: storage.getState() });
  });

  app.post('/api/factory/resume', (req, res) => {
    const runImmediateTick = req.body?.runImmediateTick !== false;
    const automationState = factoryAutomation.resume({
      sessionId: getAdminSessionId(req),
      runImmediateTick,
    });
    res.json({ automationState, db: storage.getState() });
  });

  app.post('/api/factory/stop', (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const automationState = factoryAutomation.stop(reason, getAdminSessionId(req));
    res.json({ automationState, db: storage.getState() });
  });

  app.post('/api/factory/tick', heavyOperationLimiter, async (req, res) => {
    try {
      const forceRadar = Boolean(req.body?.forceRadar);
      const tickResult = await factoryAutomation.runSingleTick({
        forceRadar,
        trigger: 'manual',
        sessionId: getAdminSessionId(req),
      });
      res.json({ ...tickResult, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Falha ao executar ciclo da fábrica autônoma.');
    }
  });

  app.post('/api/production-queue/enqueue', (req, res) => {
    try {
      const videoId = typeof req.body?.videoId === 'string' ? req.body.videoId.trim() : '';
      if (!videoId) {
        res.status(400).json({ error: 'Informe videoId para enfileirar produção.' });
        return;
      }
      const defaultNarration = storage.getState().settings.alwaysUseAiNarration ?? true;
      const enableNarration =
        typeof req.body?.enableNarration === 'boolean'
          ? req.body.enableNarration
          : defaultNarration;
      const force = Boolean(req.body?.force);
      const result = factoryAutomation.enqueueVideo(videoId, {
        enableNarration,
        force,
        sessionId: getAdminSessionId(req),
      });
      res.json({ ...result, db: storage.getState() });
    } catch (err) {
      sendErrorResponse(res, err, 'Não foi possível enfileirar o vídeo na fila de produção.');
    }
  });

  app.post('/api/production-queue/:id/retry', (req, res) => {
    try {
      const job = factoryAutomation.retryJob(req.params.id, getAdminSessionId(req));
      res.json({ job, db: storage.getState() });
    } catch (err) {
      if (err instanceof RightsGuardError) {
        sendErrorResponse(res, err, 'Direitos da fonte pendentes.');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Falha ao re-enfileirar job.';
      res.status(msg.includes('não encontrado') ? 404 : 400).json({ error: msg });
    }
  });

  app.delete('/api/production-queue/:id', (req, res) => {
    const job = storage.getProductionJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job de produção não encontrado.' });
      return;
    }
    if (job.status === 'analyzing' || job.status === 'rendering') {
      res.status(409).json({
        error: 'Não é possível remover um job enquanto está em execução ativa no pipeline.',
      });
      return;
    }
    storage.deleteProductionJob(job.id);
    res.json({ ok: true, db: storage.getState() });
  });

  app.get('/api/publication-queue', readStateLimiter, (_req, res) => {
    res.json({
      items: storage.getPublicationQueue(),
      youtubeReadiness: getYoutubePublicationReadiness(),
      db: storage.getState(),
    });
  });

  app.post('/api/publication-queue/:id/decision', (req, res) => {
    const item = storage.getPublicationItem(req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Item da fila de publicação não encontrado.' });
      return;
    }
    const decision = req.body?.decision as 'approve' | 'reject';
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decisão inválida. Utilize "approve" ou "reject".' });
      return;
    }

    const cut = storage.getCut(item.cutId);
    if (!cut) {
      res.status(404).json({ error: 'Corte associado a este item não foi encontrado.' });
      return;
    }

    if (decision === 'approve') {
      let authBundle;
      try {
        authBundle = assertVideoAuthorizedForProduction({
          videoId: item.videoId,
          operation: 'POST /api/publication-queue/:id/decision',
          sessionId: getAdminSessionId(req),
        });
      } catch (guardErr) {
        sendErrorResponse(res, guardErr, 'Fonte sem direitos verificados.');
        return;
      }

      if (!cut.outputUrl || cut.outputSizeBytes <= 4096) {
        res.status(400).json({
          error: 'O Short não possui MP4 válido renderizado para aprovação.',
        });
        return;
      }

      const dedup =
        cut.deduplicationReport ??
        evaluateAntiDuplication(cut, storage.getState().cuts, storage.getState().settings);
      const monetization = evaluateMonetizationCompliance({
        cut: { ...cut, deduplicationReport: dedup },
        source: authBundle.source,
        evidence: authBundle.evidence,
      });
      if (!monetization.eligible) {
        storage.updateCut(cut.id, {
          deduplicationReport: dedup,
          monetizationReport: monetization,
          status: monetization.status === 'blocked' ? 'rejected' : cut.status,
          reviewNotes: monetization.reason,
        });
        storage.updatePublicationItem(item.id, {
          status: monetization.status === 'blocked' ? 'rejected' : 'awaiting_approval',
          monetizationStatus: monetization.status,
          monetizationSummary: monetization.reason,
          notes: `Bloqueado pelas normas de monetização: ${monetization.reason}`,
        });
        res.status(409).json({
          error: `Publicação bloqueada pelas normas de monetização e uso aceitável: ${monetization.reason}`,
          db: storage.getState(),
        });
        return;
      }

      const nextTitle =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? sanitizeUntrustedText(req.body.title, 100)
          : item.title;
      const nextDesc =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? sanitizeUntrustedText(req.body.description, 1500)
          : item.description;
      const nextTags = Array.isArray(req.body?.tags)
        ? req.body.tags
            .filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t: string) => sanitizeUntrustedText(t, 40))
            .slice(0, 15)
        : item.tags;

      storage.updateCut(cut.id, {
        status: 'approved',
        deduplicationReport: dedup,
        monetizationReport: monetization,
        approvedAt: cut.approvedAt ?? new Date().toISOString(),
        reviewNotes: 'Autorizado pelo proprietário na Fila de Publicação YouTube Shorts.',
      });

      const readiness = getYoutubePublicationReadiness();
      const updated = storage.updatePublicationItem(item.id, {
        status: 'ready_to_publish',
        title: nextTitle,
        description: nextDesc,
        tags: nextTags,
        youtubeOAuthConfigured: readiness.configured,
        authorizedByOwnerAt: new Date().toISOString(),
        authorizedBySessionId: getAdminSessionId(req) ?? 'admin-session',
        monetizationStatus: monetization.status,
        monetizationSummary: monetization.reason,
        notes: readiness.configured
          ? 'Autorizado pelo proprietário. Pronto para publicação controlada via OAuth youtube.upload.'
          : 'Autorizado pelo proprietário e organizado na Fila de Publicação. Aguarda credencial OAuth youtube.upload para envio direto ou download MP4 manual.',
      });

      storage.addAgentLog({
        fromAgent: 'OPERADOR_HUMANO',
        toAgent: 'ENTREGADOR',
        taskId: `pub-approve-${item.id}`,
        action: 'AUTORIZAR_FILA_PUBLICACAO',
        payloadSummary: `Short "${nextTitle}" autorizado na Fila de Publicação YouTube Shorts (sem disparo externo automático).`,
        status: 'ok',
        latencyMs: 0,
      });

      res.json({ item: updated, youtubeReadiness: readiness, db: storage.getState() });
      return;
    }

    storage.updateCut(cut.id, {
      status: 'rejected',
      reviewNotes:
        (typeof req.body?.notes === 'string' ? sanitizeUntrustedText(req.body.notes, 300) : '') ||
        'Rejeitado na Fila de Publicação YouTube Shorts.',
    });
    const updated = storage.updatePublicationItem(item.id, {
      status: 'rejected',
      notes:
        (typeof req.body?.notes === 'string' ? sanitizeUntrustedText(req.body.notes, 300) : '') ||
        'Rejeitado pelo proprietário antes da publicação.',
    });
    res.json({ item: updated, youtubeReadiness: getYoutubePublicationReadiness(), db: storage.getState() });
  });

  // Multer & API error handler (never leaks stack traces)
  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err instanceof RightsGuardError || err instanceof ConflictError || err instanceof TimeoutError) {
        sendErrorResponse(res, err, 'Erro de validação.');
        return;
      }
      const message = err instanceof Error ? err.message : 'Erro na requisição.';
      res.status(400).json({ error: message });
    }
  );

  // CRITICAL: Guard BEFORE Vite dev middleware or static serving to prevent reading /data/*, /server*, /.env*, /@fs/*, etc.
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    if (isBlockedInternalRequest(req.originalUrl || req.url)) {
      res.status(403).json({ error: 'Acesso negado a recurso interno.' });
      return;
    }
    next();
  });

  let vite: ViteDevServer | null = null;
  if (enableVite) {
    // HMR is disabled in AI Studio iframe; serve a clean non-WebSocket @vite/client shim
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
export class ErrorOverlay extends HTMLElement {}
if (globalThis.customElements && !globalThis.customElements.get('vite-error-overlay')) {
  globalThis.customElements.define('vite-error-overlay', ErrorOverlay);
}
export function createHotContext() {
  return {
    accept() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
    data: {},
  };
}
export function updateStyle(id, content) {
  let style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (style) style.remove();
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
`.trimStart());
    });

    vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { dotfiles: 'deny' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, vite };
}

export async function startServer() {
  const PORT = 3000;
  const { app } = await createApp();
  factoryAutomation.init();
  const ff = await checkFfmpegDiagnostics();
  const readinessFlags = {
    ffmpegAvailable: ff.ffmpegAvailable,
    geminiConfigured: isGeminiConfigured(),
    youtubeApiKeyConfigured: isYouTubeConfigured(),
    youtubeUploadOAuthConfigured: getYoutubePublicationReadiness().configured,
    sessionSecretConfigured: (process.env.SESSION_SECRET || '').trim().length >= 16,
    smtpSendEnabled: getEmailIntegrationDiagnostics().sendEnabled ?? false,
    maxConcurrentFfmpegJobs: ffmpegSemaphore.getMaxConcurrent(),
    automationMode: storage.getAutomationState().mode,
  };
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`FÁBRICA DE CORTES GTA 6 DARK server listening on http://0.0.0.0:${PORT}`);
    console.log(`[BOOT] Readiness: ${JSON.stringify(readinessFlags)}`);
  });
  const liveWss = attachLiveVoiceWebSocket(httpServer);
  httpServer.requestTimeout = 10 * 60 * 1000;
  httpServer.headersTimeout = 10 * 60 * 1000;
  const handleShutdown = () => {
    factoryAutomation.shutdown();
    liveWss.close();
  };
  process.once('SIGTERM', handleShutdown);
  process.once('SIGINT', handleShutdown);
  return httpServer;
}

const isMainEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  startServer();
}
