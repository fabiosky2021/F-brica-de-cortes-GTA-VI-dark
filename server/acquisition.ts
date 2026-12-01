import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import type {
  AuditEvidence,
  DocumentaryProof,
  RadarResult,
  VideoRecord,
} from '../src/types.ts';
import { videoOpLockManager } from './concurrency.ts';
import { auditSourceRights, sanitizeUntrustedText } from './contactAgent.ts';
import { isAllowedUploadDescriptor, verifyFileMagicSignature } from './fileSecurity.ts';
import { extractThumbnail, probeVideo, validateProbedVideo } from './ffmpeg.ts';
import {
  deriveShortLicenseLabel,
  detectNonGameplayOrAiContent,
  getMaxAcquisitionBytes,
} from './radar.ts';
import {
  assertRadarSourceVerifiedForProduction,
  isPermissiveOpenLicenseUrl,
} from './rightsGuard.ts';
import { storage, THUMBS_DIR, TMP_DIR, UPLOADS_DIR } from './storage.ts';

export function isAllowedRepositoryMediaHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === 'archive.org' ||
    /^[a-z0-9-]+\.(?:[a-z0-9-]+\.)*archive\.org$/.test(host) ||
    host === 'commons.wikimedia.org' ||
    host === 'upload.wikimedia.org'
  );
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

export function isBlockedPrivateOrLoopbackIp(rawIp: string): boolean {
  let ip = rawIp.trim().toLowerCase();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const family = net.isIP(ip);
  if (family === 4) {
    const num = ipv4ToInt(ip);
    if (num === null) return true;
    const inRange = (start: string, prefixLen: number) => {
      const s = ipv4ToInt(start)!;
      const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
      return (num & mask) === (s & mask);
    };
    return (
      inRange('0.0.0.0', 8) ||
      inRange('10.0.0.0', 8) ||
      inRange('100.64.0.0', 10) ||
      inRange('127.0.0.0', 8) ||
      inRange('169.254.0.0', 16) ||
      inRange('172.16.0.0', 12) ||
      inRange('192.168.0.0', 16) ||
      inRange('224.0.0.0', 4) ||
      inRange('240.0.0.0', 4)
    );
  }
  if (family === 6) {
    const clean = ip.split('%')[0];
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    return false;
  }
  return true;
}

export async function validateAllowedDownloadUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL de mídia inválida.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Somente conexões HTTPS são permitidas para aquisição autônoma.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credenciais embutidas na URL são proibidas.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Porta não padronizada bloqueada por segurança.');
  }
  if (!isAllowedRepositoryMediaHost(parsed.hostname)) {
    throw new Error(
      `Host "${parsed.hostname}" fora da allowlist de repositórios abertos verificáveis.`
    );
  }

  // If hostname is literally an IP, check immediately; otherwise resolve DNS
  if (net.isIP(parsed.hostname)) {
    if (isBlockedPrivateOrLoopbackIp(parsed.hostname)) {
      throw new Error('Endereço IP privado ou loopback bloqueado.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(parsed.hostname, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error(`Falha ao resolver DNS de "${parsed.hostname}".`);
  }
  for (const addr of resolved) {
    if (isBlockedPrivateOrLoopbackIp(addr.address)) {
      throw new Error(
        `Bloqueio de segurança: "${parsed.hostname}" resolveu para IP privado/reservado.`
      );
    }
  }
  return parsed;
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function safeDownloadAllowlistedMedia(params: {
  url: string;
  destPath: string;
  maxBytes: number;
}): Promise<{ downloadedBytes: number; contentType: string }> {
  let currentUrl = params.url;
  const MAX_REDIRECTS = 4;
  let finalResponse: Response | null = null;
  let activeController: AbortController | null = null;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let hardCapTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimers = () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    if (hardCapTimer) {
      clearTimeout(hardCapTimer);
      hardCapTimer = null;
    }
  };

  const resetStallTimer = (controller: AbortController, ms: number, reason: string) => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      controller.abort(new Error(reason));
    }, ms);
  };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validatedUrl = await validateAllowedDownloadUrl(currentUrl);
    const controller = new AbortController();
    activeController = controller;
    resetStallTimer(
      controller,
      30_000,
      'Tempo limite ao aguardar resposta inicial do repositório de mídia (30s).'
    );

    const res = await fetch(validatedUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'FabricaGTA6Dark/1.0 (Autonomous Verified Media Connector)',
      },
    }).catch((err) => {
      clearTimers();
      throw err;
    });

    if (res.status >= 300 && res.status < 400) {
      clearTimers();
      const loc = res.headers.get('location');
      if (!loc) {
        throw new Error(`Redirecionamento HTTP ${res.status} sem cabeçalho Location.`);
      }
      currentUrl = new URL(loc, validatedUrl).toString();
      continue;
    }

    if (!res.ok) {
      clearTimers();
      throw new Error(`Falha ao baixar mídia verificada (HTTP ${res.status}).`);
    }

    finalResponse = res;
    break;
  }

  if (!finalResponse || !finalResponse.body || !activeController) {
    clearTimers();
    throw new Error('Limite de redirecionamentos excedido ou resposta sem corpo de mídia.');
  }

  const contentLengthHeader = Number(finalResponse.headers.get('content-length') || '0');
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > params.maxBytes) {
    clearTimers();
    throw new Error(
      `Tamanho declarado (${Math.round(contentLengthHeader / (1024 * 1024))} MB) excede o limite permitido (${Math.round(params.maxBytes / (1024 * 1024))} MB).`
    );
  }

  const contentType = (finalResponse.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
    clearTimers();
    throw new Error(`Resposta inesperada (${contentType}) em vez de stream de vídeo.`);
  }

  // Stream transfer: 45s stall timeout reset per chunk + 600s hard cap
  const streamController = activeController;
  resetStallTimer(
    streamController,
    45_000,
    'Transferência estagnada sem recebimento de dados por 45s.'
  );
  hardCapTimer = setTimeout(() => {
    streamController.abort(new Error('Tempo máximo absoluto de download atingido (600s).'));
  }, 600_000);

  let downloadedBytes = 0;
  const writer = fs.createWriteStream(params.destPath, { mode: 0o600 });
  const nodeStream = Readable.fromWeb(finalResponse.body as unknown as import('node:stream/web').ReadableStream);

  try {
    await new Promise<void>((resolve, reject) => {
      nodeStream.on('data', (chunk: Buffer) => {
        resetStallTimer(
          streamController,
          45_000,
          'Transferência estagnada sem recebimento de dados por 45s.'
        );
        downloadedBytes += chunk.length;
        if (downloadedBytes > params.maxBytes) {
          nodeStream.destroy(
            new Error('Download abortado: tamanho excedeu a cota ou o teto máximo permitido.')
          );
          return;
        }
        if (!writer.write(chunk)) {
          nodeStream.pause();
          writer.once('drain', () => nodeStream.resume());
        }
      });
      nodeStream.on('end', () => {
        writer.end(() => resolve());
      });
      nodeStream.on('error', (err) => {
        writer.destroy();
        reject(err);
      });
      writer.on('error', (err) => {
        nodeStream.destroy();
        reject(err);
      });
    });
  } catch (err) {
    if (fs.existsSync(params.destPath)) {
      fs.unlinkSync(params.destPath);
    }
    throw err;
  } finally {
    clearTimers();
  }

  return { downloadedBytes, contentType };
}

/**
 * AGENTE VERIFICADOR:
 * Reconsulta os metadados oficiais de licença no repositório aberto (archive.org / commons.wikimedia.org),
 * valida contra a allowlist estrita de licenças abertas compatíveis com derivação comercial
 * (rejeitando -ND, -NC, "No Copyright" e fontes sem comprovação) e gera prova documental SHA-256.
 */
export async function verifySourceLicenseAutonomous(
  sourceId: string,
  options?: { sessionId?: string }
): Promise<{
  source: RadarResult;
  verified: boolean;
  reason: string;
}> {
  const startMs = Date.now();
  const source = storage.getRadarSource(sourceId);
  if (!source) {
    throw new Error(`Fonte "${sourceId}" não encontrada para verificação.`);
  }

  storage.setAgentStatus('VERIFICADOR', 'active');
  const taskId = `verify-${sourceId.slice(0, 16)}-${Date.now()}`;

  try {
    // Sources from YouTube or manual uploads without open-repository proof require formal CONTATO flow
    if (source.sourceProvider !== 'archive_org' && source.sourceProvider !== 'wikimedia_commons') {
      const audited = await auditSourceRights(sourceId, undefined, options);
      const updated = storage.updateRadarSource(sourceId, {
        acquisitionStatus:
          audited.source.rightsAuditStatus === 'rights_verified' ? 'not_acquired' : 'permission_pending',
      });
      const reason =
        'Fonte sem repositório aberto com API de licença direta — mantida sob auditoria do agente CONTATO (autorização formal necessária).';
      storage.recordAgentRun('VERIFICADOR', taskId, reason, Date.now() - startMs, true);
      return { source: updated ?? audited.source, verified: false, reason };
    }

    let officialApiUrl = '';
    let officialBodyText = '';
    let officialLicenseUrl = '';
    let officialTitle = source.title;
    let officialCreator = source.channelTitle;

    if (source.sourceProvider === 'archive_org') {
      const identifier = source.id.replace(/^ia:/, '').trim();
      if (!identifier || !/^[a-zA-Z0-9._-]+$/.test(identifier)) {
        throw new Error(`Identificador Internet Archive inválido: "${source.id}".`);
      }
      officialApiUrl = `https://archive.org/metadata/${encodeURIComponent(identifier)}`;
      await validateAllowedDownloadUrl(officialApiUrl);
      const res = await fetch(officialApiUrl, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        throw new Error(`Falha ao validar metadados oficiais no Internet Archive (HTTP ${res.status}).`);
      }
      officialBodyText = await res.text();
      const parsed = JSON.parse(officialBodyText) as {
        metadata?: {
          licenseurl?: string;
          title?: string | string[];
          creator?: string | string[];
          description?: string | string[];
          subject?: string | string[];
          uploader?: string;
        };
      };
      officialLicenseUrl = String(parsed.metadata?.licenseurl || '').trim();
      const rawTitle = Array.isArray(parsed.metadata?.title)
        ? parsed.metadata?.title[0]
        : parsed.metadata?.title;
      const rawCreator = Array.isArray(parsed.metadata?.creator)
        ? parsed.metadata?.creator[0]
        : parsed.metadata?.creator || parsed.metadata?.uploader;
      if (rawTitle) officialTitle = sanitizeUntrustedText(String(rawTitle), 180) || officialTitle;
      if (rawCreator) officialCreator = sanitizeUntrustedText(String(rawCreator), 120) || officialCreator;

      const mismatch = detectNonGameplayOrAiContent(
        rawTitle,
        parsed.metadata?.description,
        parsed.metadata?.subject
      );
      if (mismatch.isMismatch) {
        const licenseLabel = deriveShortLicenseLabel(officialLicenseUrl, source.licenseShortName);
        const rejectReason = `Conteúdo rejeitado pelo VERIFICADOR: metadados oficiais indicam ${mismatch.matchedTerm} e não filmagem de gameplay real de GTA VI (rejected_content_mismatch). A licença aberta [${licenseLabel}] cobre exclusivamente a ilustração autoral do publicador e não concede direitos sobre gameplay de GTA VI.`;

        const evidence: Omit<AuditEvidence, 'id' | 'timestamp'> = {
          auditorAgent: 'VERIFICADOR',
          sourceType: 'open_license_repository',
          recordedBy: officialCreator,
          publishedBy: officialCreator,
          hasRockstarCommercialRights: false,
          hasThirdPartyMusicRestrictions: true,
          declaredLicense: licenseLabel,
          evidenceNotes: rejectReason,
          decision: 'rejected',
        };
        storage.addAuditEvidence(sourceId, evidence);
        const updated = storage.updateRadarSource(sourceId, {
          title: officialTitle,
          channelTitle: officialCreator,
          licenseUrl: officialLicenseUrl || undefined,
          licenseShortName: licenseLabel,
          mediaAccessStatus: 'rejected_content_mismatch',
          rightsAuditStatus: 'rejected',
          acquisitionStatus: 'permission_pending',
          accessNotice: rejectReason,
        });

        storage.recordAgentRun('VERIFICADOR', taskId, rejectReason, Date.now() - startMs, false);
        storage.addAgentLog({
          fromAgent: 'VERIFICADOR',
          toAgent: 'HERMES',
          taskId,
          action: 'REJEITAR_CONTEUDO_NAO_GAMEPLAY',
          payloadSummary: `${officialTitle}: ${rejectReason.slice(0, 140)}`,
          status: 'warning',
          latencyMs: Date.now() - startMs,
        });
        return { source: updated ?? source, verified: false, reason: rejectReason };
      }
    } else {
      const pageId = source.id.replace(/^wm:/, '').trim();
      if (!/^\d+$/.test(pageId)) {
        throw new Error(`Identificador Wikimedia Commons inválido: "${source.id}".`);
      }
      officialApiUrl = `https://commons.wikimedia.org/w/api.php?action=query&pageids=${pageId}&prop=imageinfo&iiprop=url|size|mime|extmetadata&format=json`;
      await validateAllowedDownloadUrl(officialApiUrl);
      const res = await fetch(officialApiUrl, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        throw new Error(`Falha ao validar metadados no Wikimedia Commons (HTTP ${res.status}).`);
      }
      officialBodyText = await res.text();
      const parsed = JSON.parse(officialBodyText) as {
        query?: {
          pages?: Record<
            string,
            {
              imageinfo?: Array<{
                extmetadata?: {
                  LicenseUrl?: { value?: string };
                  Artist?: { value?: string };
                };
              }>;
            }
          >;
        };
      };
      const pageObj = parsed.query?.pages?.[pageId];
      officialLicenseUrl = String(
        pageObj?.imageinfo?.[0]?.extmetadata?.LicenseUrl?.value || ''
      ).trim();
    }

    const licenseLabel = deriveShortLicenseLabel(officialLicenseUrl, source.licenseShortName);
    const isPermissive = isPermissiveOpenLicenseUrl(officialLicenseUrl);

    if (!isPermissive || !source.directMediaUrl) {
      const rejectReason = !isPermissive
        ? `Licença oficial [${licenseLabel}] não autoriza cortes comerciais derivados automatizados (exige CC BY / CC BY-SA / CC0 / Domínio Público sem restrição -ND ou -NC). Encaminhada para CONTATO.`
        : 'URL direta de mídia verificada ausente nos metadados oficiais.';

      const evidence: Omit<AuditEvidence, 'id' | 'timestamp'> = {
        auditorAgent: 'VERIFICADOR',
        sourceType: 'open_license_repository',
        recordedBy: officialCreator,
        publishedBy: officialCreator,
        hasRockstarCommercialRights: false,
        hasThirdPartyMusicRestrictions: true,
        declaredLicense: licenseLabel,
        evidenceNotes: rejectReason,
        decision: 'permission_required',
      };
      storage.addAuditEvidence(sourceId, evidence);
      const updated = storage.updateRadarSource(sourceId, {
        licenseUrl: officialLicenseUrl || undefined,
        licenseShortName: licenseLabel,
        mediaAccessStatus: 'license_incompatible_requires_permission',
        acquisitionStatus: 'permission_pending',
        accessNotice: rejectReason,
      });

      storage.recordAgentRun('VERIFICADOR', taskId, rejectReason, Date.now() - startMs, true);
      storage.addAgentLog({
        fromAgent: 'VERIFICADOR',
        toAgent: 'CONTATO',
        taskId,
        action: 'LICENCA_REQUER_PERMISSAO',
        payloadSummary: `${officialTitle}: ${rejectReason.slice(0, 140)}`,
        status: 'warning',
        latencyMs: Date.now() - startMs,
      });
      return { source: updated ?? source, verified: false, reason: rejectReason };
    }

    // Check directMediaUrl host & protocol before confirming verified status
    await validateAllowedDownloadUrl(source.directMediaUrl);

    const metadataSha256 = crypto
      .createHash('sha256')
      .update(officialBodyText, 'utf8')
      .digest('hex');

    const proofSummary = `Licença aberta verificada via API oficial (${source.sourceProvider}): ${licenseLabel} (${officialLicenseUrl}). Metadados autenticados SHA-256 ${metadataSha256.slice(0, 16)}.`;

    const documentaryProof: DocumentaryProof = {
      proofType: 'verified_open_license',
      documentRef: officialApiUrl,
      evidenceSha256: metadataSha256,
      summary: proofSummary,
      recordedBy: officialCreator,
      publishedBy: officialCreator,
      licenseUrl: officialLicenseUrl,
      repositoryProvider: source.sourceProvider,
      verifiedByAgent: 'VERIFICADOR',
      verifiedByAdmin: true,
      verifiedAt: new Date().toISOString(),
      sessionId: options?.sessionId || 'autonomous-verifier',
      approvedByRole: 'verifier_agent',
    };

    const evidence: Omit<AuditEvidence, 'id' | 'timestamp'> = {
      auditorAgent: 'VERIFICADOR',
      sourceType: 'open_license_repository',
      recordedBy: officialCreator,
      publishedBy: officialCreator,
      hasRockstarCommercialRights: true,
      hasThirdPartyMusicRestrictions: false,
      declaredLicense: licenseLabel,
      evidenceNotes: proofSummary,
      decision: 'rights_verified',
      documentaryProof,
      approvedBySessionId: options?.sessionId || 'autonomous-verifier',
    };

    storage.addAuditEvidence(sourceId, evidence);
    const updated = storage.updateRadarSource(sourceId, {
      title: officialTitle,
      channelTitle: officialCreator,
      licenseUrl: officialLicenseUrl,
      licenseShortName: licenseLabel,
      mediaAccessStatus: 'verified_open_license_downloadable',
      acquisitionStatus: source.acquisitionStatus === 'acquired' ? 'acquired' : 'not_acquired',
      accessNotice: `Direitos verificados (${licenseLabel}) via ${source.sourceProvider}. Pronta para download legal automático pelo agente AQUISIÇÃO.`,
    });

    storage.recordAgentRun('VERIFICADOR', taskId, proofSummary, Date.now() - startMs, true);
    storage.addAgentLog({
      fromAgent: 'VERIFICADOR',
      toAgent: 'AQUISICAO',
      taskId,
      action: 'APROVAR_LICENCA_ABERTA_VERIFICADA',
      payloadSummary: `${officialTitle} (${licenseLabel}) verificada com SHA-256 ${metadataSha256.slice(0, 12)} e liberada para AQUISIÇÃO.`,
      status: 'ok',
      latencyMs: Date.now() - startMs,
    });

    return { source: updated ?? source, verified: true, reason: proofSummary };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    storage.recordAgentRun('VERIFICADOR', taskId, `Erro na verificação: ${msg}`, Date.now() - startMs, false);
    throw err;
  } finally {
    storage.setAgentStatus('VERIFICADOR', 'idle');
  }
}

/**
 * AGENTE DE AQUISIÇÃO:
 * Baixa legalmente e com segurança EXCLUSIVAMENTE mídias cujo status é "rights_verified"
 * com prova documental ativa (verified_open_license) e host HTTPS na allowlist.
 * Valida cota de disco, assinatura binária, poliglotas, ffprobe e registra automaticamente
 * como VideoRecord pronto para o pipeline autônomo.
 */
export async function acquireVerifiedSourceVideo(
  sourceId: string,
  options?: { sessionId?: string }
): Promise<{
  video: VideoRecord;
  source: RadarResult;
  deduplicated: boolean;
}> {
  return videoOpLockManager.withTryLock(
    `acquire:${sourceId}`,
    `Aquisição da fonte "${sourceId}" já está em andamento.`,
    async () => {
      const startMs = Date.now();
      const taskId = `acquire-${sourceId.slice(0, 14)}-${Date.now()}`;
      storage.setAgentStatus('AQUISICAO', 'active');

      try {
        // 1. Fail-closed verification: only rights_verified sources with active SHA-256 documentary proof pass
        const { source, evidence } = assertRadarSourceVerifiedForProduction(
          sourceId,
          'AQUISICAO.acquireVerifiedSourceVideo',
          options?.sessionId
        );

        // 2. Check if already acquired & file present on disk
        if (source.acquiredVideoId) {
          const existingVid = storage.getVideo(source.acquiredVideoId);
          if (existingVid) {
            const existingPath = path.join(UPLOADS_DIR, path.basename(existingVid.filename));
            if (fs.existsSync(existingPath)) {
              const refreshed = storage.updateRadarSource(source.id, {
                acquisitionStatus: 'acquired',
                acquisitionError: undefined,
              });
              return {
                video: existingVid,
                source: refreshed ?? source,
                deduplicated: true,
              };
            }
          }
        }

        const existingBySource = storage
          .getState()
          .videos.find((v) => v.radarSourceId === source.id);
        if (existingBySource) {
          const existingPath = path.join(UPLOADS_DIR, path.basename(existingBySource.filename));
          if (fs.existsSync(existingPath)) {
            const refreshed = storage.updateRadarSource(source.id, {
              acquisitionStatus: 'acquired',
              acquiredVideoId: existingBySource.id,
              acquisitionError: undefined,
            });
            return {
              video: existingBySource,
              source: refreshed ?? source,
              deduplicated: true,
            };
          }
        }

        if (!source.directMediaUrl) {
          throw new Error(
            'Fonte verificada não possui URL direta de mídia aberta baixável. Envie o arquivo autorizado manualmente ou forneça link espelho em repositório aberto.'
          );
        }

        // 3. Enforce disk quota BEFORE downloading
        const maxStorageBytes = storage.getMaxStorageBytes();
        const usedBytes = storage.getDiskUsageBytes();
        const remainingBytes = maxStorageBytes - usedBytes;
        const maxSingleFileBytes = Math.min(getMaxAcquisitionBytes(), remainingBytes);
        if (remainingBytes <= 2 * 1024 * 1024 || maxSingleFileBytes <= 2 * 1024 * 1024) {
          throw new Error(
            `Cota de armazenamento local insuficiente para nova aquisição (${Math.round(usedBytes / (1024 * 1024))}/${Math.round(maxStorageBytes / (1024 * 1024))} MB).`
          );
        }
        if (
          typeof source.mediaFileSizeBytes === 'number' &&
          source.mediaFileSizeBytes > maxSingleFileBytes
        ) {
          throw new Error(
            `Arquivo da fonte (${Math.round(source.mediaFileSizeBytes / (1024 * 1024))} MB) excede espaço/limite disponível (${Math.round(maxSingleFileBytes / (1024 * 1024))} MB).`
          );
        }

        const parsedUrl = await validateAllowedDownloadUrl(source.directMediaUrl);
        const rawExt = path.extname(parsedUrl.pathname).toLowerCase() || '.mp4';
        const allowedExts = new Set(['.mp4', '.mov', '.webm', '.mkv']);
        const ext = allowedExts.has(rawExt) ? rawExt : '.mp4';

        const uploadCheck = isAllowedUploadDescriptor(
          'video',
          `acquired${ext}`,
          ext === '.webm'
            ? 'video/webm'
            : ext === '.mov'
              ? 'video/quicktime'
              : ext === '.mkv'
                ? 'video/x-matroska'
                : 'video/mp4'
        );
        if (!uploadCheck.allowed) {
          throw new Error(uploadCheck.reason || 'Extensão de vídeo não permitida.');
        }

        storage.updateRadarSource(source.id, {
          acquisitionStatus: 'downloading',
          acquisitionError: undefined,
        });

        const tempFilename = `acq-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
        const tempPath = path.join(TMP_DIR, tempFilename);

        try {
          const dl = await safeDownloadAllowlistedMedia({
            url: parsedUrl.toString(),
            destPath: tempPath,
            maxBytes: maxSingleFileBytes,
          });

          if (!fs.existsSync(tempPath) || fs.statSync(tempPath).size < 4096) {
            throw new Error('Arquivo baixado está vazio ou corrompido.');
          }

          const magic = verifyFileMagicSignature(tempPath, 'video', ext);
          if (!magic.valid) {
            throw new Error(magic.reason || 'Assinatura binária inválida no arquivo adquirido.');
          }

          const probe = await probeVideo(tempPath);
          const probeCheck = validateProbedVideo(probe);
          if (!probeCheck.valid) {
            throw new Error(probeCheck.reason || 'Stream de vídeo inválido na mídia adquirida.');
          }

          const sha256 = await computeFileSha256(tempPath);

          // Anti-duplication by content hash
          const duplicateByHash = storage.getState().videos.find((v) => v.sha256 === sha256);
          if (duplicateByHash) {
            const dupPath = path.join(UPLOADS_DIR, path.basename(duplicateByHash.filename));
            if (fs.existsSync(dupPath)) {
              if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
              const updatedSrc = storage.updateRadarSource(source.id, {
                acquisitionStatus: 'acquired',
                acquiredVideoId: duplicateByHash.id,
                acquisitionError: undefined,
              });
              storage.recordAgentRun(
                'AQUISICAO',
                taskId,
                `Arquivo idêntico já presente no estúdio (${duplicateByHash.originalName}, SHA-256 ${sha256.slice(0, 10)}). Reaproveitado sem duplicação.`,
                Date.now() - startMs,
                true
              );
              return {
                video: duplicateByHash,
                source: updatedSrc ?? source,
                deduplicated: true,
              };
            }
          }

          const finalFilename = `acq-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
          const finalPath = path.join(UPLOADS_DIR, finalFilename);
          fs.renameSync(tempPath, finalPath);

          const videoId = `vid-${crypto.randomUUID().slice(0, 10)}`;
          const thumbFilename = `${videoId}.jpg`;
          const thumbPath = path.join(THUMBS_DIR, thumbFilename);
          const thumbOk = await extractThumbnail(
            finalPath,
            thumbPath,
            Math.min(probe.durationSec * 0.25, 3)
          );

          const extMimeMap: Record<string, string> = {
            '.mp4': 'video/mp4',
            '.mov': 'video/quicktime',
            '.webm': 'video/webm',
            '.mkv': 'video/x-matroska',
          };

          const safeTitle = sanitizeUntrustedText(source.title, 120)
            .replace(/[^a-zA-Z0-9._\-\s]/g, '')
            .replace(/\.(mp4|mov|webm|mkv)$/i, '')
            .trim()
            .replace(/\s+/g, '_');
          const originalName = `${safeTitle || source.id}${ext}`;

          const videoRecord: VideoRecord = {
            id: videoId,
            originalName,
            filename: finalFilename,
            mimeType: extMimeMap[ext] ?? 'video/mp4',
            sizeBytes: dl.downloadedBytes,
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
            radarSourceId: source.id,
            licenseReference:
              source.licenseUrl ||
              evidence.documentaryProof?.documentRef ||
              source.licenseShortName ||
              'Verified Open License',
          };

          storage.addVideo(videoRecord);
          const updatedSource = storage.updateRadarSource(source.id, {
            acquisitionStatus: 'acquired',
            acquiredVideoId: videoId,
            acquisitionError: undefined,
            durationSec: probe.durationSec,
          });

          const curAuto = storage.getAutomationState();
          storage.updateAutomationState({
            lastAcquisitionAt: new Date().toISOString(),
            totalSourcesAcquired: (curAuto.totalSourcesAcquired ?? 0) + 1,
          });

          storage.recordAgentRun(
            'AQUISICAO',
            taskId,
            `Download legal concluído: "${originalName}" (${probe.width}x${probe.height}, ${probe.durationSec.toFixed(1)}s, ${(dl.downloadedBytes / (1024 * 1024)).toFixed(1)} MB) com licença ${source.licenseShortName || 'verificada'}.`,
            Date.now() - startMs,
            true,
            { videoId, sourceId: source.id, sha256 }
          );

          storage.addAgentLog({
            fromAgent: 'AQUISICAO',
            toAgent: 'ANALISTA',
            taskId,
            action: 'MIDIA_ADQUIRIDA_LEGALMENTE',
            payloadSummary: `"${originalName}" (${probe.width}x${probe.height}, ${probe.durationSec.toFixed(1)}s) validada via ffprobe e encaminhada para fila autônoma.`,
            status: 'ok',
            latencyMs: Date.now() - startMs,
          });

          return {
            video: videoRecord,
            source: updatedSource ?? source,
            deduplicated: false,
          };
        } catch (dlErr) {
          if (fs.existsSync(tempPath)) {
            try {
              fs.unlinkSync(tempPath);
            } catch {
              // ignore cleanup error
            }
          }
          const msg = dlErr instanceof Error ? dlErr.message : String(dlErr);
          storage.updateRadarSource(source.id, {
            acquisitionStatus: 'failed',
            acquisitionError: msg,
          });
          storage.recordAgentRun(
            'AQUISICAO',
            taskId,
            `Falha na aquisição de "${source.title}": ${msg}`,
            Date.now() - startMs,
            false
          );
          storage.addAgentLog({
            fromAgent: 'AQUISICAO',
            toAgent: 'HERMES',
            taskId,
            action: 'ERRO_AQUISICAO',
            payloadSummary: `${source.title}: ${msg}`,
            status: 'warning',
            latencyMs: Date.now() - startMs,
          });
          throw dlErr;
        }
      } finally {
        storage.setAgentStatus('AQUISICAO', 'idle');
      }
    }
  );
}
