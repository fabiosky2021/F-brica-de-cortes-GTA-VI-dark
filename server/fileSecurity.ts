import fs from 'node:fs';
import path from 'node:path';

const BLOCKED_EXTENSIONS = new Set([
  '.svg',
  '.svgz',
  '.html',
  '.htm',
  '.xhtml',
  '.xml',
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.php',
  '.sh',
  '.exe',
  '.bat',
  '.cmd',
]);

const ALLOWED_IMAGE_EXT_MIME: Record<string, string[]> = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
};

const ALLOWED_VIDEO_EXT_MIME: Record<string, string[]> = {
  '.mp4': ['video/mp4'],
  '.mov': ['video/quicktime'],
  '.webm': ['video/webm'],
  '.mkv': ['video/x-matroska', 'video/webm'],
};

const ALLOWED_AUDIO_EXT_MIME: Record<string, string[]> = {
  '.webm': ['audio/webm', 'video/webm'],
  '.ogg': ['audio/ogg', 'application/ogg'],
  '.mp3': ['audio/mpeg', 'audio/mp3'],
  '.wav': ['audio/wav', 'audio/x-wav', 'audio/wave'],
  '.m4a': ['audio/mp4', 'audio/x-m4a', 'video/mp4'],
};

const PNG_IEND_TRAILER = Buffer.from([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

export function sanitizeOriginalFilename(name: string): string {
  const base = path
    .basename(name || 'arquivo')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return (base || 'arquivo').slice(0, 180);
}

export function isAllowedUploadDescriptor(
  fieldName: string,
  originalName: string,
  mimetype: string
): { allowed: boolean; reason?: string } {
  const ext = path.extname(originalName || '').toLowerCase();
  const normalizedMime = (mimetype || '').split(';')[0].trim().toLowerCase();

  if (BLOCKED_EXTENSIONS.has(ext)) {
    return { allowed: false, reason: `Extensão bloqueada por política de segurança (${ext}).` };
  }
  if (
    normalizedMime.includes('svg') ||
    normalizedMime.includes('html') ||
    normalizedMime.includes('javascript') ||
    normalizedMime.includes('xml')
  ) {
    return {
      allowed: false,
      reason: `Tipo de conteúdo bloqueado por política de segurança (${normalizedMime}).`,
    };
  }

  if (fieldName === 'video') {
    const validMimes = ALLOWED_VIDEO_EXT_MIME[ext];
    if (!validMimes || !validMimes.includes(normalizedMime)) {
      return {
        allowed: false,
        reason: 'Formato inválido. Envie vídeos MP4, MOV, WebM ou MKV com MIME compatível.',
      };
    }
    return { allowed: true };
  }

  if (fieldName === 'image') {
    const validMimes = ALLOWED_IMAGE_EXT_MIME[ext];
    if (!validMimes || !validMimes.includes(normalizedMime)) {
      return {
        allowed: false,
        reason: 'Apenas imagens PNG, JPG ou WebP são permitidas (SVG e HTML são bloqueados).',
      };
    }
    return { allowed: true };
  }

  if (fieldName === 'audio') {
    const validMimes = ALLOWED_AUDIO_EXT_MIME[ext];
    if (!validMimes || !validMimes.includes(normalizedMime)) {
      return {
        allowed: false,
        reason: 'Formato de áudio inválido para transcrição.',
      };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: `Campo de upload não permitido: ${fieldName}.` };
}

function readSlice(filePath: string, offset: number, length: number): Buffer {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const read = fs.readSync(fd, buf, 0, length, offset);
    return buf.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

function containsPolyglotPayload(buf: Buffer): string | null {
  const lower = buf.toString('latin1').toLowerCase();
  const textSignatures = [
    '<script',
    '<svg',
    '<html',
    '<!doctype',
    '<?php',
    'javascript:',
    'onerror=',
    'onload=',
  ];
  for (const sig of textSignatures) {
    if (lower.includes(sig)) {
      return `Payload embutido não permitido detectado (${sig}).`;
    }
  }

  if (buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04])) !== -1) {
    return 'Assinatura ZIP/PK embutida detectada no arquivo (poliglota bloqueado).';
  }
  if (buf.indexOf(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) !== -1) {
    return 'Assinatura executável ELF detectada no arquivo.';
  }
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) {
    return 'Assinatura executável MZ detectada no arquivo.';
  }
  return null;
}

function scanFileForPolyglots(filePath: string, fileSize: number, fullScanLimit = 2 * 1024 * 1024): string | null {
  if (fileSize <= fullScanLimit) {
    const fullBuf = fs.readFileSync(filePath);
    return containsPolyglotPayload(fullBuf);
  }
  const headBuf = readSlice(filePath, 0, 65536);
  const headHit = containsPolyglotPayload(headBuf);
  if (headHit) return headHit;

  const tailOffset = Math.max(0, fileSize - 65536);
  const tailBuf = readSlice(filePath, tailOffset, 65536);
  return containsPolyglotPayload(tailBuf);
}

export function verifyFileMagicSignature(
  filePath: string,
  kind: 'image' | 'video' | 'audio',
  ext: string
): { valid: boolean; reason?: string } {
  if (!fs.existsSync(filePath)) {
    return { valid: false, reason: 'Arquivo ausente após upload.' };
  }
  const stat = fs.statSync(filePath);
  if (stat.size < 12) {
    return { valid: false, reason: 'Arquivo vazio ou corrompido.' };
  }

  const header = readSlice(filePath, 0, 64);
  const headText = header.toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    return {
      valid: false,
      reason: 'Conteúdo HTML/SVG/XML detectado na assinatura binária e bloqueado.',
    };
  }

  const polyglotError = scanFileForPolyglots(
    filePath,
    stat.size,
    kind === 'image' ? 10 * 1024 * 1024 : 256 * 1024
  );
  if (polyglotError) {
    return { valid: false, reason: polyglotError };
  }

  const lowerExt = ext.toLowerCase();

  if (kind === 'image') {
    if (lowerExt === '.png') {
      const isPngSig =
        header.length >= 16 &&
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47 &&
        header[4] === 0x0d &&
        header[5] === 0x0a &&
        header[6] === 0x1a &&
        header[7] === 0x0a &&
        header.subarray(12, 16).toString('ascii') === 'IHDR';
      if (!isPngSig) {
        return { valid: false, reason: 'Assinatura ou cabeçalho IHDR de PNG inválido.' };
      }
      if (stat.size < 28) {
        return { valid: false, reason: 'Arquivo PNG truncado.' };
      }
      const tail = readSlice(filePath, stat.size - 12, 12);
      if (!tail.equals(PNG_IEND_TRAILER)) {
        return {
          valid: false,
          reason: 'Estrutura PNG inválida ou dados extras após o chunk IEND (poliglota bloqueado).',
        };
      }
      return { valid: true };
    }

    if (lowerExt === '.jpg' || lowerExt === '.jpeg') {
      const isJpgStart = header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      if (!isJpgStart) {
        return { valid: false, reason: 'Assinatura binária JPEG (SOI) inválida.' };
      }
      const tail = readSlice(filePath, stat.size - 2, 2);
      if (tail.length < 2 || tail[0] !== 0xff || tail[1] !== 0xd9) {
        return {
          valid: false,
          reason: 'Estrutura JPEG inválida ou dados extras após marcador EOI (FF D9).',
        };
      }
      return { valid: true };
    }

    if (lowerExt === '.webp') {
      const isWebp =
        header.length >= 12 &&
        header.subarray(0, 4).toString('ascii') === 'RIFF' &&
        header.subarray(8, 12).toString('ascii') === 'WEBP';
      if (!isWebp) {
        return { valid: false, reason: 'Assinatura binária WebP inválida.' };
      }
      const riffDeclaredSize = header.readUInt32LE(4) + 8;
      if (riffDeclaredSize !== stat.size) {
        return {
          valid: false,
          reason: 'Tamanho do container RIFF/WebP diverge do arquivo (possível payload anexo).',
        };
      }
      return { valid: true };
    }
    return { valid: false, reason: 'Extensão de imagem não permitida.' };
  }

  if (kind === 'video') {
    if (lowerExt === '.mp4' || lowerExt === '.mov') {
      const isIsoBmff = header.length >= 12 && header.subarray(4, 8).toString('ascii') === 'ftyp';
      if (!isIsoBmff) {
        return { valid: false, reason: 'Assinatura binária MP4/MOV (ftyp) inválida.' };
      }
      const majorBrand = header.subarray(8, 12).toString('ascii');
      if (majorBrand === 'M4A ' || majorBrand === 'M4B ' || majorBrand === 'M4P ') {
        return {
          valid: false,
          reason: 'Container de áudio M4A disfarçado como vídeo não é permitido.',
        };
      }
      return { valid: true };
    }
    if (lowerExt === '.webm' || lowerExt === '.mkv') {
      const isEbml =
        header.length >= 4 &&
        header[0] === 0x1a &&
        header[1] === 0x45 &&
        header[2] === 0xdf &&
        header[3] === 0xa3;
      return isEbml
        ? { valid: true }
        : { valid: false, reason: 'Assinatura binária WebM/MKV (EBML) inválida.' };
    }
    return { valid: false, reason: 'Extensão de vídeo não permitida.' };
  }

  if (kind === 'audio') {
    if (lowerExt === '.webm') {
      const isEbml =
        header.length >= 4 &&
        header[0] === 0x1a &&
        header[1] === 0x45 &&
        header[2] === 0xdf &&
        header[3] === 0xa3;
      return isEbml ? { valid: true } : { valid: false, reason: 'Assinatura WebM inválida.' };
    }
    if (lowerExt === '.ogg') {
      return header.subarray(0, 4).toString('ascii') === 'OggS'
        ? { valid: true }
        : { valid: false, reason: 'Assinatura OGG inválida.' };
    }
    if (lowerExt === '.wav') {
      const isWav =
        header.length >= 12 &&
        header.subarray(0, 4).toString('ascii') === 'RIFF' &&
        header.subarray(8, 12).toString('ascii') === 'WAVE';
      return isWav ? { valid: true } : { valid: false, reason: 'Assinatura WAV inválida.' };
    }
    if (lowerExt === '.mp3') {
      const isId3 = header.subarray(0, 3).toString('ascii') === 'ID3';
      const isFrame = header.length >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
      return isId3 || isFrame ? { valid: true } : { valid: false, reason: 'Assinatura MP3 inválida.' };
    }
    if (lowerExt === '.m4a') {
      return header.length >= 12 && header.subarray(4, 8).toString('ascii') === 'ftyp'
        ? { valid: true }
        : { valid: false, reason: 'Assinatura M4A inválida.' };
    }
  }

  return { valid: false, reason: 'Assinatura binária não reconhecida.' };
}

export const SAFE_MEDIA_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.srt': 'text/plain; charset=utf-8',
};
