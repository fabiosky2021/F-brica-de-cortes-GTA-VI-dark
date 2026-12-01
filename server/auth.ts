import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { DATA_DIR, ensureDirectories } from './storage.ts';

const AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');
const SESSIONS_STATE_FILE = path.join(DATA_DIR, 'sessions-state.json');
const SESSION_COOKIE_NAME = 'hermes_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

// Ephemeral fallback signing key when SESSION_SECRET is not provided in environment
const RUNTIME_SIGNING_SECRET = crypto.randomBytes(32);

interface StoredAdminAuth {
  salt: string;
  passwordHash: string;
  claimedAt: string;
}

export interface SessionPayload {
  sid: string;
  role: 'admin';
  gen: number;
  iat: number;
  exp: number;
}

export interface ActiveSessionRecord {
  sid: string;
  iat: number;
  exp: number;
  ip?: string;
  userAgent?: string;
}

interface PersistentSessionState {
  sessionGeneration: number;
  revokedSessions: Record<string, number>; // sid -> expMs
  activeSessions: Record<string, ActiveSessionRecord>;
}

export interface AuthenticatedRequest extends Request {
  adminSession?: SessionPayload;
}

const failedLoginTracker = new Map<string, { count: number; resetAt: number }>();

function readSessionsState(): PersistentSessionState {
  const defaultState: PersistentSessionState = {
    sessionGeneration: 1,
    revokedSessions: {},
    activeSessions: {},
  };
  if (!fs.existsSync(SESSIONS_STATE_FILE)) {
    return defaultState;
  }
  try {
    const raw = fs.readFileSync(SESSIONS_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistentSessionState>;
    const now = Date.now();
    const cleanedRevoked: Record<string, number> = {};
    if (parsed.revokedSessions && typeof parsed.revokedSessions === 'object') {
      for (const [sid, exp] of Object.entries(parsed.revokedSessions)) {
        if (typeof exp === 'number' && exp > now) {
          cleanedRevoked[sid] = exp;
        }
      }
    }
    const cleanedActive: Record<string, ActiveSessionRecord> = {};
    if (parsed.activeSessions && typeof parsed.activeSessions === 'object') {
      for (const [sid, rec] of Object.entries(parsed.activeSessions)) {
        if (rec && typeof rec.exp === 'number' && rec.exp > now && !cleanedRevoked[sid]) {
          cleanedActive[sid] = rec;
        }
      }
    }
    return {
      sessionGeneration:
        typeof parsed.sessionGeneration === 'number' && parsed.sessionGeneration >= 1
          ? Math.floor(parsed.sessionGeneration)
          : 1,
      revokedSessions: cleanedRevoked,
      activeSessions: cleanedActive,
    };
  } catch {
    return defaultState;
  }
}

function writeSessionsState(state: PersistentSessionState): void {
  ensureDirectories();
  const now = Date.now();
  const prunedRevoked: Record<string, number> = {};
  for (const [sid, exp] of Object.entries(state.revokedSessions)) {
    if (typeof exp === 'number' && exp > now) {
      prunedRevoked[sid] = exp;
    }
  }
  const activeEntries = Object.entries(state.activeSessions)
    .filter(([, rec]) => rec.exp > now && !prunedRevoked[rec.sid])
    .sort(([, a], [, b]) => b.iat - a.iat)
    .slice(0, 100);
  const prunedActive: Record<string, ActiveSessionRecord> = {};
  for (const [sid, rec] of activeEntries) {
    prunedActive[sid] = rec;
  }

  const nextState: PersistentSessionState = {
    sessionGeneration: state.sessionGeneration,
    revokedSessions: prunedRevoked,
    activeSessions: prunedActive,
  };

  const tmpPath = `${SESSIONS_STATE_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, SESSIONS_STATE_FILE);
  try {
    fs.chmodSync(SESSIONS_STATE_FILE, 0o600);
  } catch {
    // Ignore on filesystems that disallow chmod
  }
}

function getSigningKey(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }
  return RUNTIME_SIGNING_SECRET;
}

function getEnvPasscode(): string | null {
  const raw = process.env.ADMIN_PASSCODE?.trim();
  if (!raw || raw === 'MY_ADMIN_PASSCODE') return null;
  return raw;
}

function readStoredAuth(): StoredAdminAuth | null {
  if (!fs.existsSync(AUTH_FILE)) return null;
  try {
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminAuth>;
    if (
      typeof parsed.salt === 'string' &&
      typeof parsed.passwordHash === 'string' &&
      parsed.salt.length >= 16 &&
      parsed.passwordHash.length >= 64
    ) {
      return {
        salt: parsed.salt,
        passwordHash: parsed.passwordHash,
        claimedAt: parsed.claimedAt || new Date().toISOString(),
      };
    }
  } catch {
    return null;
  }
  return null;
}

function writeStoredAuth(record: StoredAdminAuth): void {
  ensureDirectories();
  const tmpPath = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, AUTH_FILE);
  try {
    fs.chmodSync(AUTH_FILE, 0o600);
  } catch {
    // Ignore on filesystems that don't support chmod
  }
}

export function getAuthStatusState(): {
  envPasscodeConfigured: boolean;
  needsSetup: boolean;
} {
  const envPass = getEnvPasscode();
  if (envPass) {
    return { envPasscodeConfigured: true, needsSetup: false };
  }
  const stored = readStoredAuth();
  return { envPasscodeConfigured: false, needsSetup: !stored };
}

function timingSafeCompareStr(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function verifyAdminPasscode(candidate: string): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 256) {
    return false;
  }
  const envPass = getEnvPasscode();
  if (envPass) {
    return timingSafeCompareStr(candidate, envPass);
  }
  const stored = readStoredAuth();
  if (!stored) {
    return false;
  }
  const derived = crypto.scryptSync(candidate, stored.salt, 64);
  const expected = Buffer.from(stored.passwordHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function claimInitialAdminPasscode(passcode: string): { ok: boolean; error?: string } {
  const status = getAuthStatusState();
  if (!status.needsSetup) {
    return { ok: false, error: 'A senha administrativa já está configurada no servidor.' };
  }
  if (typeof passcode !== 'string' || passcode.length < 8 || passcode.length > 128) {
    return {
      ok: false,
      error: 'A senha administrativa deve conter entre 8 e 128 caracteres.',
    };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  writeStoredAuth({
    salt,
    passwordHash,
    claimedAt: new Date().toISOString(),
  });
  return { ok: true };
}

export function issueSessionToken(meta?: {
  ip?: string;
  userAgent?: string;
}): { token: string; expiresAt: string; payload: SessionPayload } {
  const state = readSessionsState();
  const now = Date.now();
  const payload: SessionPayload = {
    sid: crypto.randomUUID(),
    role: 'admin',
    gen: state.sessionGeneration,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  state.activeSessions[payload.sid] = {
    sid: payload.sid,
    iat: payload.iat,
    exp: payload.exp,
    ip: meta?.ip?.slice(0, 64),
    userAgent: meta?.userAgent?.slice(0, 140),
  };
  writeSessionsState(state);

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningKey())
    .update(payloadB64)
    .digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt: new Date(payload.exp).toISOString(),
    payload,
  };
}

export function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (
      !parsed ||
      typeof parsed.sid !== 'string' ||
      parsed.role !== 'admin' ||
      typeof parsed.gen !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    const state = readSessionsState();
    if (
      Date.now() > parsed.exp ||
      parsed.gen !== state.sessionGeneration ||
      Boolean(state.revokedSessions[parsed.sid])
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token?: string | null): boolean {
  const payload = verifySessionToken(token);
  if (!payload) return false;
  const state = readSessionsState();
  state.revokedSessions[payload.sid] = payload.exp;
  delete state.activeSessions[payload.sid];
  writeSessionsState(state);
  return true;
}

export function revokeSessionById(sid: string): boolean {
  if (!sid || typeof sid !== 'string') return false;
  const state = readSessionsState();
  const existing = state.activeSessions[sid];
  state.revokedSessions[sid] = existing?.exp ?? Date.now() + SESSION_TTL_MS;
  delete state.activeSessions[sid];
  writeSessionsState(state);
  return true;
}

export function rotateSessionGeneration(): number {
  const state = readSessionsState();
  state.sessionGeneration += 1;
  state.activeSessions = {};
  state.revokedSessions = {};
  writeSessionsState(state);
  return state.sessionGeneration;
}

export function listActiveSessions(currentSid?: string): Array<{
  sid: string;
  issuedAt: string;
  expiresAt: string;
  ip?: string;
  userAgent?: string;
  current: boolean;
}> {
  const state = readSessionsState();
  return Object.values(state.activeSessions)
    .sort((a, b) => b.iat - a.iat)
    .map((s) => ({
      sid: s.sid,
      issuedAt: new Date(s.iat).toISOString(),
      expiresAt: new Date(s.exp).toISOString(),
      ip: s.ip,
      userAgent: s.userAgent,
      current: currentSid === s.sid,
    }));
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractSessionFromRequest(req: Request): {
  payload: SessionPayload | null;
  viaBearer: boolean;
  rawToken: string | null;
} {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifySessionToken(token);
    return { payload, viaBearer: true, rawToken: token };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const payload = verifySessionToken(cookieToken);
    return { payload, viaBearer: false, rawToken: cookieToken };
  }
  return { payload: null, viaBearer: false, rawToken: null };
}

function isRequestHttps(req: Request): boolean {
  if (req.secure) return true;
  const trustProxy = Boolean(req.app?.get('trust proxy'));
  if (!trustProxy) return false;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwardedProto === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const encoded = encodeURIComponent(token);
  if (isRequestHttps(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encoded}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAge}`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encoded}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`
    );
  }
}

export function clearSessionCookie(req: Request, res: Response): void {
  if (isRequestHttps(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
    );
  }
}

function getConfiguredAppHost(): string | null {
  const raw = (process.env.APP_URL || process.env.PUBLIC_URL || '').trim();
  if (!raw) return null;
  try {
    return new URL(raw).host.toLowerCase();
  } catch {
    return null;
  }
}

function getAllowedHosts(req: Request): Set<string> {
  const allowed = new Set<string>();
  const directHost = String(req.headers.host || '').trim().toLowerCase();
  if (directHost) {
    allowed.add(directHost);
  }
  const appHost = getConfiguredAppHost();
  if (appHost) {
    allowed.add(appHost);
  }
  const trustProxy = Boolean(req.app?.get('trust proxy'));
  if (trustProxy) {
    const xfHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (xfHost) {
      allowed.add(xfHost);
    }
  }
  return allowed;
}

export function isSameOriginMutation(req: Request): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '')
    .trim()
    .toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const allowedHosts = getAllowedHosts(req);
  if (allowedHosts.size === 0) return false;

  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.length > 0) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer.length > 0) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return allowedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  // Sem Origin/Referer: só permite quando há cabeçalho customizado X-Requested-With
  // (bloqueado em formulários HTML simples cross-site)
  return req.headers['x-requested-with'] === 'XMLHttpRequest';
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const { payload, viaBearer } = extractSessionFromRequest(req);
  if (!payload) {
    res.status(401).json({
      error: 'Autenticação administrativa obrigatória para acessar este recurso.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }

  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (isMutating && !viaBearer && !isSameOriginMutation(req)) {
    res.status(403).json({
      error: 'Validação de origem/CSRF falhou para requisição autenticada por cookie.',
      code: 'CSRF_VALIDATION_FAILED',
    });
    return;
  }

  (req as AuthenticatedRequest).adminSession = payload;
  next();
}

export function getAdminSessionId(req: Request): string | undefined {
  return (req as AuthenticatedRequest).adminSession?.sid;
}

function pruneFailedLoginTracker(now: number): void {
  if (failedLoginTracker.size <= 250) return;
  for (const [k, v] of failedLoginTracker.entries()) {
    if (now > v.resetAt) {
      failedLoginTracker.delete(k);
    }
  }
}

export function checkAuthBruteForce(req: Request): { allowed: boolean; retryAfterSec?: number } {
  const key = req.ip || 'unknown';
  const now = Date.now();
  pruneFailedLoginTracker(now);
  const entry = failedLoginTracker.get(key);
  if (!entry || now > entry.resetAt) {
    return { allowed: true };
  }
  if (entry.count >= 10) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordAuthFailure(req: Request): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  pruneFailedLoginTracker(now);
  const entry = failedLoginTracker.get(key);
  if (!entry || now > entry.resetAt) {
    failedLoginTracker.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

export function clearAuthFailure(req: Request): void {
  const key = req.ip || 'unknown';
  failedLoginTracker.delete(key);
}

function normalizeRateLimitRoute(req: Request): string {
  if (req.route?.path) {
    return `${req.baseUrl}${String(req.route.path)}`;
  }
  const fullPath = `${req.baseUrl || ''}${req.path || ''}`;
  return fullPath
    .replace(/\/media\/[^/]+\/[^/]+/g, '/media/:bucket/:filename')
    .replace(/\/videos\/[^/]+/g, '/videos/:id')
    .replace(/\/cuts\/[^/]+/g, '/cuts/:id')
    .replace(/\/agents\/[^/]+/g, '/agents/:id')
    .replace(/\/radar\/sources\/[^/]+/g, '/radar/sources/:id')
    .replace(/\/auth\/sessions\/[^/]+/g, '/auth/sessions/:sid');
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  errorMessage?: string;
  keyScope?: string;
}) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = Date.now();

  function sweepExpired(now: number) {
    if (now - lastSweep < Math.max(30000, options.windowMs) && buckets.size < 1000) {
      return;
    }
    lastSweep = now;
    for (const [k, v] of buckets.entries()) {
      if (now > v.resetAt) {
        buckets.delete(k);
      }
    }
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    sweepExpired(now);

    const adminSid = (req as AuthenticatedRequest).adminSession?.sid;
    const identity = adminSid ? `sid:${adminSid}` : `ip:${req.ip || 'local'}`;
    const routeKey = options.keyScope || normalizeRateLimitRoute(req);
    const key = `${identity}:${routeKey}`;

    const bucket = buckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    if (bucket.count >= options.maxRequests) {
      res.status(429).json({
        error:
          options.errorMessage ||
          'Limite de requisições excedido temporariamente. Aguarde alguns instantes.',
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}
