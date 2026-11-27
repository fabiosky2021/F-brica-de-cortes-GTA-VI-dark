export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${ms}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function categoryLabel(cat: string): string {
  const map: Record<string, string> = {
    acao: 'Ação',
    dialogo: 'Diálogo',
    descoberta: 'Descoberta',
    humor: 'Humor',
    tensao: 'Tensão',
  };
  return map[cat] ?? cat;
}

export function cutStatusLabel(status: string): string {
  const map: Record<string, string> = {
    draft: 'Rascunho',
    rendering: 'Processando FFmpeg',
    review: 'Aguardando Aprovação',
    approved: 'Aprovado',
    rejected: 'Rejeitado',
  };
  return map[status] ?? status;
}
