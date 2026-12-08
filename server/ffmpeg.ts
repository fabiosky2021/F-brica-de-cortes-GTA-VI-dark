import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CaptionSegment } from '../src/types.ts';
import { ffmpegSemaphore } from './concurrency.ts';
import { TMP_DIR } from './storage.ts';

const execFileAsync = promisify(execFile);

const ALLOWED_VIDEO_CODECS = new Set([
  'h264',
  'hevc',
  'h265',
  'vp8',
  'vp9',
  'av1',
  'mpeg4',
  'prores',
  'theora',
]);

export interface VideoProbeInfo {
  hasVideoStream: boolean;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  codecVideo: string;
  codecAudio: string;
}

export function getMaxVideoDurationSec(): number {
  const parsed = Number(process.env.MAX_VIDEO_DURATION_SEC || '3600');
  return Number.isFinite(parsed) && parsed > 10 ? parsed : 3600;
}

export function getFfmpegRenderTimeoutMs(): number {
  const parsed = Number(process.env.FFMPEG_RENDER_TIMEOUT_MS || '240000');
  return Number.isFinite(parsed) && parsed >= 5000 ? parsed : 240000;
}

export function validateProbedVideo(
  probe: VideoProbeInfo,
  maxDurationSec = getMaxVideoDurationSec()
): { valid: boolean; reason?: string } {
  if (!probe.hasVideoStream || probe.width < 64 || probe.height < 64) {
    return {
      valid: false,
      reason: 'Arquivo não possui stream de vídeo válido (arquivos apenas de áudio não são aceitos como vídeo).',
    };
  }
  if (!ALLOWED_VIDEO_CODECS.has(probe.codecVideo.toLowerCase())) {
    return {
      valid: false,
      reason: `Codec de vídeo não permitido por política de segurança (${probe.codecVideo}).`,
    };
  }
  if (probe.width > 3840 || probe.height > 2160) {
    return {
      valid: false,
      reason: `Resolução ${probe.width}x${probe.height} excede o limite máximo permitido (3840x2160).`,
    };
  }
  if (!Number.isFinite(probe.durationSec) || probe.durationSec <= 0.5) {
    return {
      valid: false,
      reason: 'O arquivo de vídeo não possui duração válida.',
    };
  }
  if (probe.durationSec > maxDurationSec) {
    return {
      valid: false,
      reason: `Duração (${probe.durationSec.toFixed(1)}s) excede o limite máximo configurado (${maxDurationSec}s).`,
    };
  }
  return { valid: true };
}

export async function checkFfmpegDiagnostics(): Promise<{
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegVersion: string;
}> {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    const firstLine = stdout.split('\n')[0]?.trim() || 'ffmpeg available';
    let ffprobeAvailable = false;
    try {
      await execFileAsync('ffprobe', ['-version'], { timeout: 5000 });
      ffprobeAvailable = true;
    } catch {
      ffprobeAvailable = false;
    }
    return {
      ffmpegAvailable: true,
      ffprobeAvailable,
      ffmpegVersion: firstLine,
    };
  } catch {
    return {
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      ffmpegVersion: 'FFmpeg não encontrado no PATH do servidor',
    };
  }
}

export async function probeVideo(filePath: string): Promise<VideoProbeInfo> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 30000 }
  );
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const rawDuration =
    Number(parsed.format?.duration) || Number(videoStream?.duration) || 0;
  const width = Number(videoStream?.width) || 0;
  const height = Number(videoStream?.height) || 0;
  const hasVideoStream = Boolean(videoStream && width > 0 && height > 0);

  let fps = 30;
  const rateStr = videoStream?.avg_frame_rate || videoStream?.r_frame_rate || '30/1';
  if (rateStr.includes('/')) {
    const [num, den] = rateStr.split('/').map(Number);
    if (den && den > 0 && num > 0) {
      fps = Math.round((num / den) * 100) / 100;
    }
  } else if (Number(rateStr) > 0) {
    fps = Number(rateStr);
  }

  return {
    hasVideoStream,
    durationSec: Math.round(rawDuration * 1000) / 1000,
    width,
    height,
    fps,
    hasAudio: Boolean(audioStream),
    codecVideo: videoStream?.codec_name ?? 'none',
    codecAudio: audioStream?.codec_name ?? 'none',
  };
}

export async function extractThumbnail(
  sourcePath: string,
  outJpgPath: string,
  timestampSec: number
): Promise<boolean> {
  try {
    const ts = Math.max(0, timestampSec).toFixed(3);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-ss', ts, '-i', sourcePath, '-frames:v', '1', '-q:v', '3', '-map_metadata', '-1', outJpgPath],
      { timeout: 30000 }
    );
    return fs.existsSync(outJpgPath) && fs.statSync(outJpgPath).size > 0;
  } catch {
    return false;
  }
}

export async function extractAudioForTranscription(
  sourcePath: string,
  outMp3Path: string
): Promise<boolean> {
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        sourcePath,
        '-vn',
        '-acodec',
        'libmp3lame',
        '-ar',
        '16000',
        '-ac',
        '1',
        '-b:a',
        '64k',
        '-map_metadata',
        '-1',
        outMp3Path,
      ],
      { timeout: 120000 }
    );
    return fs.existsSync(outMp3Path) && fs.statSync(outMp3Path).size > 100;
  } catch {
    return false;
  }
}

/**
 * Computes a deterministic visual frame signature (3x 8x8 grayscale samples)
 * for anti-duplication scene comparison.
 */
export async function computeFrameSignature(
  sourcePath: string,
  startSec: number,
  endSec: number
): Promise<number[]> {
  const dur = Math.max(0.5, endSec - startSec);
  const samplePoints = [startSec + dur * 0.2, startSec + dur * 0.5, startSec + dur * 0.8];
  const vectors: number[] = [];

  for (const ts of samplePoints) {
    try {
      const { stdout } = await execFileAsync(
        'ffmpeg',
        [
          '-ss',
          Math.max(0, ts).toFixed(3),
          '-i',
          sourcePath,
          '-frames:v',
          '1',
          '-vf',
          'scale=8:8:flags=area,format=gray',
          '-f',
          'rawvideo',
          'pipe:1',
        ],
        { encoding: 'buffer', timeout: 15000 }
      );
      const buf = stdout as unknown as Buffer;
      for (let i = 0; i < Math.min(64, buf.length); i++) {
        vectors.push(Math.round((buf[i] / 255) * 1000) / 1000);
      }
    } catch {
      // Ignore single frame failure
    }
  }
  return vectors;
}

function formatAssTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function sanitizeAssText(text: string): string {
  return text
    .replace(/\r?\n/g, '\\N')
    .replace(/[{}]/g, '')
    .trim();
}

export function buildSrtContent(captions: CaptionSegment[]): string {
  return captions
    .map((cap, idx) => {
      return `${idx + 1}\n${formatSrtTime(cap.startSec)} --> ${formatSrtTime(cap.endSec)}\n${cap.text.trim()}\n`;
    })
    .join('\n');
}

export function buildAssContent(
  captions: CaptionSegment[],
  fontSize = 62,
  reactionText?: string,
  durationSec?: number,
  coloredSubtitles = true
): string {
  const safeFontSize = Math.max(48, Math.min(96, Math.round(fontSize || 62)));
  const primaryColor = coloredSubtitles ? '&H0000EAFF' : '&H00FFFFFF';
  const header = `[Script Info]
Title: FÁBRICA DE CORTES GTA 6 DARK Subtitles
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${safeFontSize},${primaryColor},&H0000FFFF,&H00090B0F,&H99090B0F,-1,0,0,0,100,100,0,0,1,6,2,2,65,65,290,1
Style: Reaction,DejaVu Sans,44,&H0038D4FF,&H00FFFFFF,&H00090B0F,&HCC090B0F,-1,0,0,0,100,100,0,0,3,8,2,8,70,70,130,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const paletteOverrides = [
    '',
    '{\\c&H0058F5FF&}',
    '{\\c&H006EFFA8&}',
  ];
  const lines = captions
    .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
    .map((c, idx) => {
      const clean = sanitizeAssText(c.text);
      const colorTag = coloredSubtitles ? paletteOverrides[idx % paletteOverrides.length] : '';
      return `Dialogue: 0,${formatAssTime(c.startSec)},${formatAssTime(c.endSec)},Default,,0,0,0,,${colorTag}${clean}`;
    });

  const cleanReaction = reactionText ? sanitizeAssText(reactionText) : '';
  if (cleanReaction.length > 0) {
    const reactEnd = Math.min(
      durationSec && durationSec > 0 ? durationSec : 60,
      Math.max(2.5, (durationSec && durationSec > 0 ? durationSec : 8) * 0.85)
    );
    lines.unshift(
      `Dialogue: 1,0:00:00.00,${formatAssTime(reactEnd)},Reaction,,0,0,0,,${cleanReaction}`
    );
  }

  return header + lines.join('\n') + '\n';
}

function buildRhythmicBeatExpr(mood: 'phonk_intense' | 'electronic_beat'): string {
  if (mood === 'electronic_beat') {
    return '0.32*sin(2*PI*60*t)*exp(-7*mod(t,0.46875))+0.16*sin(2*PI*440*t)*exp(-12*mod(t+0.234,0.46875))+0.10*sin(2*PI*120*t)*(0.5+0.5*sin(2*PI*4.26*t))';
  }
  // Phonk intense (~136 BPM) with heavy sub-bass punch and cowbell syncopation
  return '0.35*sin(2*PI*55*t)*exp(-8*mod(t,0.44))+0.18*sin(2*PI*587.33*t)*exp(-14*mod(t+0.22,0.44))+0.08*sin(2*PI*110*t)*(0.5+0.5*sin(2*PI*4.54*t))';
}

export interface RenderVerticalCutParams {
  cutId: string;
  sourcePath: string;
  sourceWidth: number;
  sourceHeight: number;
  sourceHasAudio: boolean;
  outputPath: string;
  srtPath: string;
  startSec: number;
  endSec: number;
  cropPan: number;
  dynamicEditing?: boolean;
  fastTransitions?: boolean;
  coloredSubtitles?: boolean;
  soundtrackMood?: 'none' | 'phonk_intense' | 'electronic_beat';
  tensionScore?: number;
  reactionText?: string;
  captions: CaptionSegment[];
  fontSize?: number;
  narrationWavPath?: string | null;
  signal?: AbortSignal;
}

/**
 * Renders a real 1080x1920 9:16 MP4 video with FFmpeg under semaphore control:
 * - Global ConcurrencySemaphore (MAX_CONCURRENT_FFMPEG_JOBS)
 * - Timeout & cancellation via AbortSignal
 * - Strips metadata (-map_metadata -1)
 * - Guaranteed cleanup of temp .ass and incomplete .mp4 files in finally/catch
 * - Sharp crop + dynamic tension punch-in zoom, fast transition cadence, colorful ASS captions & optional rhythmic soundtrack
 * - Verified non-empty output via ffprobe
 */
export async function renderVerticalCut(params: RenderVerticalCutParams): Promise<{
  outputSizeBytes: number;
  width: number;
  height: number;
  durationSec: number;
}> {
  const safeId = params.cutId.replace(/[^a-zA-Z0-9_-]/g, '');
  const duration = Math.max(0.5, params.endSec - params.startSec);
  const timeoutMs = getFfmpegRenderTimeoutMs();

  return ffmpegSemaphore.runWithPermit(
    async () => {
      const renderStartedAt = Date.now();
      const srtContent = buildSrtContent(params.captions);
      fs.writeFileSync(params.srtPath, srtContent, 'utf8');

      const assFilename = `${safeId}.ass`;
      const assAbsPath = path.join(TMP_DIR, assFilename);
      const hasCaptions = params.captions.some((c) => c.text.trim().length > 0);
      const hasReaction = Boolean(params.reactionText && params.reactionText.trim().length > 0);
      const hasAssOverlay = hasCaptions || hasReaction;
      const coloredSubtitles = params.coloredSubtitles !== false;
      if (hasAssOverlay) {
        fs.writeFileSync(
          assAbsPath,
          buildAssContent(
            params.captions,
            params.fontSize ?? 54,
            params.reactionText,
            duration,
            coloredSubtitles
          ),
          'utf8'
        );
      }

      const srcW = params.sourceWidth || 1920;
      const srcH = params.sourceHeight || 1080;
      const targetRatio = 9 / 16;
      const dynamicOn = params.dynamicEditing !== false;
      let videoFilter = '';

      if (srcW / srcH > targetRatio + 0.01) {
        let cropW = Math.floor((srcH * targetRatio) / 2) * 2;
        if (cropW > srcW) cropW = Math.floor(srcW / 2) * 2;
        const maxShift = Math.max(0, (srcW - cropW) / 2);
        const pan = Math.max(-1, Math.min(1, params.cropPan || 0));
        const cropX = Math.max(0, Math.min(srcW - cropW, Math.round(maxShift + pan * maxShift)));
        const maxBound = Math.max(0, srcW - cropW);
        const swayAmp = dynamicOn && maxShift >= 16 ? Math.round(maxShift * 0.22) : 0;
        const cropXExpr =
          swayAmp > 0
            ? `'clip(${cropX}+${swayAmp}*sin(2*PI*t/6)\\,0\\,${maxBound})'`
            : String(cropX);
        videoFilter = `crop=${cropW}:${srcH}:${cropXExpr}:0,scale=1080:1920:flags=lanczos`;
      } else {
        videoFilter = `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black`;
      }

      if (dynamicOn) {
        const highTension = (params.tensionScore ?? 85) >= 75;
        // Exact integer 9:16 dimensions (1224x2176 or 1188x2112) keep crisp yuv420p alignment without distortion
        const zoomW = highTension ? 1224 : 1188;
        const zoomH = highTension ? 2176 : 2112;
        const fastCut = params.fastTransitions !== false;
        const cadenceExpr = fastCut ? `lt(mod(t\\,2.8)\\,1.7)` : `lt(mod(t\\,5)\\,3.2)`;
        videoFilter += `,scale=w='if(${cadenceExpr}\\,1080\\,${zoomW})':h='if(${cadenceExpr}\\,1920\\,${zoomH})':eval=frame:flags=bilinear,crop=1080:1920:(iw-1080)/2:(ih-1920)/2`;
      }

      videoFilter += `,setsar=1`;

      if (hasAssOverlay) {
        const relAss = path.relative(process.cwd(), assAbsPath).replace(/\\/g, '/');
        videoFilter += `,ass=${relAss}`;
      }

      const hasNarration =
        Boolean(params.narrationWavPath) && fs.existsSync(params.narrationWavPath!);
      const soundtrackMood = params.soundtrackMood ?? 'none';
      const hasSoundtrack = soundtrackMood === 'phonk_intense' || soundtrackMood === 'electronic_beat';
      const durStr = duration.toFixed(3);

      const args: string[] = [
        '-y',
        '-ss',
        params.startSec.toFixed(3),
        '-t',
        durStr,
        '-i',
        params.sourcePath,
      ];

      if (hasSoundtrack) {
        const beatExpr = buildRhythmicBeatExpr(soundtrackMood);
        const aevalInput = `aevalsrc='${beatExpr}':s=48000`;
        if (hasNarration && params.sourceHasAudio) {
          args.push('-i', params.narrationWavPath!);
          args.push('-f', 'lavfi', '-t', durStr, '-i', aevalInput);
          args.push(
            '-filter_complex',
            `[0:v]${videoFilter}[vout];[0:a]volume=0.40,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[orig];[1:a]volume=1.18,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[narr];[2:a]volume=0.14,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[bgm];[orig][narr][bgm]amix=inputs=3:duration=first:dropout_transition=2[aout]`,
            '-map',
            '[vout]',
            '-map',
            '[aout]'
          );
        } else if (hasNarration && !params.sourceHasAudio) {
          args.push('-i', params.narrationWavPath!);
          args.push('-f', 'lavfi', '-t', durStr, '-i', aevalInput);
          args.push(
            '-filter_complex',
            `[0:v]${videoFilter}[vout];[1:a]volume=1.15,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[narr];[2:a]volume=0.16,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[bgm];[narr][bgm]amix=inputs=2:duration=shortest:dropout_transition=2[aout]`,
            '-map',
            '[vout]',
            '-map',
            '[aout]'
          );
        } else if (params.sourceHasAudio) {
          args.push('-f', 'lavfi', '-t', durStr, '-i', aevalInput);
          args.push(
            '-filter_complex',
            `[0:v]${videoFilter}[vout];[0:a]volume=0.82,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[orig];[1:a]volume=0.16,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[bgm];[orig][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]`,
            '-map',
            '[vout]',
            '-map',
            '[aout]'
          );
        } else {
          args.push('-f', 'lavfi', '-t', durStr, '-i', aevalInput);
          args.push(
            '-filter_complex',
            `[0:v]${videoFilter}[vout];[1:a]volume=0.22,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aout]`,
            '-map',
            '[vout]',
            '-map',
            '[aout]'
          );
        }
      } else if (hasNarration && params.sourceHasAudio) {
        args.push('-i', params.narrationWavPath!);
        args.push(
          '-filter_complex',
          `[0:v]${videoFilter}[vout];[0:a]volume=0.45,aresample=48000[orig];[1:a]volume=1.15,aresample=48000[narr];[orig][narr]amix=inputs=2:duration=first:dropout_transition=2[aout]`,
          '-map',
          '[vout]',
          '-map',
          '[aout]'
        );
      } else if (hasNarration && !params.sourceHasAudio) {
        args.push('-i', params.narrationWavPath!);
        args.push('-vf', videoFilter, '-map', '0:v:0', '-map', '1:a:0', '-shortest');
      } else if (params.sourceHasAudio) {
        args.push('-vf', videoFilter, '-map', '0:v:0', '-map', '0:a:0');
      } else {
        args.push(
          '-f',
          'lavfi',
          '-t',
          durStr,
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=48000',
          '-vf',
          videoFilter,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-shortest'
        );
      }

      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'superfast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-map_metadata',
        '-1',
        '-movflags',
        '+faststart',
        params.outputPath
      );

      let completed = false;
      try {
        await execFileAsync('ffmpeg', args, {
          timeout: timeoutMs,
          cwd: process.cwd(),
          signal: params.signal,
        });

        if (!fs.existsSync(params.outputPath)) {
          throw new Error('FFmpeg concluiu mas o arquivo MP4 de saída não foi gerado.');
        }
        const stat = fs.statSync(params.outputPath);
        if (stat.size < 4096) {
          throw new Error(`Arquivo MP4 gerado está vazio ou inválido (${stat.size} bytes).`);
        }

        const verified = await probeVideo(params.outputPath);
        if (!verified.hasVideoStream) {
          throw new Error('Arquivo MP4 gerado não contém stream de vídeo válido.');
        }
        completed = true;
        return {
          outputSizeBytes: stat.size,
          width: verified.width,
          height: verified.height,
          durationSec: verified.durationSec,
        };
      } catch (err) {
        const elapsedMs = Date.now() - renderStartedAt;
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[FFMPEG] Falha na renderização (${safeId}, ${elapsedMs}ms): ${msg}`);
        throw err;
      } finally {
        if (fs.existsSync(assAbsPath)) {
          try {
            fs.unlinkSync(assAbsPath);
          } catch {
            // Best-effort temp cleanup
          }
        }
        if (!completed && fs.existsSync(params.outputPath)) {
          try {
            fs.unlinkSync(params.outputPath);
          } catch {
            // Clean partial output on error/abort
          }
        }
      }
    },
    { waitTimeoutMs: timeoutMs, signal: params.signal }
  );
}
