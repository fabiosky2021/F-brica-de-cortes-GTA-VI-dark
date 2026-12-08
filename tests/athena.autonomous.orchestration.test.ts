import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { LiveServerMessage } from '@google/genai';
import { WebSocket } from 'ws';
import type { LiveVoiceWsOptions } from '../server/liveVoice.ts';

const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-auto-orch-'));

process.env.FACTORY_DATA_DIR = TEMP_DATA_DIR;
process.env.ADMIN_PASSCODE = 'Athena-Passcode-2026!';
process.env.SESSION_SECRET = 'athena-test-session-secret-key-material-32b';
process.env.TRUST_PROXY = 'false';
process.env.MAX_STORAGE_BYTES = String(50 * 1024 * 1024); // 50MB
process.env.MAX_CONCURRENT_FFMPEG_JOBS = '1';

const serverMod = await import('../server.ts');
const liveVoiceMod = await import('../server/liveVoice.ts');
const storageMod = await import('../server/storage.ts');
const athenaMod = await import('../server/athenaOrchestration.ts');
const agentsMod = await import('../server/agents.ts');

const { createApp } = serverMod;
const { attachLiveVoiceWebSocket } = liveVoiceMod;
const { storage, TMP_DIR, OUTPUTS_DIR } = storageMod;
const {
  cleanStorageAndResume,
  runFullPipelineAutonomous,
  selfHealAgent,
  toggleAutonomousFactory,
} = athenaMod;
const { handleHermesChat } = agentsMod;

let httpServer: http.Server;
let baseUrl = '';
let wsUrl = '';
let serverHost = '';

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

  attachLiveVoiceWebSocket(httpServer, {
    connectLiveSession: async (params) => {
      activeCallbacks = (params.callbacks ?? {}) as typeof activeCallbacks;
      const mockSession = {
        sendRealtimeInput: () => {},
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
      return mockSession as unknown as Awaited<
        ReturnType<NonNullable<LiveVoiceWsOptions['connectLiveSession']>>
      >;
    },
    runAutonomousTool: async (params) => {
      if (params.name === 'run_full_pipeline') {
        return {
          success: true,
          cutsCount: 3,
          cutIds: ['cut-mock-1', 'cut-mock-2', 'cut-mock-3'],
          radarCount: 6,
          summaryText: 'Pipeline autônomo executado com 3 Shorts entregues.',
        };
      }
      if (params.name === 'toggle_autonomous_factory') {
        const action = params.args.action === 'stop' ? 'stop' : 'start';
        return {
          ok: true,
          action,
          mode: action === 'start' ? 'running' : 'stopped',
          message: `Fábrica contínua ${action === 'start' ? 'ativada' : 'desativada'}.`,
        };
      }
      if (params.name === 'clean_storage_and_resume') {
        return {
          ok: true,
          filesRemoved: 4,
          bytesFreed: 1024 * 512,
          currentDiskUsageMb: 12.4,
          maxStorageMb: 50,
          factoryResumed: true,
          message: 'Limpeza de armazenamento concluída e fábrica retomada.',
        };
      }
      if (params.name === 'self_heal_agent') {
        const agentName = String(params.args.agentName || 'RADAR');
        return {
          ok: true,
          healed: true,
          agentName,
          version: '1.3.0',
          promotedVersion: '1.3.0',
          testNotes: 'Aprovado 100% no sandbox isolado.',
          message: `Agente ${agentName} auto-recuperado e promovido para v1.3.0.`,
        };
      }
      return { ok: true };
    },
  });

  const address = httpServer.address();
  assert.ok(address && typeof address === 'object');
  baseUrl = `http://127.0.0.1:${address.port}`;
  wsUrl = `ws://127.0.0.1:${address.port}/api/hermes/live`;
  serverHost = `127.0.0.1:${address.port}`;
});

after(() => {
  toggleAutonomousFactory('stop');
  httpServer?.close();
  try {
    fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
  } catch {}
});

describe('Athena Autonomous Orchestration & Tool Calling Suite', () => {
  it('1. toggleAutonomousFactory switches between running continuous loop and stopped mode', () => {
    const started = toggleAutonomousFactory('start', 'test-session');
    assert.equal(started.ok, true);
    assert.equal(started.action, 'start');
    assert.equal(started.mode, 'running');
    assert.ok(started.message.includes('Fábrica contínua'));
    assert.equal(storage.getAutomationState().mode, 'running');

    const stopped = toggleAutonomousFactory('stop', 'test-session');
    assert.equal(stopped.ok, true);
    assert.equal(stopped.action, 'stop');
    assert.equal(stopped.mode, 'stopped');
    assert.equal(storage.getAutomationState().mode, 'stopped');
  });

  it('2. cleanStorageAndResume clears temp and orphan files, clears blockedReason, and resumes the factory', () => {
    // Populate dummy temp and orphan files
    fs.mkdirSync(TMP_DIR, { recursive: true });
    fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

    const tempFile1 = path.join(TMP_DIR, 'chunk-temp-01.tmp');
    const tempFile2 = path.join(TMP_DIR, 'audio-cache.pcm');
    const orphanOutput = path.join(OUTPUTS_DIR, 'render-partial-99.partial');
    const orphanWav = path.join(OUTPUTS_DIR, 'stale-speech-orphan.wav');

    fs.writeFileSync(tempFile1, Buffer.alloc(1024 * 64, 0xaa));
    fs.writeFileSync(tempFile2, Buffer.alloc(1024 * 32, 0xbb));
    fs.writeFileSync(orphanOutput, Buffer.alloc(1024 * 128, 0xcc));
    fs.writeFileSync(orphanWav, Buffer.alloc(1024 * 48, 0xdd));

    // Simulate quota blocked state
    storage.updateAutomationState({
      mode: 'paused',
      blockedReason: 'Disco excedeu cota máxima (52 MB / 50 MB). Produção pausada.',
    });

    const result = cleanStorageAndResume('test-session');
    assert.equal(result.ok, true);
    assert.ok(result.filesRemoved >= 4, `Expected at least 4 files removed, got ${result.filesRemoved}`);
    assert.ok(result.bytesFreed >= 1024 * 200, `Expected freed bytes >= 200KB, got ${result.bytesFreed}`);
    assert.equal(result.factoryResumed, true);

    // Verify blockedReason was reset and factory is running
    const state = storage.getAutomationState();
    assert.equal(state.blockedReason, null);
    assert.equal(state.mode, 'running');

    // Clean up running state after test
    toggleAutonomousFactory('stop', 'test-session');

    // Verify temp files were unlinked
    assert.equal(fs.existsSync(tempFile1), false);
    assert.equal(fs.existsSync(tempFile2), false);
    assert.equal(fs.existsSync(orphanOutput), false);
    assert.equal(fs.existsSync(orphanWav), false);
  });

  it('3. selfHealAgent proposes sandbox improvement, runs isolated test, and auto-promotes on pass', async () => {
    const radarAgent = storage.getAgent('RADAR');
    assert.ok(radarAgent);
    const initialVersion = radarAgent.version;

    const result = await selfHealAgent('RADAR', 'test-session');
    assert.equal(result.ok, true);
    assert.equal(result.agentName, 'RADAR');

    const updated = storage.getAgent('RADAR');
    assert.ok(updated);
    // If isolated test passed, version was promoted
    if (result.healed) {
      assert.notEqual(updated.version, initialVersion);
      assert.ok(result.message.includes('promovido com sucesso'));
    } else {
      assert.ok(result.message.includes('Sandbox formulada') || result.message.includes('corrigido'));
    }

    // Verify Athena logged the recovery
    const logs = storage.getState().agentLogs;
    const healLog = logs.find((l) => l.action === 'INICIAR_AUTO_RECUPERACAO');
    assert.ok(healLog);
    assert.equal(healLog.fromAgent, 'ATHENA');
  });

  it('4. runFullPipelineAutonomous executes full pipeline under MAX_CONCURRENT_FFMPEG_JOBS=1 and returns structured summary', async () => {
    toggleAutonomousFactory('stop');
    const result = await runFullPipelineAutonomous({
      radarQuery: 'GTA 6 gameplay official',
      sessionId: 'test-session',
    });

    assert.ok(typeof result.success === 'boolean');
    assert.ok(Array.isArray(result.stages));
    assert.ok(result.stages.length >= 4);
    assert.ok(typeof result.summaryText === 'string' && result.summaryText.length > 0);
    assert.ok(typeof result.cutsCount === 'number');

    const logs = storage.getState().agentLogs;
    const pipeLog = logs.find((l) => l.action === 'INICIAR_PIPELINE_AUTONOMO');
    assert.ok(pipeLog);
    assert.equal(pipeLog.fromAgent, 'ATHENA');
  });

  it('5. handleHermesChat triggers orchestrate_full immediately without asking intermediate questions when commanded "fazer tudo sozinha" or "cuidar da fábrica"', async () => {
    toggleAutonomousFactory('stop');
    const phrase = 'Athena, pode fazer tudo sozinha agora e cuidar da fábrica';
    const chatRes = await handleHermesChat({ text: phrase });
    assert.ok(chatRes.userMessageId);
    assert.ok(chatRes.hermesReply);
    assert.ok(chatRes.hermesReply.text.length > 0);

    // Verify Athena does not ask confirmatory questions like "Deseja que eu comece?" or "Você confirma?"
    const replyLower = chatRes.hermesReply.text.toLowerCase();
    assert.equal(
      replyLower.includes('você confirma?'),
      false,
      `Expected reply to avoid intermediate question, got: ${chatRes.hermesReply.text}`
    );
    assert.equal(
      replyLower.includes('deseja que eu execute?'),
      false,
      `Expected reply to avoid intermediate question, got: ${chatRes.hermesReply.text}`
    );
    assert.equal(
      replyLower.includes('posso iniciar?'),
      false,
      `Expected reply to avoid intermediate question, got: ${chatRes.hermesReply.text}`
    );
  });

  it('6. Live Voice WebSocket executes autonomous tool calls (run_full_pipeline, toggle_autonomous_factory, clean_storage_and_resume, self_heal_agent) and dispatches tool responses', async () => {
    const cookie = await loginCookie();
    const ws = new WebSocket(wsUrl, {
      headers: {
        Cookie: cookie,
        Origin: baseUrl,
        Host: serverHost,
      },
    });

    const messagesReceived: Array<Record<string, unknown>> = [];
    ws.on('message', (raw) => {
      try {
        messagesReceived.push(JSON.parse(raw.toString('utf8')));
      } catch {}
    });

    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    // Wait for ready frame
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(messagesReceived.some((m) => m.type === 'ready'));

    // 6a. Invoke toggle_autonomous_factory via Gemini Live tool call simulation
    sentToolResponses.length = 0;
    activeCallbacks.onmessage?.({
      toolCall: {
        functionCalls: [
          {
            id: 'call-toggle-01',
            name: 'toggle_autonomous_factory',
            args: { action: 'start' },
          },
        ],
      },
    } as unknown as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 60));
    assert.ok(sentToolResponses.length >= 1);
    const respToggle = sentToolResponses[sentToolResponses.length - 1] as {
      functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }>;
    };
    assert.equal(respToggle.functionResponses[0].id, 'call-toggle-01');
    assert.equal(respToggle.functionResponses[0].response.ok, true);
    assert.equal(respToggle.functionResponses[0].response.mode, 'running');

    // 6b. Invoke clean_storage_and_resume via Live tool call
    sentToolResponses.length = 0;
    activeCallbacks.onmessage?.({
      toolCall: {
        functionCalls: [
          {
            id: 'call-clean-01',
            name: 'clean_storage_and_resume',
            args: {},
          },
        ],
      },
    } as unknown as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 60));
    assert.ok(sentToolResponses.length >= 1);
    const respClean = sentToolResponses[sentToolResponses.length - 1] as {
      functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }>;
    };
    assert.equal(respClean.functionResponses[0].id, 'call-clean-01');
    assert.equal(respClean.functionResponses[0].response.ok, true);
    assert.equal(respClean.functionResponses[0].response.factoryResumed, true);

    // 6c. Invoke self_heal_agent via Live tool call
    sentToolResponses.length = 0;
    activeCallbacks.onmessage?.({
      toolCall: {
        functionCalls: [
          {
            id: 'call-heal-01',
            name: 'self_heal_agent',
            args: { agentName: 'RADAR' },
          },
        ],
      },
    } as unknown as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 60));
    assert.ok(sentToolResponses.length >= 1);
    const respHeal = sentToolResponses[sentToolResponses.length - 1] as {
      functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }>;
    };
    assert.equal(respHeal.functionResponses[0].id, 'call-heal-01');
    assert.equal(respHeal.functionResponses[0].response.ok, true);
    assert.equal(respHeal.functionResponses[0].response.agentName, 'RADAR');

    // 6d. Invoke run_full_pipeline via Live tool call
    sentToolResponses.length = 0;
    activeCallbacks.onmessage?.({
      toolCall: {
        functionCalls: [
          {
            id: 'call-pipe-01',
            name: 'run_full_pipeline',
            args: { radarQuery: 'GTA 6 gameplay live' },
          },
        ],
      },
    } as unknown as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 60));
    assert.ok(sentToolResponses.length >= 1);
    const respPipe = sentToolResponses[sentToolResponses.length - 1] as {
      functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }>;
    };
    assert.equal(respPipe.functionResponses[0].id, 'call-pipe-01');
    assert.equal(respPipe.functionResponses[0].response.ok, true);
    assert.ok(typeof respPipe.functionResponses[0].response.summaryText === 'string');

    // Verify db_sync events were pushed to the client WebSocket
    const dbSyncs = messagesReceived.filter((m) => m.type === 'db_sync');
    assert.ok(dbSyncs.length >= 3, `Expected at least 3 db_sync events, got ${dbSyncs.length}`);

    ws.close();
  });
});
