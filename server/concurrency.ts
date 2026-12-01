/**
 * Controle de Concorrência, Exclusão Mútua por Chave, Semáforo de FFmpeg e Deduplicação In-Flight
 * FÁBRICA DE CORTES GTA 6 DARK + HERMES
 */

export class ConflictError extends Error {
  statusCode = 409;
  code: string;

  constructor(message: string, code = 'CONCURRENT_CONFLICT') {
    super(message);
    this.name = 'ConflictError';
    this.code = code;
  }
}

export class TimeoutError extends Error {
  statusCode = 504;
  code = 'OPERATION_TIMEOUT';

  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

export class KeyedMutex {
  private activeLocks = new Set<string>();

  isLocked(key: string): boolean {
    return this.activeLocks.has(key);
  }

  tryAcquireMulti(keys: string[]): boolean {
    const normalized = Array.from(new Set(keys.filter(Boolean))).sort();
    for (const k of normalized) {
      if (this.activeLocks.has(k)) {
        return false;
      }
    }
    for (const k of normalized) {
      this.activeLocks.add(k);
    }
    return true;
  }

  releaseMulti(keys: string[]): void {
    for (const k of keys) {
      if (k) this.activeLocks.delete(k);
    }
  }

  async withTryLock<T>(
    keys: string | string[],
    busyMessage: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const list = Array.isArray(keys) ? keys : [keys];
    const acquired = this.tryAcquireMulti(list);
    if (!acquired) {
      throw new ConflictError(busyMessage);
    }
    try {
      return await fn();
    } finally {
      this.releaseMulti(list);
    }
  }
}

export class ConcurrencySemaphore {
  private activeCount = 0;
  private waitQueue: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
    timer?: NodeJS.Timeout;
    onAbort?: () => void;
    signal?: AbortSignal;
  }> = [];

  private readonly maxConcurrentFn: () => number;

  constructor(maxConcurrentFn: () => number) {
    this.maxConcurrentFn = maxConcurrentFn;
  }

  getMaxConcurrent(): number {
    return Math.max(1, Math.min(8, Math.floor(this.maxConcurrentFn())));
  }

  getStats(): { active: number; queued: number; maxConcurrent: number } {
    return {
      active: this.activeCount,
      queued: this.waitQueue.length,
      maxConcurrent: this.getMaxConcurrent(),
    };
  }

  async acquire(timeoutMs = 120000, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw new Error('Operação cancelada antes da aquisição de permissão de execução.');
    }

    const limit = this.getMaxConcurrent();
    if (this.activeCount < limit) {
      this.activeCount += 1;
      return;
    }

    return new Promise<void>((resolve, reject) => {
      const entry: {
        resolve: () => void;
        reject: (err: Error) => void;
        timer?: NodeJS.Timeout;
        onAbort?: () => void;
        signal?: AbortSignal;
      } = { resolve, reject, signal };

      const cleanup = () => {
        if (entry.timer) clearTimeout(entry.timer);
        if (entry.signal && entry.onAbort) {
          entry.signal.removeEventListener('abort', entry.onAbort);
        }
      };

      entry.timer = setTimeout(() => {
        const idx = this.waitQueue.indexOf(entry);
        if (idx >= 0) this.waitQueue.splice(idx, 1);
        cleanup();
        reject(
          new TimeoutError(
            `Fila de processamento FFmpeg excedeu o tempo máximo de espera (${Math.round(timeoutMs / 1000)}s).`
          )
        );
      }, timeoutMs);

      if (signal) {
        entry.onAbort = () => {
          const idx = this.waitQueue.indexOf(entry);
          if (idx >= 0) this.waitQueue.splice(idx, 1);
          cleanup();
          reject(new Error('Operação cancelada enquanto aguardava na fila de processamento.'));
        };
        signal.addEventListener('abort', entry.onAbort, { once: true });
      }

      this.waitQueue.push(entry);
    });
  }

  release(): void {
    const limit = this.getMaxConcurrent();
    while (this.waitQueue.length > 0 && this.activeCount - 1 < limit) {
      const next = this.waitQueue.shift();
      if (!next) break;
      if (next.timer) clearTimeout(next.timer);
      if (next.signal && next.onAbort) {
        next.signal.removeEventListener('abort', next.onAbort);
      }
      // Transfer active permit directly to next waiter
      next.resolve();
      return;
    }
    this.activeCount = Math.max(0, this.activeCount - 1);
  }

  async runWithPermit<T>(
    fn: () => Promise<T>,
    options?: { waitTimeoutMs?: number; signal?: AbortSignal }
  ): Promise<T> {
    await this.acquire(options?.waitTimeoutMs ?? 120000, options?.signal);
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}

export class InFlightDeduplicator {
  private inFlight = new Map<string, Promise<unknown>>();

  has(key: string): boolean {
    return this.inFlight.has(key);
  }

  async dedupe<T>(key: string, fn: () => Promise<T>): Promise<{ value: T; deduped: boolean }> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      const value = await existing;
      return { value, deduped: true };
    }

    const promise = (async () => {
      try {
        return await fn();
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    const value = await promise;
    return { value, deduped: false };
  }
}

export const contactLockManager = new KeyedMutex();
export const videoOpLockManager = new KeyedMutex();
export const ffmpegSemaphore = new ConcurrencySemaphore(() => {
  const parsed = Number(process.env.MAX_CONCURRENT_FFMPEG_JOBS || '1');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
});
export const geminiDeduplicator = new InFlightDeduplicator();
