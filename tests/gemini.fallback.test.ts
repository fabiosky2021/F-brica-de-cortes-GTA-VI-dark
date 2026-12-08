import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_ENV = {
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  NVIDIA_API_KEY: process.env.NVIDIA_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  AI_REQUEST_TIMEOUT_MS: process.env.AI_REQUEST_TIMEOUT_MS,
};

const {
  TEXT_TIMEOUT_MS,
  clearAiProviderCaches,
  generateStructuredJson,
  generateText,
  getAiRequestTimeoutMs,
  getLastAiRouteDiagnostics,
  resolveFastTextCandidates,
  transcribeAudioFile,
  wrapRawPcmInWavHeader,
} = await import('../server/gemini.ts');

beforeEach(() => {
  clearAiProviderCaches();
});

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  process.env.GEMINI_API_KEY = ORIGINAL_ENV.GEMINI_API_KEY;
  process.env.GROQ_API_KEY = ORIGINAL_ENV.GROQ_API_KEY;
  process.env.NVIDIA_API_KEY = ORIGINAL_ENV.NVIDIA_API_KEY;
  process.env.OPENROUTER_API_KEY = ORIGINAL_ENV.OPENROUTER_API_KEY;
  process.env.AI_REQUEST_TIMEOUT_MS = ORIGINAL_ENV.AI_REQUEST_TIMEOUT_MS;
});

describe('Multi-Provider AI Fallback & Timeout Tests', () => {
  it('1. TEXT_TIMEOUT_MS defaults to 25000ms and respects valid overrides', () => {
    assert.equal(TEXT_TIMEOUT_MS, 25000);
    delete process.env.AI_REQUEST_TIMEOUT_MS;
    assert.equal(getAiRequestTimeoutMs(), 25000);

    process.env.AI_REQUEST_TIMEOUT_MS = '8500';
    assert.equal(getAiRequestTimeoutMs(), 8500);

    process.env.AI_REQUEST_TIMEOUT_MS = 'invalid';
    assert.equal(getAiRequestTimeoutMs(), 25000);
  });

  it('2. generateText follows Groq -> NVIDIA -> OpenRouter, uses /models cache, and skips missing keys', async () => {
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.NVIDIA_API_KEY = ''; // must be skipped silently
    process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
    process.env.AI_REQUEST_TIMEOUT_MS = '5000';

    const chatCalls: Array<{ url: string; model: string }> = [];
    let groqModelsHits = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.groq.com/openai/v1/models') {
        groqModelsHits++;
        return new Response(
          JSON.stringify({
            data: [{ id: 'llama-3.1-8b-instant', active: true }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const body = JSON.parse(String(init?.body || '{}')) as { model: string };
      chatCalls.push({ url, model: body.model });

      if (url.includes('api.groq.com')) {
        return new Response('rate limit', { status: 429 });
      }
      if (url.includes('openrouter.ai')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Resposta via OpenRouter fallback' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected endpoint: ${url}`);
    }) as typeof fetch;

    const reply = await generateText({
      systemInstruction: 'Responda curto.',
      prompt: 'Teste de fallback.',
    });

    assert.equal(reply, 'Resposta via OpenRouter fallback');
    assert.equal(groqModelsHits, 1);
    assert.deepEqual(chatCalls, [
      {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        model: 'llama-3.1-8b-instant',
      },
      {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        model: 'openrouter/free',
      },
    ]);
  });

  it('3. NVIDIA rotates past HTTP 410 Gone to active NIM fallback model without failing', async () => {
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.NVIDIA_API_KEY = 'test-nvidia-key';
    process.env.OPENROUTER_API_KEY = 'test-openrouter-key';

    const chatCalls: Array<{ url: string; model: string }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response('unavailable', { status: 503 });
      }

      const body = JSON.parse(String(init?.body || '{}')) as { model: string };
      chatCalls.push({ url, model: body.model });

      if (url.includes('api.groq.com')) {
        return new Response('service unavailable', { status: 503 });
      }
      if (url.includes('integrate.api.nvidia.com')) {
        if (body.model === 'meta/llama-3.1-8b-instruct') {
          return new Response('Gone', { status: 410 });
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Resposta via NVIDIA Mistral Small' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected endpoint: ${url}`);
    }) as typeof fetch;

    const reply = await generateText({
      systemInstruction: 'Responda curto.',
      prompt: 'Teste NVIDIA rotacao 410.',
    });

    assert.equal(reply, 'Resposta via NVIDIA Mistral Small');
    assert.deepEqual(chatCalls, [
      {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        model: 'llama-3.1-8b-instant',
      },
      {
        url: 'https://integrate.api.nvidia.com/v1/chat/completions',
        model: 'meta/llama-3.1-8b-instruct',
      },
      {
        url: 'https://integrate.api.nvidia.com/v1/chat/completions',
        model: 'mistralai/mistral-small-24b-instruct',
      },
    ]);
  });

  it('4. generateStructuredJson parses JSON without imagePart, keeps Gemini-only with imagePart, and fastTextCandidates avoids network', async () => {
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.NVIDIA_API_KEY = '';
    process.env.OPENROUTER_API_KEY = '';

    const fastCandidates = await resolveFastTextCandidates();
    assert.deepEqual(fastCandidates, ['gemini-2.5-flash', 'gemini-3.5-flash']);

    let chatCalled = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(
          JSON.stringify({ data: [{ id: 'openai/gpt-oss-120b', active: true }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      chatCalled++;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '```json\n{"ok":true,"source":"groq"}\n```' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const parsed = await generateStructuredJson<{ ok: boolean; source: string }>({
      systemInstruction: 'Retorne JSON.',
      prompt: 'Gere JSON.',
      schema: { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } } },
    });
    assert.deepEqual(parsed, { ok: true, source: 'groq' });
    assert.equal(chatCalled, 1);

    // With imagePart, text fallback must NOT be invoked when Gemini is unavailable
    await assert.rejects(
      () =>
        generateStructuredJson<{ ok: boolean }>({
          systemInstruction: 'Analise imagem.',
          prompt: 'Descreva.',
          schema: { type: 'OBJECT' },
          imagePart: { mimeType: 'image/png', dataBase64: 'AAAA' },
        }),
      /GEMINI_API_KEY/
    );
    assert.equal(chatCalled, 1);
  });

  it('5. Strips <think> reasoning tags, retries HTTP 422 without response_format, and records route diagnostics', async () => {
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = '';
    process.env.NVIDIA_API_KEY = '';
    process.env.OPENROUTER_API_KEY = 'test-or-key';

    let calls = 0;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body || '{}')) as { response_format?: unknown };
      if (body.response_format) {
        return new Response('json_object unsupported', { status: 422 });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '<think>analyzing {broken json}</think>\n```json\n{"intent":"chat","reply":"Pronto!"}\n```',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const parsed = await generateStructuredJson<{ intent: string; reply: string }>({
      systemInstruction: 'JSON only',
      prompt: 'Oi',
      schema: { type: 'OBJECT' },
    });

    assert.equal(calls, 2);
    assert.deepEqual(parsed, { intent: 'chat', reply: 'Pronto!' });
    assert.equal(getLastAiRouteDiagnostics()?.provider, 'openrouter');
    assert.equal(getLastAiRouteDiagnostics()?.fallbackUsed, true);
  });

  it('6. wrapRawPcmInWavHeader adds RIFF header only when absent and transcribeAudioFile falls back to Groq Whisper', async () => {
    const rawPcm = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const wrapped = wrapRawPcmInWavHeader(rawPcm);
    assert.equal(wrapped.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(wrapped.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.equal(wrapped.length, 44 + rawPcm.length);

    // Already-valid RIFF WAV must not be double-wrapped
    const alreadyWav = wrapRawPcmInWavHeader(wrapped);
    assert.equal(alreadyWav.length, wrapped.length);

    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = 'test-groq-whisper-key';
    const tmpAudio = path.join(os.tmpdir(), `hermes-whisper-${Date.now()}.wav`);
    fs.writeFileSync(tmpAudio, wrapped);

    try {
      let hitWhisper = false;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input) === 'https://api.groq.com/openai/v1/audio/transcriptions') {
          hitWhisper = true;
          return new Response(JSON.stringify({ text: 'Quero um corte de GTA 6 com phonk' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }) as typeof fetch;

      const transcript = await transcribeAudioFile(tmpAudio, 'audio/wav');
      assert.equal(hitWhisper, true);
      assert.equal(transcript, 'Quero um corte de GTA 6 com phonk');
      assert.equal(getLastAiRouteDiagnostics()?.model, 'whisper-large-v3-turbo');
    } finally {
      if (fs.existsSync(tmpAudio)) fs.unlinkSync(tmpAudio);
    }
  });
});
