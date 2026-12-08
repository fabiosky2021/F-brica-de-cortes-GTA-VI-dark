import type {
  AuditEvidence,
  CutRecord,
  DocumentaryProof,
  MonetizationComplianceReport,
  RadarResult,
  VideoRecord,
} from '../src/types.ts';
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

const DISALLOWED_ACCEPTABLE_USE_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  {
    regex: /\b(hate\s*speech|racial\s*slur|nazi|terroris[mt]|self[\s-]*harm|suicid[eo]|csam|gore\s*real)\b/i,
    label: 'violação grave de segurança de marca / discurso violento',
  },
  {
    regex: /\b(apost[ae]s?\s*ilegais|cassino\s*clandestino|crack\s*pirata|keygen|warez|bypass\s*drm)\b/i,
    label: 'promoção de pirataria, fraude ou contorno de DRM',
  },
  {
    regex: /\b(spam\s*massivo|clique\s*falso|scam|golpe\s*financeiro)\b/i,
    label: 'prática enganosa / spam incompatível com monetização',
  },
];

const COPYRIGHTED_MUSIC_HINTS =
  /\b(copyrighted\s*music|licensed\s*radio\s*track|full\s*song\s*reupload|dmca\s*music)\b/i;

/**
 * Avalia conformidade para monetização e normas de uso aceitável (YouTube Partner / Reused Content / Brand Safety):
 * 1. Direitos verificados e prova documental ativa (rights_verified)
 * 2. Licença comercial permissiva (sem -NC/-ND ou com cessão comercial explícita)
 * 3. Ausência de música de terceiros restrita para uso comercial
 * 4. Valor transformativo real (edição dinâmica 9:16 + legendas PT-BR / reação / narração) para evitar bloqueio por conteúdo reutilizado
 * 5. Aprovação no sistema anti-duplicação
 * 6. Duração compatível com YouTube Shorts (<= 60.5s e >= 1s)
 * 7. Triagem de uso aceitável / brand safety
 */
export function evaluateMonetizationCompliance(params: {
  cut: Pick<
    CutRecord,
    | 'id'
    | 'title'
    | 'durationSec'
    | 'transcript'
    | 'visualSummary'
    | 'captions'
    | 'narrationEnabled'
    | 'narrationText'
    | 'dynamicEditing'
    | 'fastTransitions'
    | 'coloredSubtitles'
    | 'soundtrackMood'
    | 'reactionText'
    | 'deduplicationReport'
  > & { videoId?: string };
  source: RadarResult;
  evidence: AuditEvidence;
  sourceDurationSec?: number;
}): MonetizationComplianceReport {
  const { cut, source, evidence } = params;
  const nowIso = new Date().toISOString();

  const rightsVerified =
    source.rightsAuditStatus === 'rights_verified' &&
    !evidence.revokedAt &&
    isValidDocumentaryProofRecord(evidence.documentaryProof);

  const isOpenProof = evidence.documentaryProof?.proofType === 'verified_open_license';
  const commercialLicense = isOpenProof
    ? isPermissiveOpenLicenseUrl(evidence.documentaryProof?.licenseUrl) &&
      evidence.hasRockstarCommercialRights !== false
    : evidence.hasRockstarCommercialRights === true &&
      !/\b(nc|nd|non-commercial|não comercial)\b/i.test(evidence.declaredLicense || '');

  const combinedText = [
    cut.title,
    cut.transcript,
    cut.visualSummary,
    cut.reactionText || '',
    cut.narrationText || '',
    ...(cut.captions ?? []).map((c) => c.text),
  ].join(' ');

  const noRestrictedMusic =
    evidence.hasThirdPartyMusicRestrictions === false && !COPYRIGHTED_MUSIC_HINTS.test(combinedText);

  const hasCaptions = (cut.captions ?? []).some((c) => c.text.trim().length > 0);
  const hasReaction = Boolean(cut.reactionText && cut.reactionText.trim().length >= 3);
  const hasNarration = Boolean(cut.narrationEnabled && cut.narrationText.trim().length >= 3);
  const hasDynamicEdit = cut.dynamicEditing !== false;
  const hasColoredCaptions = hasCaptions && cut.coloredSubtitles !== false;
  const hasFastTransitions = hasDynamicEdit && cut.fastTransitions !== false;
  const hasRhythmicSoundtrack = Boolean(cut.soundtrackMood && cut.soundtrackMood !== 'none');

  const resolvedSourceDuration =
    params.sourceDurationSec ??
    (cut.videoId ? storage.getVideo(cut.videoId)?.durationSec : undefined) ??
    source.durationSec ??
    0;
  const hasExpressFullRights =
    evidence.hasRockstarCommercialRights === true &&
    (evidence.documentaryProof?.proofType === 'written_contract' ||
      evidence.documentaryProof?.proofType === 'signed_license');
  const integralRatio =
    resolvedSourceDuration > 0 ? cut.durationSec / resolvedSourceDuration : 0;
  const noIntegralReuploadPassed =
    hasExpressFullRights ||
    resolvedSourceDuration <= 15 ||
    integralRatio < 0.9;

  const transformativeSignals: string[] = [];
  if (hasDynamicEdit) transformativeSignals.push('Zoom dinâmico 9:16 em momentos de tensão');
  if (hasFastTransitions) transformativeSignals.push('Cortes rápidos rítmicos');
  if (hasColoredCaptions) transformativeSignals.push('Legendas PT-BR coloridas e destacadas');
  else if (hasCaptions) transformativeSignals.push('Legendas PT-BR sincronizadas/traduzidas');
  if (hasReaction) transformativeSignals.push('Comentário/reação contextual no topo');
  if (hasNarration) transformativeSignals.push('Narração por voz de IA em PT-BR');
  if (hasRhythmicSoundtrack) transformativeSignals.push('Trilha rítmica intensa livre de direitos');

  const fairUseCommentaryEligible =
    noIntegralReuploadPassed &&
    hasDynamicEdit &&
    (hasReaction || hasNarration || hasCaptions);

  // At least 2 independent transformative layers (e.g. dynamic edit + captions/reaction/narration)
  const transformativeAdded =
    transformativeSignals.length >= 2 && (hasCaptions || hasReaction || hasNarration);

  const antiDuplicationPassed = Boolean(cut.deduplicationReport?.passed);
  const durationWithinShortsBounds = cut.durationSec >= 1 && cut.durationSec <= 60.5;

  const matchedSafety = DISALLOWED_ACCEPTABLE_USE_PATTERNS.find((p) => p.regex.test(combinedText));
  const brandSafe = !matchedSafety;

  const blockReasons: string[] = [];
  const reviewReasons: string[] = [];
  const recommendations: string[] = [];

  if (!rightsVerified) {
    blockReasons.push('Fonte sem comprovação documental ativa (rights_verified).');
    recommendations.push('Audite e vincule prova documental SHA-256 antes de publicar.');
  }
  if (!commercialLicense) {
    blockReasons.push('Licença da fonte não autoriza derivação comercial.');
    recommendations.push('Use fonte CC BY / CC0 / Domínio Público ou contrato comercial assinado.');
  }
  if (!noRestrictedMusic) {
    blockReasons.push('Áudio/música de terceiros com restrição para monetização comercial.');
    recommendations.push('Substitua a faixa por trilha rítmica livre de direitos e ative narração por voz de IA.');
  }
  if (!brandSafe && matchedSafety) {
    blockReasons.push(`Conteúdo retido pelas normas de uso aceitável (${matchedSafety.label}).`);
    recommendations.push('Remova termos ou trechos incompatíveis com políticas de anunciantes.');
  }
  if (!noIntegralReuploadPassed) {
    blockReasons.push(
      `Trecho representa ${(integralRatio * 100).toFixed(0)}% do vídeo fonte sem autorização expressa de republicação integral.`
    );
    recommendations.push('Recorte um destaque menor focado em comentário/reação (<90% da fonte) com narração de IA.');
  }
  if (!antiDuplicationPassed) {
    blockReasons.push(
      cut.deduplicationReport?.reason || 'Pendente ou reprovado na auditoria anti-duplicação.'
    );
    recommendations.push('Selecione um trecho inédito sem sobreposição com cortes anteriores.');
  }
  if (!durationWithinShortsBounds) {
    reviewReasons.push(
      `Duração (${cut.durationSec.toFixed(1)}s) fora do intervalo ideal de YouTube Shorts (1s–60s).`
    );
    recommendations.push('Ajuste o corte para no máximo 60 segundos.');
  }
  if (!transformativeAdded || !fairUseCommentaryEligible) {
    reviewReasons.push(
      'Valor transformativo insuficiente para uso aceitável de comentário/reação na monetização.'
    );
    recommendations.push(
      'Mantenha narração por voz de IA, zoom dinâmico, reação no topo e legendas coloridas ativos.'
    );
  }

  const status: MonetizationComplianceReport['status'] =
    blockReasons.length > 0
      ? 'blocked'
      : reviewReasons.length > 0
        ? 'review_required'
        : 'eligible';

  const eligible = status === 'eligible';
  const reason = eligible
    ? `Apto para monetização e uso aceitável de comentário/reação (${transformativeSignals.join(' + ')}).`
    : [...blockReasons, ...reviewReasons].join(' ');

  return {
    checkedAt: nowIso,
    eligible,
    status,
    checks: {
      rightsVerified,
      commercialLicense,
      noRestrictedMusic,
      transformativeAdded,
      antiDuplicationPassed,
      durationWithinShortsBounds,
      brandSafe,
      fairUseCommentaryEligible,
      noIntegralReuploadPassed,
    },
    transformativeSignals,
    reason,
    recommendations,
  };
}
