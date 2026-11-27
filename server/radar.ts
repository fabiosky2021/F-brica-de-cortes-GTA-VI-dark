import type { RadarResult } from '../src/types.ts';

export function isYouTubeConfigured(): boolean {
  const key = process.env.YOUTUBE_API_KEY;
  return Boolean(key && key !== 'MY_YOUTUBE_API_KEY' && key.trim().length > 8);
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
  const formatted =
    hrs > 0
      ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return { seconds: totalSeconds, formatted };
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
    liveStreamingDetails?: {
      actualStartTime?: string;
      actualEndTime?: string;
      concurrentViewers?: string;
    };
  }>;
  error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
}

function formatYouTubeError(status: number, body?: { error?: { message?: string; errors?: Array<{ reason?: string }> } }): string {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  const msg = body?.error?.message ?? '';
  if (status === 400 || reason === 'keyInvalid' || msg.toLowerCase().includes('api key')) {
    return 'YOUTUBE_API_KEY inválida. Verifique a chave da YouTube Data API v3 em Settings > Secrets.';
  }
  if (status === 403 && reason.includes('quota')) {
    return 'Cota diária da YouTube Data API v3 excedida. Tente novamente mais tarde ou envie um vídeo autorizado manualmente.';
  }
  if (status === 403) {
    return `Acesso negado pela YouTube Data API v3 (${msg || 'verifique se a YouTube Data API v3 está ativada no projeto'}).`;
  }
  return `Erro na YouTube Data API v3 (HTTP ${status}): ${msg || 'falha ao consultar vídeos.'}`;
}

/**
 * RADAR: Searches real GTA 6 gameplays & active livestreams via YouTube Data API v3.
 * Deduplicates by videoId, accurately identifies active live broadcasts, and strictly marks
 * results as link-only (no DRM bypass).
 */
export async function searchGta6YouTubeVideos(params: {
  query?: string;
  maxResults?: number;
  existingIds?: Set<string>;
}): Promise<{
  results: RadarResult[];
  skippedDuplicates: number;
  liveCount: number;
  queryUsed: string;
}> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!isYouTubeConfigured() || !apiKey) {
    throw new Error(
      'YOUTUBE_API_KEY não configurada no servidor. Adicione a chave da YouTube Data API v3 nas variáveis de ambiente (Secrets) ou envie um vídeo de gameplay autorizado manualmente.'
    );
  }

  const queryUsed = params.query?.trim() || 'GTA 6 gameplay live';
  const maxResults = Math.max(1, Math.min(15, params.maxResults ?? 8));
  const liveQuery = queryUsed.replace(/\b(live|ao vivo|stream)\b/gi, '').replace(/\s+/g, ' ').trim() || 'GTA 6';

  const generalSearchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  generalSearchUrl.searchParams.set('part', 'snippet');
  generalSearchUrl.searchParams.set('type', 'video');
  generalSearchUrl.searchParams.set('q', queryUsed);
  generalSearchUrl.searchParams.set('maxResults', String(maxResults));
  generalSearchUrl.searchParams.set('order', 'relevance');
  generalSearchUrl.searchParams.set('key', apiKey);

  const liveSearchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  liveSearchUrl.searchParams.set('part', 'snippet');
  liveSearchUrl.searchParams.set('type', 'video');
  liveSearchUrl.searchParams.set('eventType', 'live');
  liveSearchUrl.searchParams.set('q', liveQuery);
  liveSearchUrl.searchParams.set('maxResults', '4');
  liveSearchUrl.searchParams.set('key', apiKey);

  const [generalRes, liveSettled] = await Promise.all([
    fetch(generalSearchUrl, { signal: AbortSignal.timeout(15000) }),
    fetch(liveSearchUrl, { signal: AbortSignal.timeout(15000) }).catch(() => null),
  ]);

  const searchJson = (await generalRes.json()) as YouTubeSearchResponse;
  if (!generalRes.ok) {
    throw new Error(formatYouTubeError(generalRes.status, searchJson));
  }

  let liveItems: NonNullable<YouTubeSearchResponse['items']> = [];
  if (liveSettled && liveSettled.ok) {
    const liveJson = (await liveSettled.json().catch(() => ({}))) as YouTubeSearchResponse;
    liveItems = liveJson.items ?? [];
  }

  const seenInBatch = new Set<string>();
  const uniqueIds: string[] = [];
  let skippedDuplicates = 0;

  // Prioritize active live broadcasts first, then general gameplay results
  for (const item of [...liveItems, ...(searchJson.items ?? [])]) {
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
  videosUrl.searchParams.set('part', 'snippet,contentDetails,liveStreamingDetails');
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
      return {
        id,
        title: v.snippet?.title ?? 'Sem título',
        channelTitle: v.snippet?.channelTitle ?? 'Canal desconhecido',
        publishedAt: v.snippet?.publishedAt ?? now,
        durationText,
        durationSec: dur.seconds,
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnailUrl:
          v.snippet?.thumbnails?.high?.url ??
          v.snippet?.thumbnails?.medium?.url ??
          '',
        isLive,
        mediaAccessStatus: 'youtube_link_only_requires_authorized_upload',
        accessNotice: isLive
          ? 'Transmissão AO VIVO identificada via YouTube Data API v3. Envie gravação autorizada para análise e cortes sem burlar DRM.'
          : 'Descoberto via YouTube Data API v3. O download automático não é realizado sem autorização da fonte; envie o arquivo MP4 autorizado para análise e cortes.',
        foundAt: now,
        rightsAuditStatus: 'pending_review',
        contactRecord: null,
      };
    });

  // Keep active live broadcasts at the top of the list
  results.sort((a, b) => Number(b.isLive) - Number(a.isLive));
  const liveCount = results.filter((r) => r.isLive).length;

  return { results, skippedDuplicates, liveCount, queryUsed };
}
