import type { AuditEvidence, DocumentaryProof, RadarResult, VideoRecord } from '../src/types.ts';
import { storage } from './storage.ts';

/**
 * Guard Centralizado de Autorização e Direitos Autorais (Fail-Closed)
 *
 * Regras invioláveis:
 * - Nunca confia em flag booleana enviada pelo cliente (authorizedByUser) isoladamente.
 * - Nunca trata ausência de radarSourceId como autorizado.
 * - Exige vínculo com fonte do Radar cujo status atual seja estritamente "rights_verified".
 * - Exige evidência ativa (não revogada) com comprovação documental verificada por admin e hash SHA-256.
 */

export class RightsGuardError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'RightsGuardError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Allowlist estrita de URLs de licença aberta compatíveis com edição derivativa e uso comercial
 * (com atribuição preservada nos metadados/créditos).
 * Rejeita explicitamente -ND (NoDerivatives) e -NC (NonCommercial).
 */
export function isPermissiveOpenLicenseUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'creativecommons.org' && host !== 'www.creativecommons.org') {
    return false;
  }
  const p = parsed.pathname.toLowerCase();
  // Explicitly reject NoDerivatives (-nd) and NonCommercial (-nc)
  if (p.includes('-nd') || p.includes('-nc')) {
    return false;
  }
  return (
    /^\/licenses\/by\/[0-9.]+\/?/.test(p) ||
    /^\/licenses\/by-sa\/[0-9.]+\/?/.test(p) ||
    /^\/publicdomain\/zero\/[0-9.]+\/?/.test(p) ||
    /^\/publicdomain\/mark\/[0-9.]+\/?/.test(p)
  );
}

export function isValidDocumentaryProofRecord(proof?: DocumentaryProof | null): boolean {
  if (!proof || typeof proof !== 'object') return false;
  if (proof.verifiedByAdmin !== true) return false;
  if (
    !proof.proofType ||
    ![
      'written_contract',
      'signed_license',
      'verified_email_thread',
      'platform_dm_export',
      'verified_open_license',
    ].includes(proof.proofType)
  ) {
    return false;
  }
  if (typeof proof.documentRef !== 'string' || proof.documentRef.trim().length < 6) {
    return false;
  }
  if (typeof proof.summary !== 'string' || proof.summary.trim().length < 10) {
    return false;
  }
  if (typeof proof.evidenceSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(proof.evidenceSha256.trim())) {
    return false;
  }
  if (proof.proofType === 'verified_open_license') {
    if (proof.verifiedByAgent !== 'VERIFICADOR') return false;
    if (
      proof.repositoryProvider !== 'archive_org' &&
      proof.repositoryProvider !== 'wikimedia_commons'
    ) {
      return false;
    }
    if (!isPermissiveOpenLicenseUrl(proof.licenseUrl)) {
      return false;
    }
    const ref = proof.documentRef.trim();
    if (
      !ref.startsWith('https://archive.org/metadata/') &&
      !ref.startsWith('https://commons.wikimedia.org/w/api.php')
    ) {
      return false;
    }
  }
  return true;
}

export function findActiveVerifiedEvidence(source: RadarResult): AuditEvidence | null {
  const evidences = Array.isArray(source.auditEvidence) ? source.auditEvidence : [];
  for (let i = evidences.length - 1; i >= 0; i--) {
    const ev = evidences[i];
    if (ev.revokedAt) continue;
    if (ev.decision === 'rights_verified' && isValidDocumentaryProofRecord(ev.documentaryProof)) {
      return ev;
    }
  }
  return null;
}

export function assertRadarSourceVerifiedForProduction(
  sourceId: string,
  operation: string,
  sessionId?: string
): { source: RadarResult; evidence: AuditEvidence } {
  if (!sourceId || typeof sourceId !== 'string' || !sourceId.trim()) {
    throw new RightsGuardError(
      403,
      'RIGHTS_SOURCE_REQUIRED',
      'Produção bloqueada: vínculo obrigatório com fonte auditada (radarSourceId) e direitos verificados.'
    );
  }

  const source = storage.getRadarSource(sourceId.trim());
  if (!source) {
    storage.addAgentLog({
      fromAgent: 'CONTATO',
      toAgent: 'HERMES',
      taskId: `rights-block-${Date.now()}`,
      action: 'BLOQUEIO_DIREITOS_AUTORAIS',
      payloadSummary: `[${operation}] Fonte "${sourceId}" inexistente (sessão: ${sessionId || 'n/a'}).`,
      status: 'error',
      latencyMs: 0,
    });
    throw new RightsGuardError(
      403,
      'RIGHTS_SOURCE_NOT_FOUND',
      `Produção bloqueada: fonte vinculada "${sourceId}" não existe no histórico auditado.`
    );
  }

  if (source.rightsAuditStatus !== 'rights_verified') {
    storage.addAgentLog({
      fromAgent: 'CONTATO',
      toAgent: 'HERMES',
      taskId: `rights-block-${source.id.slice(0, 8)}`,
      action: 'BLOQUEIO_DIREITOS_AUTORAIS',
      payloadSummary: `[${operation}] Fonte "${source.channelTitle}" bloqueada com status [${source.rightsAuditStatus}] (sessão: ${sessionId || 'n/a'}).`,
      status: 'warning',
      latencyMs: 0,
    });
    throw new RightsGuardError(
      403,
      'RIGHTS_NOT_VERIFIED',
      `Produção bloqueada: a fonte "${source.id}" está com status [${source.rightsAuditStatus}]. Somente fontes com "rights_verified" e comprovação documental ativa podem prosseguir.`
    );
  }

  const activeEvidence = findActiveVerifiedEvidence(source);
  if (!activeEvidence) {
    storage.addAgentLog({
      fromAgent: 'CONTATO',
      toAgent: 'HERMES',
      taskId: `rights-block-${source.id.slice(0, 8)}`,
      action: 'BLOQUEIO_PROVA_DOCUMENTAL',
      payloadSummary: `[${operation}] Fonte "${source.channelTitle}" sem comprovação documental ativa com SHA-256 válido.`,
      status: 'error',
      latencyMs: 0,
    });
    throw new RightsGuardError(
      403,
      'DOCUMENTARY_PROOF_REQUIRED',
      `Produção bloqueada: a fonte "${source.id}" não possui comprovação documental ativa com hash SHA-256 verificado por administrador.`
    );
  }

  return { source, evidence: activeEvidence };
}

export function assertVideoAuthorizedForProduction(params: {
  videoId: string;
  operation: string;
  sessionId?: string;
}): { video: VideoRecord; source: RadarResult; evidence: AuditEvidence } {
  const video = storage.getVideo(params.videoId);
  if (!video) {
    throw new RightsGuardError(404, 'VIDEO_NOT_FOUND', 'Vídeo não encontrado.');
  }

  if (!video.authorizedByUser || !video.radarSourceId) {
    storage.addAgentLog({
      fromAgent: 'CONTATO',
      toAgent: 'HERMES',
      taskId: `rights-block-${video.id.slice(0, 8)}`,
      action: 'BLOQUEIO_VIDEO_SEM_VINCULO',
      payloadSummary: `[${params.operation}] Vídeo "${video.originalName}" sem vínculo documental verificado (radarSourceId ausente).`,
      status: 'error',
      latencyMs: 0,
    });
    throw new RightsGuardError(
      403,
      'VIDEO_RIGHTS_UNVERIFIED',
      'Produção bloqueada: este vídeo não possui vínculo obrigatório com fonte auditada (radarSourceId) e comprovação documental "rights_verified".'
    );
  }

  const { source, evidence } = assertRadarSourceVerifiedForProduction(
    video.radarSourceId,
    params.operation,
    params.sessionId
  );

  return { video, source, evidence };
}
