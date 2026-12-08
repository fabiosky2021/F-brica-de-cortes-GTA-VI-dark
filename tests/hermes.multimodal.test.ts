import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-multimodal-'));
const ORIGINAL_FETCH = globalThis.fetch;

process.env.FACTORY_DATA_DIR = TEMP_DATA_DIR;
process.env.ADMIN_PASSCODE = 'Hermes-Multimodal-Passcode-2026!';
process.env.SESSION_SECRET = 'hermes-multimodal-session-secret-32b';
process.env.TRUST_PROXY = '1';
process.env.SMTP_SEND_ENABLED = 'false';
process.env.RATE_LIMIT_READ_PER_MIN = '120';
process.env.RATE_LIMIT_HEAVY_PER_MIN = '60';
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = 'test-groq-multimodal-key';
process.env.NVIDIA_API_KEY = '';
process.env.OPENROUTER_API_KEY = '';

const serverMod = await import('../server.ts');
const storageMod = await import('../server/storage.ts');
const geminiMod = await import('../server/gemini.ts');
const actionsMod = await import('../src/utils/hermesActions.ts');

const { createApp } = serverMod;
const { ensureDirectories } = storageMod;
const { wrapRawPcmInWavHeader } = geminiMod;
const { normalizeAndDedupeSuggestedActions } = actionsMod;

let testServer: http.Server;
let baseUrl = '';
let sessionCookie = '';

describe('Hermes WhatsApp Voice vs Text Modality & Suggestions Tests', () => {
  before(async () => {
    ensureDirectories();
    const { app } = await createApp({ isProd: false, enableVite: false });
    await new Promise<void>((resolve) => {
      testServer = app.listen(0, '127.0.0.1', () => {
        const addr = testServer.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const loginRes = await ORIGINAL_FETCH(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: process.env.ADMIN_PASSCODE }),
    });
    assert.equal(loginRes.status, 200);
    sessionCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  });

  after(async () => {
    globalThis.fetch = ORIGINAL_FETCH;
    await new Promise<void>((resolve) => testServer.close(() => resolve()));
    fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
  });

  it('1. Text input produces a text reply (no voice audio) with guaranteed suggestion buttons', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) {
        return ORIGINAL_FETCH(input, init);
      }
      if (url === 'https://api.groq.com/openai/v1/models') {
        return new Response(JSON.stringify({ data: [{ id: 'llama-3.1-8b-instant', active: true }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.groq.com/openai/v1/chat/completions') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'chat',
                    reply: 'Roteiro Dark pronto: comece com gancho de 3s, aplique zoom nos momentos tensos e use trilha Phonk.',
                    suggestedActions: [], // test server-side enrichment when LLM returns empty
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const form = new FormData();
    form.append('text', 'Crie um roteiro Dark de GTA 6');

    const res = await ORIGINAL_FETCH(`${baseUrl}/api/hermes/chat`, {
      method: 'POST',
      headers: {
        Cookie: sessionCookie,
        Origin: baseUrl,
      },
      body: form,
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      hermesReply: {
        responseModality: string;
        responseAudioUrl?: string;
        text: string;
        suggestedActions: Array<{ label: string; actionType: string }>;
      };
    };

    assert.equal(data.hermesReply.responseModality, 'text');
    assert.equal(data.hermesReply.responseAudioUrl, undefined);
    assert.match(data.hermesReply.text, /Roteiro Dark/);
    assert.ok(data.hermesReply.suggestedActions.length >= 2);
  });

  it('2. WhatsApp voice upload transcribes audio, persists playable voice note, and marks reply as voice modality', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) {
        return ORIGINAL_FETCH(input, init);
      }
      if (url === 'https://api.groq.com/openai/v1/audio/transcriptions') {
        return new Response(
          JSON.stringify({ text: 'Sugira ganchos virais para Wolverine e GTA 6' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://api.groq.com/openai/v1/models') {
        return new Response(JSON.stringify({ data: [{ id: 'llama-3.1-8b-instant', active: true }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.groq.com/openai/v1/chat/completions') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'chat',
                    reply: 'Para Wolverine e GTA 6, abra com uma pergunta provocativa nos primeiros três segundos e destaque a cena de tensão.',
                    suggestedActions: [
                      {
                        label: 'Buscar fontes no Radar',
                        actionType: 'search_radar',
                        prompt: 'GTA 6 gameplay live',
                      },
                      {
                        label: 'Gerar roteiro de 60s',
                        actionType: 'send_prompt',
                        prompt: 'Escreva um roteiro de 60s para GTA 6',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const wavBuffer = wrapRawPcmInWavHeader(Buffer.alloc(320, 0x10));
    const form = new FormData();
    form.append('text', '');
    form.append(
      'audio',
      new Blob([new Uint8Array(wavBuffer)], { type: 'audio/wav' }),
      'voice-command.wav'
    );

    const res = await ORIGINAL_FETCH(`${baseUrl}/api/hermes/chat`, {
      method: 'POST',
      headers: {
        Cookie: sessionCookie,
        Origin: baseUrl,
      },
      body: form,
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      userMessageId: string;
      hermesReply: {
        inputModality: string;
        responseModality: string;
        responseVoiceFallback?: boolean;
        text: string;
        suggestedActions: Array<{ label: string; actionType: string }>;
      };
      db: {
        hermesMessages: Array<{
          id: string;
          role: string;
          audioUrl?: string;
          audioTranscript?: string;
        }>;
      };
    };

    const userMsg = data.db.hermesMessages.find((m) => m.id === data.userMessageId);
    assert.ok(userMsg?.audioUrl?.startsWith('/api/media/voice/'));
    assert.equal(userMsg?.audioTranscript, 'Sugira ganchos virais para Wolverine e GTA 6');
    assert.equal(data.hermesReply.inputModality, 'voice');
    assert.equal(data.hermesReply.responseModality, 'voice');
    assert.equal(data.hermesReply.responseVoiceFallback, true);
    assert.ok(data.hermesReply.suggestedActions.length >= 2);

    // Verify confined voice media endpoint serves recorded audio safely
    const audioFetch = await ORIGINAL_FETCH(`${baseUrl}${userMsg!.audioUrl}`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(audioFetch.status, 200);
    assert.equal(audioFetch.headers.get('content-type'), 'audio/wav');
  });

  it('3. Eliminates duplicate "Abrir painel" suggested action buttons and maps each to a distinct studio action', async () => {
    const cleaned = normalizeAndDedupeSuggestedActions([
      { id: 'd1', label: 'Abrir painel', actionType: 'navigate', targetView: 'gallery' },
      { id: 'd2', label: 'Abrir painel', actionType: 'navigate', targetView: 'gallery' },
      { id: 'd3', label: 'Abrir painel', actionType: 'navigate', targetView: 'upload' },
      { id: 'd4', label: 'Abrir painel', actionType: 'navigate', targetView: 'upload' },
    ]);

    assert.equal(cleaned.length, 4);
    assert.ok(cleaned.every((a) => a.label.toLowerCase() !== 'abrir painel'));
    assert.equal(new Set(cleaned.map((a) => a.label.toLowerCase())).size, 4);
    assert.ok(cleaned.some((a) => a.label === 'Abrir Galeria de Cortes' && a.targetView === 'gallery'));
    assert.ok(cleaned.some((a) => a.label === 'Ver Central de Agentes' && a.targetView === 'agents'));
    assert.ok(
      cleaned.some(
        (a) => a.label === 'Executar 1 Ciclo Agora' && a.actionType === 'run_autonomous_cycle'
      )
    );

    // Verify end-to-end /api/hermes/chat also deduplicates generic "Abrir painel" buttons from LLM
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) {
        return ORIGINAL_FETCH(input, init);
      }
      if (url === 'https://api.groq.com/openai/v1/models') {
        return new Response(JSON.stringify({ data: [{ id: 'llama-3.1-8b-instant', active: true }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.groq.com/openai/v1/chat/completions') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'chat',
                    reply: 'Aqui estão os atalhos distintos do estúdio.',
                    suggestedActions: [
                      { label: 'Abrir painel', actionType: 'navigate', targetView: 'gallery' },
                      { label: 'Abrir painel', actionType: 'navigate', targetView: 'agents' },
                      { label: 'Abrir painel', actionType: 'run_autonomous_cycle' },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const form = new FormData();
    form.append('text', 'Quais atalhos tenho agora?');
    const res = await ORIGINAL_FETCH(`${baseUrl}/api/hermes/chat`, {
      method: 'POST',
      headers: { Cookie: sessionCookie, Origin: baseUrl },
      body: form,
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      hermesReply: {
        suggestedActions: Array<{ label: string; actionType: string; targetView?: string }>;
      };
    };

    const labels = data.hermesReply.suggestedActions.map((a) => a.label);
    assert.deepEqual(labels, [
      'Abrir Galeria de Cortes',
      'Ver Central de Agentes',
      'Executar 1 Ciclo Agora',
    ]);
  });
});

