import type { RadarResult } from '../src/types.ts';
import { getMaxVideoDurationSec } from './ffmpeg.ts';
import { isPermissiveOpenLicenseUrl } from './rightsGuard.ts';

export function isYouTubeConfigured(): boolean {
  const key = process.env.YOUTUBE_API_KEY;
  return Boolean(key && key !== 'MY_YOUTUBE_API_KEY' && key.trim().length > 8);
}

export function getMaxAcquisitionBytes(): number {
  const parsed = Number(process.env.MAX_ACQUISITION_FILE_BYTES || String(350 * 1024 * 1024));
  return Number.isFinite(parsed) && parsed >= 5 * 1024 * 1024
    ? Math.min(500 * 1024 * 1024, Math.floor(parsed))
    : 350 * 1024 * 1024;
}

function cleanExternalText(value: unknown, maxLen = 220): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function formatDurationText(totalSeconds: number, isLive = false): string {
  if (isLive) return 'AO VIVO';
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '--:--';
  const rounded = Math.round(totalSeconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  return hrs > 0
    ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function parseIso8601Duration(iso?: string, isLive = false): {
  seconds: number;
  formatted: string;
} {
  if (isLive) {
    return { seconds: 0, formatted: 'AO VIVO' };
  }
  if (!iso) {
    return { seconds: 0, formatted: '--:--' };
  }
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) {
    return { seconds: 0, formatted: '--:--' };
  }
  const hrs = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  const totalSeconds = hrs * 3600 + mins * 60 + secs;
  return {
    seconds: totalSeconds,
    formatted: formatDurationText(totalSeconds, false),
  };
}

export function deriveShortLicenseLabel(licenseUrl?: string, fallbackName?: string): string {
  const url = (licenseUrl || '').toLowerCase();
  if (url.includes('/publicdomain/zero/')) return 'CC0 1.0 (Domínio Público)';
  if (url.includes('/publicdomain/mark/')) return 'Public Domain Mark 1.0';
  if (url.includes('/licenses/by-sa/')) {
    const ver = url.match(/by-sa\/([0-9.]+)/)?.[1] || '';
    return `CC BY-SA ${ver}`.trim();
  }
  if (url.includes('/licenses/by-nc-nd/')) return 'CC BY-NC-ND (Incompatível p/ cortes comerciais)';
  if (url.includes('/licenses/by-nc-sa/')) return 'CC BY-NC-SA (Uso não comercial)';
  if (url.includes('/licenses/by-nc/')) return 'CC BY-NC (Uso não comercial)';
  if (url.includes('/licenses/by-nd/')) return 'CC BY-ND (Sem derivados)';
  if (url.includes('/licenses/by/')) {
    const ver = url.match(/licenses\/by\/([0-9.]+)/)?.[1] || '';
    return `CC BY ${ver}`.trim();
  }
  return cleanExternalText(fallbackName || '', 80) || 'Licença não verificada';
}

interface YouTubeSearchResponse {
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      channelTitle?: string;
      publishedAt?: string;
      liveBroadcastContent?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
  error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
}

interface YouTubeVideosResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      publishedAt?: string;
      liveBroadcastContent?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
      };
    };
    contentDetails?: {
      duration?: string;
    };
    status?: {
      license?: string;
    };
    liveStreamingDetails?: {
      actualStartTime?: string;
      actualEndTime?: string;
      concurrentViewers?: string;
    };
  }>;
  error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
}

function formatYouTubeError(
  status: number,
  body?: { error?: { message?: string; errors?: Array<{ reason?: string }> } }
): string {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  const msg = body?.error?.message ?? '';
  if (status === 400 || reason === 'keyInvalid' || msg.toLowerCase().includes('api key')) {
    return 'YOUTUBE_API_KEY inválida. Verifique a chave da YouTube Data API v3 em Settings > Secrets.';
  }
  if (status === 403 && reason.includes('quota')) {
    return 'Cota diária da YouTube Data API v3 excedida. Usando repositórios abertos verificáveis ou envie um vídeo autorizado.';
  }
  if (status === 403) {
    return `Acesso negado pela YouTube Data API v3 (${msg || 'verifique se a YouTube Data API v3 está ativada no projeto'}).`;
  }
  return `Erro na YouTube Data API v3 (HTTP ${status}): ${msg || 'falha ao consultar vídeos.'}`;
}

/**
 * RADAR: Searches real GTA 6 gameplays & active livestreams via YouTube Data API v3.
 * Also flags CC-BY YouTube results while strictly respecting DRM / Terms (no scraping download).
 */
export async function searchGta6YouTubeVideos(params: {
  query?: string;
  maxResults?: number;
  existingIds?: Set<string>;
  preferCreativeCommons?: boolean;
}): Promise<{
  results: RadarResult[];
  skippedDuplicates: number;
  liveCount: number;
  queryUsed: string;
}> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!isYouTubeConfigured() || !apiKey) {
    throw new Error(
      'YOUTUBE_API_KEY não configurada no servidor. Adicione a chave da YouTube Data API v3 em Settings > Secrets ou utilize os conectores abertos autônomos.'
    );
  }

  const queryUsed = params.query?.trim() || 'GTA 6 gameplay live';
  const maxResults = Math.max(1, Math.min(15, params.maxResults ?? 8));
  const liveQuery =
    queryUsed
      .replace(/\b(live|ao vivo|stream)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || 'GTA 6';

  const generalSearchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  generalSearchUrl.searchParams.set('part', 'snippet');
  generalSearchUrl.searchParams.set('type', 'video');
  generalSearchUrl.searchParams.set('q', queryUsed);
  generalSearchUrl.searchParams.set('maxResults', String(maxResults));
  generalSearchUrl.searchParams.set('order', 'relevance');
  generalSearchUrl.searchParams.set('key', apiKey);

  const ccSearchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  ccSearchUrl.searchParams.set('part', 'snippet');
  ccSearchUrl.searchParams.set('type', 'video');
  ccSearchUrl.searchParams.set('videoLicense', 'creativeCommon');
  ccSearchUrl.searchParams.set('q', liveQuery);
  ccSearchUrl.searchParams.set('maxResults', '4');
  ccSearchUrl.searchParams.set('key', apiKey);

  const liveSearchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  liveSearchUrl.searchParams.set('part', 'snippet');
  liveSearchUrl.searchParams.set('type', 'video');
  liveSearchUrl.searchParams.set('eventType', 'live');
  liveSearchUrl.searchParams.set('q', liveQuery);
  liveSearchUrl.searchParams.set('maxResults', '4');
  liveSearchUrl.searchParams.set('key', apiKey);

  const [generalRes, ccSettled, liveSettled] = await Promise.all([
    fetch(generalSearchUrl, { signal: AbortSignal.timeout(15000) }),
    fetch(ccSearchUrl, { signal: AbortSignal.timeout(15000) }).catch(() => null),
    fetch(liveSearchUrl, { signal: AbortSignal.timeout(15000) }).catch(() => null),
  ]);

  const searchJson = (await generalRes.json()) as YouTubeSearchResponse;
  if (!generalRes.ok) {
    throw new Error(formatYouTubeError(generalRes.status, searchJson));
  }

  let ccItems: NonNullable<YouTubeSearchResponse['items']> = [];
  if (ccSettled && ccSettled.ok) {
    const ccJson = (await ccSettled.json().catch(() => ({}))) as YouTubeSearchResponse;
    ccItems = ccJson.items ?? [];
  }

  let liveItems: NonNullable<YouTubeSearchResponse['items']> = [];
  if (liveSettled && liveSettled.ok) {
    const liveJson = (await liveSettled.json().catch(() => ({}))) as YouTubeSearchResponse;
    liveItems = liveJson.items ?? [];
  }

  const seenInBatch = new Set<string>();
  const uniqueIds: string[] = [];
  let skippedDuplicates = 0;

  // Prioritize YouTube CC-BY candidates & active live broadcasts first, then general results
  for (const item of [...ccItems, ...liveItems, ...(searchJson.items ?? [])]) {
    const vid = item.id?.videoId;
    if (!vid) continue;
    if (seenInBatch.has(vid)) {
      skippedDuplicates++;
      continue;
    }
    seenInBatch.add(vid);
    if (params.existingIds?.has(vid)) {
      skippedDuplicates++;
    }
    uniqueIds.push(vid);
  }

  const cappedIds = uniqueIds.slice(0, maxResults + 4);
  if (cappedIds.length === 0) {
    return { results: [], skippedDuplicates, liveCount: 0, queryUsed };
  }

  const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
  videosUrl.searchParams.set('part', 'snippet,contentDetails,liveStreamingDetails,status');
  videosUrl.searchParams.set('id', cappedIds.join(','));
  videosUrl.searchParams.set('key', apiKey);

  const videosRes = await fetch(videosUrl, {
    signal: AbortSignal.timeout(15000),
  });
  const videosJson = (await videosRes.json()) as YouTubeVideosResponse;
  if (!videosRes.ok) {
    throw new Error(formatYouTubeError(videosRes.status, videosJson));
  }

  const now = new Date().toISOString();
  const results: RadarResult[] = (videosJson.items ?? [])
    .filter((v) => Boolean(v.id))
    .map((v) => {
      const id = v.id!;
      const isLive =
        v.snippet?.liveBroadcastContent === 'live' ||
        Boolean(v.liveStreamingDetails?.actualStartTime && !v.liveStreamingDetails?.actualEndTime);
      const isUpcoming = v.snippet?.liveBroadcastContent === 'upcoming';
      const dur = parseIso8601Duration(v.contentDetails?.duration, isLive);
      const durationText = isUpcoming && !isLive ? 'AGENDADA' : dur.formatted;
      const ytLicense = v.status?.license === 'creativeCommon' ? 'YouTube Creative Commons (CC BY)' : 'YouTube Standard License';
      return {
        id,
        title: cleanExternalText(v.snippet?.title, 180) || 'Sem título',
        channelTitle: cleanExternalText(v.snippet?.channelTitle, 120) || 'Canal desconhecido',
        publishedAt: v.snippet?.publishedAt ?? now,
        durationText,
        durationSec: dur.seconds,
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnailUrl:
          v.snippet?.thumbnails?.high?.url ??
          v.snippet?.thumbnails?.medium?.url ??
          '',
        isLive,
        sourceProvider: 'youtube',
        licenseShortName: ytLicense,
        mediaAccessStatus: 'youtube_link_only_requires_authorized_upload',
        accessNotice:
          v.status?.license === 'creativeCommon'
            ? 'YouTube CC-BY identificado via API oficial. Sem extração automática de stream (DRM/termos preservados); acione CONTATO para solicitar link espelho direto ou envie o arquivo autorizado.'
            : isLive
              ? 'Transmissão AO VIVO identificada via YouTube Data API v3. Requer autorização via CONTATO ou envio autorizado.'
              : 'Descoberto via YouTube Data API v3. Download direto bloqueado por política sem DRM bypass; acione CONTATO ou forneça licença documental.',
        foundAt: now,
        rightsAuditStatus: 'pending_review',
        acquisitionStatus: 'permission_pending',
        contactRecord: null,
      };
    });

  results.sort((a, b) => Number(b.isLive) - Number(a.isLive));
  const liveCount = results.filter((r) => r.isLive).length;

  return { results, skippedDuplicates, liveCount, queryUsed };
}

interface ArchiveSearchDoc {
  identifier?: string;
  title?: string | string[];
  creator?: string | string[];
  publicdate?: string;
  addeddate?: string;
  licenseurl?: string;
}

interface ArchiveMetadataFile {
  name?: string;
  source?: string;
  format?: string;
  size?: string | number;
  length?: string | number;
  width?: string | number;
  height?: string | number;
}

interface ArchiveMetadataResponse {
  metadata?: {
    identifier?: string;
    title?: string | string[];
    creator?: string | string[];
    description?: string | string[];
    subject?: string | string[];
    uploader?: string;
    publicdate?: string;
    addeddate?: string;
    licenseurl?: string;
  };
  files?: ArchiveMetadataFile[];
}

export function detectNonGameplayOrAiContent(
  title?: unknown,
  description?: unknown,
  subjects?: unknown
): { isMismatch: boolean; matchedTerm?: string } {
  const parts: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === 'string') parts.push(v);
    else if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === 'string') parts.push(item);
      }
    }
  };
  add(title);
  add(description);
  add(subjects);
  const combined = parts.join(' ').toLowerCase();

  const rejectPatterns: Array<{ regex: RegExp; label: string }> = [
    {
      regex: /\b(ai-generated|ai_generated|aiart|aivideo|ai art|ai video|generated by ai)\b/i,
      label: 'gerado por IA (ai-generated/aiart/aivideo)',
    },
    {
      regex: /\b(loading[-_\s]?screen|loadingscreen)\b/i,
      label: 'cartão/tela de carregamento (loading-screen)',
    },
    {
      regex: /\b(parody|paródia)\b/i,
      label: 'paródia/humor ilustrado',
    },
    {
      regex: /\b(not footage from any game|not footage|not actual footage|not in-game footage)\b/i,
      label: 'declaração explícita de não ser filmagem de jogo',
    },
    {
      regex: /\b(original illustration|illustration|ilustração|fan art|fanart|poster|pôster|concept art)\b/i,
      label: 'ilustração/arte/pôster conceitual (não é gameplay)',
    },
  ];

  for (const p of rejectPatterns) {
    if (p.regex.test(combined)) {
      return { isMismatch: true, matchedTerm: p.label };
    }
  }
  return { isMismatch: false };
}

function firstString(val: string | string[] | undefined, fallback = ''): string {
  if (Array.isArray(val)) return String(val[0] ?? fallback);
  if (typeof val === 'string') return val;
  return fallback;
}

function scoreArchiveVideoCandidate(title: string, query: string): number {
  const t = title.toLowerCase();
  const qWords = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  let score = 50;
  if (/\bgta\s*(6|vi)\b/i.test(t) || /\bgrand theft auto\s*(6|vi)\b/i.test(t)) score += 35;
  if (/\bgameplay\b|\bfree roam\b|\bvice city\b/i.test(t)) score += 15;
  if (/\bgta\b|\bgrand theft auto\b/i.test(t)) score += 10;
  for (const w of qWords) {
    if (t.includes(w)) score += 4;
  }
  return Math.min(100, score);
}

/**
 * Conector Autônomo Real: Internet Archive (archive.org)
 * Busca vídeos públicos GTA 6 / GTA VI / Grand Theft Auto com licença aberta verificável.
 * Verifica arquivos MP4/WebM/MKV reais via /metadata/<identifier> sem inventar links.
 */
export async function searchInternetArchiveGtaVideos(params?: {
  query?: string;
  rows?: number;
  existingIds?: Set<string>;
}): Promise<{
  results: RadarResult[];
  skippedDuplicates: number;
  queryUsed: string;
}> {
  const rawQuery = (params?.query || '').trim();
  const sanitizedTerms = rawQuery
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\b(live|ao vivo|no commentary|walkthrough|4k|60fps)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const searchExpression =
    sanitizedTerms && !/^(gta\s*(6|vi))$/i.test(sanitizedTerms)
      ? `mediatype:movies AND (${sanitizedTerms.split(' ').map((w) => `"${w}"`).join(' AND ')}) AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)`
      : `mediatype:movies AND ("GTA 6" OR "GTA VI" OR "Grand Theft Auto") AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)`;

  const rows = Math.max(4, Math.min(20, params?.rows ?? 12));
  const searchUrl = new URL('https://archive.org/advancedsearch.php');
  searchUrl.searchParams.set('q', searchExpression);
  searchUrl.searchParams.append('fl[]', 'identifier');
  searchUrl.searchParams.append('fl[]', 'title');
  searchUrl.searchParams.append('fl[]', 'creator');
  searchUrl.searchParams.append('fl[]', 'publicdate');
  searchUrl.searchParams.append('fl[]', 'addeddate');
  searchUrl.searchParams.append('fl[]', 'licenseurl');
  searchUrl.searchParams.set('sort[]', 'publicdate desc');
  searchUrl.searchParams.set('rows', String(rows));
  searchUrl.searchParams.set('page', '1');
  searchUrl.searchParams.set('output', 'json');

  const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(15000) });
  if (!searchRes.ok) {
    throw new Error(`Internet Archive indisponível (HTTP ${searchRes.status}).`);
  }

  const searchPayload = (await searchRes.json()) as {
    response?: { docs?: ArchiveSearchDoc[] };
  };
  const docs = searchPayload.response?.docs ?? [];

  const maxBytes = getMaxAcquisitionBytes();
  const maxDurationSec = getMaxVideoDurationSec();
  const results: RadarResult[] = [];
  let skippedDuplicates = 0;

  // Prioritize candidates mentioning GTA 6 / GTA VI first before checking metadata
  const prioritized = [...docs].sort((a, b) => {
    const aScore = scoreArchiveVideoCandidate(firstString(a.title, a.identifier || ''), rawQuery);
    const bScore = scoreArchiveVideoCandidate(firstString(b.title, b.identifier || ''), rawQuery);
    return bScore - aScore;
  });

  let metadataFetched = 0;
  for (const doc of prioritized) {
    const identifier = cleanExternalText(doc.identifier, 120);
    if (!identifier || !/^[a-zA-Z0-9._-]+$/.test(identifier)) continue;

    const sourceId = `ia:${identifier}`;
    if (params?.existingIds?.has(sourceId)) {
      skippedDuplicates++;
      continue;
    }
    if (metadataFetched >= 6) break;
    metadataFetched++;

    try {
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
        signal: AbortSignal.timeout(12000),
      });
      if (!metaRes.ok) continue;
      const metaJson = (await metaRes.json()) as ArchiveMetadataResponse;
      const meta = metaJson.metadata;
      const files = metaJson.files ?? [];
      if (!meta) continue;

      const licenseUrl = cleanExternalText(meta.licenseurl || doc.licenseurl || '', 300);
      const isPermissive = isPermissiveOpenLicenseUrl(licenseUrl);
      const licenseShort = deriveShortLicenseLabel(licenseUrl);

      // Select best real MP4/WebM video file within byte & duration caps
      const videoCandidates = files
        .filter((f) => {
          if (!f.name || typeof f.name !== 'string') return false;
          const lower = f.name.toLowerCase();
          if (!/\.(mp4|webm|mov|mkv)$/.test(lower)) return false;
          // Exclude corrupted thumbs or metadata previews
          if (lower.endsWith('.gif') || lower.includes('__ia_thumb')) return false;
          const sizeBytes = Number(f.size || 0);
          if (!Number.isFinite(sizeBytes) || sizeBytes <= 4096 || sizeBytes > maxBytes) return false;
          const lenSec = Number(f.length || 0);
          if (Number.isFinite(lenSec) && lenSec > 0 && (lenSec < 5 || lenSec > maxDurationSec)) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          // Prefer original MP4 with good size
          const aMp4 = String(a.name).toLowerCase().endsWith('.mp4') ? 1 : 0;
          const bMp4 = String(b.name).toLowerCase().endsWith('.mp4') ? 1 : 0;
          if (bMp4 !== aMp4) return bMp4 - aMp4;
          const aOrig = a.source === 'original' ? 1 : 0;
          const bOrig = b.source === 'original' ? 1 : 0;
          if (bOrig !== aOrig) return bOrig - aOrig;
          return Number(a.size || 0) - Number(b.size || 0);
        });

      const chosenFile = videoCandidates[0];
      if (!chosenFile?.name) continue;

      const encodedFilePath = chosenFile.name
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const directMediaUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedFilePath}`;
      const durationSec = Math.round((Number(chosenFile.length) || 0) * 100) / 100;
      const title = cleanExternalText(firstString(meta.title, identifier), 180) || identifier;
      const mismatch = detectNonGameplayOrAiContent(title, meta.description, meta.subject);

      const channelTitle =
        cleanExternalText(firstString(meta.creator, meta.uploader || 'Internet Archive Contributor'), 120) ||
        'Internet Archive Contributor';
      const publishedAt =
        cleanExternalText(meta.publicdate || meta.addeddate || new Date().toISOString(), 40) ||
        new Date().toISOString();
      const sizeBytes = Number(chosenFile.size || 0);
      const now = new Date().toISOString();

      const mediaAccessStatus = mismatch.isMismatch
        ? ('rejected_content_mismatch' as const)
        : isPermissive
          ? ('verified_open_license_downloadable' as const)
          : ('license_incompatible_requires_permission' as const);

      const rightsAuditStatus = mismatch.isMismatch
        ? ('rejected' as const)
        : ('pending_review' as const);

      const acquisitionStatus = mismatch.isMismatch
        ? ('permission_pending' as const)
        : isPermissive
          ? ('not_acquired' as const)
          : ('permission_pending' as const);

      const accessNotice = mismatch.isMismatch
        ? `Fonte rejeitada pelo RADAR: metadados oficiais indicam ${mismatch.matchedTerm} e não filmagem de gameplay real de GTA VI (rejected_content_mismatch).`
        : isPermissive
          ? `Fonte pública Internet Archive com licença declarada [${licenseShort}]. Pronta para auditoria do VERIFICADOR e download legal via AQUISIÇÃO.`
          : `Fonte Internet Archive com licença restrita/não compatível [${licenseShort}]. Requer permissão expressa antes do uso.`;

      results.push({
        id: sourceId,
        title,
        channelTitle,
        publishedAt,
        durationText: durationSec > 0 ? formatDurationText(durationSec) : 'MP4',
        durationSec,
        url: `https://archive.org/details/${encodeURIComponent(identifier)}`,
        thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        isLive: false,
        sourceProvider: 'archive_org',
        licenseUrl: licenseUrl || undefined,
        licenseShortName: licenseShort,
        directMediaUrl,
        mediaFileSizeBytes: sizeBytes,
        mediaAccessStatus,
        accessNotice,
        foundAt: now,
        rightsAuditStatus,
        acquisitionStatus,
        contactRecord: null,
        commercialViabilityScore: mismatch.isMismatch ? 0 : scoreArchiveVideoCandidate(title, rawQuery),
        longGameplaySuitable: !mismatch.isMismatch && durationSec >= 30,
      });
    } catch {
      // Skip malformed item metadata gracefully without failing batch
    }
  }

  return {
    results,
    skippedDuplicates,
    queryUsed: searchExpression,
  };
}

interface WikimediaQueryResponse {
  query?: {
    pages?: Record<
      string,
      {
        pageid?: number;
        title?: string;
        imageinfo?: Array<{
          url?: string;
          descriptionurl?: string;
          size?: number;
          mime?: string;
          duration?: number;
          extmetadata?: {
            LicenseShortName?: { value?: string };
            LicenseUrl?: { value?: string };
            Artist?: { value?: string };
            DateTimeOriginal?: { value?: string };
          };
        }>;
      }
    >;
  };
}

/**
 * Conector Autônomo Real: Wikimedia Commons API
 * Busca arquivos de vídeo públicos sob Creative Commons / Domínio Público.
 */
export async function searchWikimediaCommonsVideos(params?: {
  query?: string;
  limit?: number;
  existingIds?: Set<string>;
}): Promise<{
  results: RadarResult[];
  skippedDuplicates: number;
  queryUsed: string;
}> {
  const queryUsed =
    (params?.query || '').trim().replace(/[^a-zA-Z0-9\s-]/g, ' ').trim() || 'Grand Theft Auto';
  const limit = Math.max(3, Math.min(10, params?.limit ?? 6));

  const apiUrl = new URL('https://commons.wikimedia.org/w/api.php');
  apiUrl.searchParams.set('action', 'query');
  apiUrl.searchParams.set('generator', 'search');
  apiUrl.searchParams.set('gsrnamespace', '6');
  apiUrl.searchParams.set('gsrsearch', `${queryUsed} filetype:video`);
  apiUrl.searchParams.set('gsrlimit', String(limit));
  apiUrl.searchParams.set('prop', 'imageinfo');
  apiUrl.searchParams.set('iiprop', 'url|size|mime|extmetadata');
  apiUrl.searchParams.set('format', 'json');
  apiUrl.searchParams.set('origin', '*');

  const res = await fetch(apiUrl, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    throw new Error(`Wikimedia Commons indisponível (HTTP ${res.status}).`);
  }
  const payload = (await res.json()) as WikimediaQueryResponse;
  const pages = Object.values(payload.query?.pages ?? {});
  const maxBytes = getMaxAcquisitionBytes();
  const maxDurationSec = getMaxVideoDurationSec();

  const results: RadarResult[] = [];
  let skippedDuplicates = 0;
  const now = new Date().toISOString();

  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info?.url || !info.mime?.startsWith('video/')) continue;
    const sizeBytes = Number(info.size || 0);
    if (sizeBytes <= 4096 || sizeBytes > maxBytes) continue;
    const durSec = Number(info.duration || 0);
    if (durSec > maxDurationSec) continue;

    const sourceId = `wm:${page.pageid ?? cleanExternalText(page.title, 60)}`;
    if (params?.existingIds?.has(sourceId)) {
      skippedDuplicates++;
      continue;
    }

    const licenseUrl = cleanExternalText(info.extmetadata?.LicenseUrl?.value || '', 300);
    const licenseShort = deriveShortLicenseLabel(
      licenseUrl,
      info.extmetadata?.LicenseShortName?.value
    );
    const isPermissive = isPermissiveOpenLicenseUrl(licenseUrl);
    const cleanTitle = cleanExternalText((page.title || '').replace(/^File:/i, ''), 180) || sourceId;
    if (
      /\bgta\b|\bgrand\s*theft\s*auto\b|\bvice\s*city\b/i.test(queryUsed) &&
      !/\b(gta|grand[\s_-]*theft[\s_-]*auto|vice[\s_-]*city)\b/i.test(cleanTitle)
    ) {
      continue;
    }
    const artist = cleanExternalText(info.extmetadata?.Artist?.value || 'Wikimedia Commons Author', 120);

    results.push({
      id: sourceId,
      title: cleanTitle,
      channelTitle: artist,
      publishedAt: cleanExternalText(info.extmetadata?.DateTimeOriginal?.value || now, 40) || now,
      durationText: durSec > 0 ? formatDurationText(durSec) : 'VIDEO',
      durationSec: durSec,
      url: info.descriptionurl || info.url,
      thumbnailUrl: '',
      isLive: false,
      sourceProvider: 'wikimedia_commons',
      licenseUrl: licenseUrl || undefined,
      licenseShortName: licenseShort,
      directMediaUrl: info.url,
      mediaFileSizeBytes: sizeBytes,
      mediaAccessStatus: isPermissive
        ? 'verified_open_license_downloadable'
        : 'license_incompatible_requires_permission',
      accessNotice: isPermissive
        ? `Wikimedia Commons [${licenseShort}]. Pronta para auditoria do VERIFICADOR e aquisição legal.`
        : `Wikimedia Commons [${licenseShort}]. Licença requer autorização ou substituição antes de corte comercial.`,
      foundAt: now,
      rightsAuditStatus: 'pending_review',
      acquisitionStatus: isPermissive ? 'not_acquired' : 'permission_pending',
      contactRecord: null,
    });
  }

  return { results, skippedDuplicates, queryUsed };
}

const AUTONOMOUS_GTA_QUERIES = [
  'GTA 6 gameplay',
  'GTA VI Vice City',
  'Grand Theft Auto VI',
  'Grand Theft Auto gameplay',
];

export async function discoverAutonomousSources(params?: {
  query?: string;
  existingIds?: Set<string>;
  cycleIndex?: number;
}): Promise<{
  results: RadarResult[];
  skippedDuplicates: number;
  liveCount: number;
  queryUsed: string;
  connectorNotes: string[];
  connectorErrors: string[];
}> {
  const existingIds = params?.existingIds ?? new Set<string>();
  const queryUsed =
    params?.query?.trim() ||
    AUTONOMOUS_GTA_QUERIES[(params?.cycleIndex ?? 0) % AUTONOMOUS_GTA_QUERIES.length];

  const connectorNotes: string[] = [];
  const connectorErrors: string[] = [];
  const merged: RadarResult[] = [];
  let skippedDuplicates = 0;
  let liveCount = 0;

  const [iaRes, wmRes, ytRes] = await Promise.allSettled([
    searchInternetArchiveGtaVideos({ query: queryUsed, rows: 12, existingIds }),
    searchWikimediaCommonsVideos({ query: queryUsed, limit: 6, existingIds }),
    isYouTubeConfigured()
      ? searchGta6YouTubeVideos({ query: `${queryUsed} live`, maxResults: 6, existingIds })
      : Promise.resolve(null),
  ]);

  if (iaRes.status === 'fulfilled') {
    merged.push(...iaRes.value.results);
    skippedDuplicates += iaRes.value.skippedDuplicates;
    connectorNotes.push(`Internet Archive: ${iaRes.value.results.length} vídeo(s) CC descoberto(s)`);
  } else {
    connectorErrors.push(
      `Internet Archive: ${iaRes.reason instanceof Error ? iaRes.reason.message : String(iaRes.reason)}`
    );
  }

  if (wmRes.status === 'fulfilled') {
    merged.push(...wmRes.value.results);
    skippedDuplicates += wmRes.value.skippedDuplicates;
    connectorNotes.push(`Wikimedia Commons: ${wmRes.value.results.length} vídeo(s) descoberto(s)`);
  } else {
    connectorErrors.push(
      `Wikimedia Commons: ${wmRes.reason instanceof Error ? wmRes.reason.message : String(wmRes.reason)}`
    );
  }

  if (ytRes.status === 'fulfilled' && ytRes.value) {
    merged.push(...ytRes.value.results);
    skippedDuplicates += ytRes.value.skippedDuplicates;
    liveCount += ytRes.value.liveCount;
    connectorNotes.push(`YouTube API v3: ${ytRes.value.results.length} referência(s) (${ytRes.value.liveCount} ao vivo)`);
  } else if (ytRes.status === 'rejected') {
    connectorErrors.push(
      `YouTube Data API v3: ${ytRes.reason instanceof Error ? ytRes.reason.message : String(ytRes.reason)}`
    );
  } else {
    connectorNotes.push('YouTube Data API v3: chave YOUTUBE_API_KEY ausente (operando com repositórios abertos)');
  }

  // Deduplicate within batch prioritizing downloadable open-license sources first
  const seen = new Set<string>();
  const unique = merged.filter((item) => {
    if (seen.has(item.id)) {
      skippedDuplicates++;
      return false;
    }
    seen.add(item.id);
    return true;
  });

  unique.sort((a, b) => {
    const aMismatch = a.mediaAccessStatus === 'rejected_content_mismatch' || a.rightsAuditStatus === 'rejected' ? 1 : 0;
    const bMismatch = b.mediaAccessStatus === 'rejected_content_mismatch' || b.rightsAuditStatus === 'rejected' ? 1 : 0;
    if (aMismatch !== bMismatch) return aMismatch - bMismatch;

    const aOpen = a.mediaAccessStatus === 'verified_open_license_downloadable' ? 1 : 0;
    const bOpen = b.mediaAccessStatus === 'verified_open_license_downloadable' ? 1 : 0;
    if (bOpen !== aOpen) return bOpen - aOpen;

    const aGta6 = /\bgta\s*(6|vi)\b|\bgrand\s*theft\s*auto\s*(6|vi)\b/i.test(a.title) ? 2 : /\bgta\b|\bgrand\s*theft\s*auto\b|\bvice\s*city\b/i.test(a.title) ? 1 : 0;
    const bGta6 = /\bgta\s*(6|vi)\b|\bgrand\s*theft\s*auto\s*(6|vi)\b/i.test(b.title) ? 2 : /\bgta\b|\bgrand\s*theft\s*auto\b|\bvice\s*city\b/i.test(b.title) ? 1 : 0;
    if (bGta6 !== aGta6) return bGta6 - aGta6;

    if (aOpen === 1 && bOpen === 1) {
      const aSize = a.mediaFileSizeBytes ?? Number.MAX_SAFE_INTEGER;
      const bSize = b.mediaFileSizeBytes ?? Number.MAX_SAFE_INTEGER;
      const aCompact = aSize <= 80 * 1024 * 1024 ? 1 : 0;
      const bCompact = bSize <= 80 * 1024 * 1024 ? 1 : 0;
      if (bCompact !== aCompact) return bCompact - aCompact;
      return aSize - bSize;
    }

    return Number(b.isLive) - Number(a.isLive);
  });

  return {
    results: unique,
    skippedDuplicates,
    liveCount,
    queryUsed,
    connectorNotes,
    connectorErrors,
  };
}
