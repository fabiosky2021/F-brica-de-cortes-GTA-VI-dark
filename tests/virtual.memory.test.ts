import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { LiveServerMessage } from '@google/genai';
import { WebSocket } from 'ws';
import type { LiveVoiceWsOptions } from '../server/liveVoice.ts';

const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-vmem-'));

process.env.FACTORY_DATA_DIR = TEMP_DATA_DIR;
process.env.ADMIN_PASSCODE = 'Virtual-Mem-Passcode-2026!';
process.env.SESSION_SECRET = 'virtual-memory-test-session-secret-key-32bytes';
process.env.TRUST_PROXY = 'false';

const serverMod = await import('../server.ts');
const liveVoiceMod = await import('../server/liveVoice.ts');
const storageMod = await import('../server/storage.ts');
const vmemMod = await import('../server/virtualMemory.ts');

const { createApp } = serverMod;
const { attachLiveVoiceWebSocket } = liveVoiceMod;
const { storage } = storageMod;
const { buildDailyVirtualMemoryReport, getStudioClockSnapshot } = vmemMod;

let httpServer: http.Server;
let wss: ReturnType<typeof attachLiveVoiceWebSocket>;
let baseUrl = '';
let wsUrl = '';
let serverHost = '';

const sentToolResponses: Array<{
  functionResponses: Array<{ id?: string; name?: string; response: Record<string, any> }>;
}> = [];
let activeCallbacks: {
  onopen?: () => void;
  onmessage?: (msg: LiveServerMessage) => void;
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
        sendRealtimeInput: () => {},
        sendToolResponse: (resp: unknown) => {
          sentToolResponses.push(resp as (typeof sentToolResponses)[number]);
        },
        close: () => {
          activeCallbacks.onclose?.();
        },
      };
      setTimeout(() => activeCallbacks.onopen?.(), 10);
      return mockSession as unknown as Awaited<
        ReturnType<NonNullable<LiveVoiceWsOptions['connectLiveSession']>>
      >;
    },
    runRefinement: async ({ agentId, foco }) => {
      return {
        agentId,
        currentVersion: '1.2.0',
        proposedVersion: '1.3.0',
        rationale: `Refinamento focado em: ${foco || 'precisão'}`,
        sandboxPassed: true,
        requiresHumanApproval: true,
      };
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

describe('Virtual Memory Authorization, Daily Clock/Events & AI Agent Refinement Suite', () => {
  it('computes real PT-BR studio clock and filters today events when virtual memory is authorized vs locked', async () => {
    const sampleDate = new Date('2026-12-07T22:15:30.000Z'); // 19:15:30 BRT
    const clock = getStudioClockSnapshot('America/Sao_Paulo', sampleDate);
    assert.equal(clock.dateKey, '2026-12-07');
    assert.equal(clock.timeLabelPtBr, '19:15:30');
    assert.equal(clock.periodOfDay, 'noite');

    const fallbackClock = getStudioClockSnapshot('Invalid/Zone', sampleDate);
    assert.equal(fallbackClock.timeZone, 'America/Sao_Paulo');

    storage.updateSettings({ virtualMemoryAuthorized: true, studioTimezone: 'America/Sao_Paulo' });
    storage.addAgentLog({
      fromAgent: 'RADAR',
      toAgent: 'HERMES',
      taskId: 'evt-today-1',
      action: 'RADAR_DESCOBERTA',
      payloadSummary: 'Descoberta live GTA 6 com pico de audiência.',
      status: 'ok',
      latencyMs: 120,
    });
    storage.saveRadarResults([
      {
        id: 'rad-today-1',
        title: 'GTA 6 Trailer & Gameplay AO VIVO',
        channelTitle: 'Leonida Live',
        url: 'https://www.youtube.com/watch?v=gta6test',
        publishedAt: new Date().toISOString(),
        thumbnailUrl: '',
        durationText: '30:00',
        durationSec: 1800,
        isLive: true,
        isLongBroadcast: true,
        mediaAccessStatus: 'youtube_link_only_requires_authorized_upload',
        accessNotice: 'Link do YouTube requer upload autorizado.',
        foundAt: new Date().toISOString(),
        rightsAuditStatus: 'pending_review',
        contactRecord: null,
        auditEvidence: [],
      },
    ]);

    const authorizedReport = buildDailyVirtualMemoryReport();
    assert.equal(authorizedReport.authorized, true);
    assert.ok(authorizedReport.todayEvents.some((e) => e.summary.includes('RADAR_DESCOBERTA')));
    assert.ok(authorizedReport.todayHighlights.bestRadarSources.length >= 1);
    assert.ok(authorizedReport.agentsMemory.length > 0);

    // Lock virtual memory
    storage.updateSettings({ virtualMemoryAuthorized: false });
    const lockedReport = buildDailyVirtualMemoryReport();
    assert.equal(lockedReport.authorized, false);
    assert.equal(lockedReport.todayEvents.length, 0);
    assert.equal(lockedReport.agentsMemory.length, 0);
    assert.ok(lockedReport.clock.timeLabelPtBr.length >= 8);
  });

  it('validates PATCH /api/settings for virtualMemoryAuthorized + studioTimezone and serves GET /api/hermes/daily-briefing', async () => {
    const cookie = await loginCookie();

    // Invalid timezone rejected cleanly
    const badRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: `http://${serverHost}`,
      },
      body: JSON.stringify({ studioTimezone: 'Not/A_Timezone' }),
    });
    assert.equal(badRes.status, 400);

    // Authorize virtual memory via PATCH /api/settings
    const okRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: `http://${serverHost}`,
      },
      body: JSON.stringify({ virtualMemoryAuthorized: true, studioTimezone: 'America/Sao_Paulo' }),
    });
    assert.equal(okRes.status, 200);

    const briefRes = await fetch(`${baseUrl}/api/hermes/daily-briefing`, {
      headers: { Cookie: cookie },
    });
    assert.equal(briefRes.status, 200);
    const brief = (await briefRes.json()) as { authorized: boolean; todayEvents: unknown[] };
    assert.equal(brief.authorized, true);
    assert.ok(Array.isArray(brief.todayEvents));
  });

  it('enforces virtual memory authorization in Live Voice tools (consultar_memoria_virtual_hoje & refinar_agente_ia)', async () => {
    const cookie = await loginCookie();
    sentToolResponses.length = 0;

    // 1. Start locked to verify fail-closed guard
    storage.updateSettings({ virtualMemoryAuthorized: false });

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

    await new Promise<void>((resolve, reject) => {
      if (frames.some((f) => f.type === 'ready')) {
        resolve();
        return;
      }
      const timer = setTimeout(() => reject(new Error('Timed out waiting for ready frame')), 3000);
      const handler = (raw: WebSocket.RawData) => {
        const msg = JSON.parse(raw.toString()) as { type?: string };
        if (msg.type === 'ready') {
          clearTimeout(timer);
          clientWs.off('message', handler);
          resolve();
        }
      };
      clientWs.on('message', handler);
    });

    activeCallbacks.onmessage?.({
      toolCall: {
        functionCalls: [
          { id: 'vmem-locked', name: 'consultar_memoria_virtual_hoje', args: { foco: 'all' } },
          { id: 'refine-locked', name: 'refinar_agente_ia', args: { agentId: 'RADAR', foco: 'GTA 6' } },
        ],
      },
    } as unknown as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(sentToolResponses.length, 1);
    assert.equal(sentToolResponses[0].functionResponses[0].response.authorized, false);
    assert.equal(sentToolResponses[0].functionResponses[1].response.ok, false);

    // 2. Authorize virtual memory and verify both daily briefing and agent refinement succeed
    storage.updateSettings({ virtualMemoryAuthorized: true });
    sentToolResponses.length = 0;

    activeCallbacks.onmessage?.({
      toolCall: {
        functionCalls: [
          { id: 'vmem-open', name: 'consultar_memoria_virtual_hoje', args: { foco: 'all' } },
          {
            id: 'refine-open',
            name: 'refinar_agente_ia',
            args: { agentId: 'RADAR', foco: 'priorizar lives GTA 6', runSandboxTest: true },
          },
        ],
      },
    } as unknown as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sentToolResponses.length, 1);
    assert.equal(sentToolResponses[0].functionResponses[0].response.authorized, true);
    assert.ok(sentToolResponses[0].functionResponses[0].response.clock);
    assert.equal(sentToolResponses[0].functionResponses[1].response.ok, true);
    assert.equal(sentToolResponses[0].functionResponses[1].response.proposedVersion, '1.3.0');
    assert.equal(sentToolResponses[0].functionResponses[1].response.requiresHumanApproval, true);

    await new Promise<void>((resolve) => {
      clientWs.once('close', () => resolve());
      clientWs.close();
      setTimeout(resolve, 120);
    });
  });
});
