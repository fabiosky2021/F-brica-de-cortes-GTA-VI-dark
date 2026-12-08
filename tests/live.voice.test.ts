import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { LiveServerMessage } from '@google/genai';
import { WebSocket } from 'ws';
import type { LiveVoiceWsOptions } from '../server/liveVoice.ts';

const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-live-voice-'));

process.env.FACTORY_DATA_DIR = TEMP_DATA_DIR;
process.env.ADMIN_PASSCODE = 'Live-Voice-Passcode-2026!';
process.env.SESSION_SECRET = 'live-voice-test-session-secret-key-material-32b';
process.env.TRUST_PROXY = 'false';

const serverMod = await import('../server.ts');
const liveVoiceMod = await import('../server/liveVoice.ts');
const storageMod = await import('../server/storage.ts');

const { createApp } = serverMod;
const { attachLiveVoiceWebSocket } = liveVoiceMod;
const { storage } = storageMod;

let httpServer: http.Server;
let wss: ReturnType<typeof attachLiveVoiceWebSocket>;
let baseUrl = '';
let wsUrl = '';
let serverHost = '';

const sentRealtimeInputs: unknown[] = [];
const sentToolResponses: unknown[] = [];
let activeCallbacks: {
  onopen?: () => void;
  onmessage?: (msg: LiveServerMessage) => void;
  onerror?: (err: unknown) => void;
  onclose?: () => void;
} = {};

async function loginCookie(): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ passcode: process.env.ADMIN_PASSCODE }),
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie);
  return setCookie.split(';')[0] || '';
}

before(async () => {
  const built = await createApp({ isProd: true, enableVite: false });
  httpServer = await new Promise<http.Server>((resolve) => {
    const s = built.app.listen(0, '127.0.0.1', () => resolve(s));
  });

  wss = attachLiveVoiceWebSocket(httpServer, {
    connectLiveSession: async (params) => {
      activeCallbacks = (params.callbacks ?? {}) as typeof activeCallbacks;
      const mockSession = {
        sendRealtimeInput: (input: unknown) => {
          sentRealtimeInputs.push(input);
        },
        sendToolResponse: (resp: unknown) => {
          sentToolResponses.push(resp);
        },
        close: () => {
          activeCallbacks.onclose?.();
        },
      };
      setTimeout(() => {
        activeCallbacks.onopen?.();
      }, 10);
      return mockSession as unknown as Awaited<ReturnType<NonNullable<LiveVoiceWsOptions['connectLiveSession']>>>;
    },
  });

  const addr = httpServer.address() as { port: number };
  serverHost = `127.0.0.1:${addr.port}`;
  baseUrl = `http://${serverHost}`;
  wsUrl = `ws://${serverHost}/api/hermes/live`;
});

after(async () => {
  wss?.clients.forEach((c) => c.terminate());
  wss?.close();
  httpServer?.closeAllConnections?.();
  await new Promise<void>((resolve) => (httpServer ? httpServer.close(() => resolve()) : resolve()));
  fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
});

describe('Real-Time Bidirectional Live Voice WebSocket Suite', () => {
  it('rejects unauthenticated (401) and cross-origin (403) WebSocket upgrades', async () => {
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.on('error', () => {});
      ws.once('unexpected-response', (_req, res) => {
        assert.equal(res.statusCode, 401);
        res.resume();
        resolve();
      });
      ws.once('open', () => {
        ws.close();
        reject(new Error('Expected 401 Unauthorized on anonymous upgrade'));
      });
    });

    const cookie = await loginCookie();
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl, {
        headers: {
          Cookie: cookie,
          Origin: 'https://evil.example.com',
        },
      });
      ws.on('error', () => {});
      ws.once('unexpected-response', (_req, res) => {
        assert.equal(res.statusCode, 403);
        res.resume();
        resolve();
      });
      ws.once('open', () => {
        ws.close();
        reject(new Error('Expected 403 Forbidden on cross-origin upgrade'));
      });
    });
  });

  it('streams 16kHz audio in, 24kHz audio out, handles barge-in interruption, and continues naturally', async () => {
    const cookie = await loginCookie();
    storage.clearHermesMessages();
    const initialMsgCount = storage.getState().hermesMessages.length;
    sentRealtimeInputs.length = 0;
    sentToolResponses.length = 0;

    const frames: Array<Record<string, any>> = [];
    const clientWs = new WebSocket(wsUrl, {
      headers: {
        Cookie: cookie,
        Origin: `http://${serverHost}`,
      },
    });
    clientWs.on('message', (raw) => {
      frames.push(JSON.parse(raw.toString()) as Record<string, any>);
    });

    await new Promise<void>((resolve, reject) => {
      clientWs.once('open', () => resolve());
      clientWs.once('error', reject);
    });

    const waitForFrame = (predicate: (f: Record<string, any>) => boolean) =>
      new Promise<Record<string, any>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for WS frame')), 3000);
        const checkExisting = frames.find(predicate);
        if (checkExisting) {
          clearTimeout(timer);
          resolve(checkExisting);
          return;
        }
        const handler = (raw: WebSocket.RawData) => {
          const parsed = JSON.parse(raw.toString()) as Record<string, any>;
          if (predicate(parsed)) {
            clearTimeout(timer);
            clientWs.off('message', handler);
            resolve(parsed);
          }
        };
        clientWs.on('message', handler);
      });

    const readyFrame = await waitForFrame((f) => f.type === 'ready');
    assert.equal(readyFrame.model, 'gemini-4-live');

    // 1. User speaks 16kHz PCM audio continuously
    const pcmChunkBase64 = Buffer.from(new Int16Array([120, -340, 560, -80]).buffer).toString('base64');
    clientWs.send(JSON.stringify({ type: 'audio', data: pcmChunkBase64 }));

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(sentRealtimeInputs.length, 1);
    assert.deepEqual(sentRealtimeInputs[0], {
      audio: { data: pcmChunkBase64, mimeType: 'audio/pcm;rate=16000' },
    });

    // 2. Hermes receives transcript and begins speaking back with 24kHz audio
    activeCallbacks.onmessage?.({
      serverContent: {
        inputTranscription: { text: 'Hermes, me passa o status do estúdio' },
        outputTranscription: { text: 'Claro! Neste momento temos zero cortes e estamos prontos para...' },
        modelTurn: {
          parts: [{ inlineData: { data: 'QUJDREVGRw==' } }],
        },
      },
    } as LiveServerMessage);

    const audioOutFrame = await waitForFrame((f) => f.type === 'audio');
    assert.equal(audioOutFrame.data, 'QUJDREVGRw==');

    // 3. User interrupts mid-sentence (barge-in): server notifies client immediately & flushes turn
    activeCallbacks.onmessage?.({
      serverContent: {
        interrupted: true,
      },
    } as LiveServerMessage);

    const interruptedFrame = await waitForFrame((f) => f.type === 'interrupted');
    assert.equal(interruptedFrame.type, 'interrupted');

    // Interrupted turn persisted cleanly so conversation context stays coherent
    assert.equal(storage.getState().hermesMessages.length, initialMsgCount + 2);

    // 4. User continues speaking right after interrupting + Hermes calls non-blocking tool & replies
    clientWs.send(JSON.stringify({ type: 'audio', data: pcmChunkBase64 }));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(sentRealtimeInputs.length, 2);

    activeCallbacks.onmessage?.({
      toolCall: {
        functionCalls: [{ id: 'tc-1', name: 'ver_status_estudio', args: {} }],
      },
    } as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(sentToolResponses.length, 1);

    activeCallbacks.onmessage?.({
      serverContent: {
        inputTranscription: { text: 'Pode focar só em GTA 6 hoje.' },
        outputTranscription: { text: 'Fechado! Já direcionei todo o Radar só para GTA 6.' },
        turnComplete: true,
      },
    } as LiveServerMessage);

    const turnDone = await waitForFrame((f) => f.type === 'turn_complete');
    assert.equal(turnDone.type, 'turn_complete');
    assert.equal(storage.getState().hermesMessages.length, initialMsgCount + 4);

    await new Promise<void>((resolve) => {
      clientWs.once('close', () => resolve());
      clientWs.close();
      setTimeout(resolve, 150);
    });
  });
});
