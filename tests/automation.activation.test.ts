import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-phase4-auto-'));

process.env.FACTORY_DATA_DIR = TEMP_DATA_DIR;
process.env.ADMIN_PASSCODE = 'Phase4-Auto-Passcode-2026!';
process.env.SESSION_SECRET = 'phase4-test-session-secret-key-material-32b';
process.env.TRUST_PROXY = '1';
process.env.SMTP_SEND_ENABLED = 'false';
process.env.MAX_CONCURRENT_FFMPEG_JOBS = '1';
process.env.RATE_LIMIT_READ_PER_MIN = '90';
process.env.RATE_LIMIT_HEAVY_PER_MIN = '20';
process.env.GEMINI_API_KEY = '';
process.env.YOUTUBE_API_KEY = '';

const serverMod = await import('../server.ts');
const storageMod = await import('../server/storage.ts');
const contactMod = await import('../server/contactAgent.ts');
const agentsMod = await import('../server/agents.ts');
const automationMod = await import('../server/automation.ts');
const concurrencyMod = await import('../server/concurrency.ts');
const ffmpegMod = await import('../server/ffmpeg.ts');
const rightsMod = await import('../server/rightsGuard.ts');
const acqMod = await import('../server/acquisition.ts');

const { createApp } = serverMod;
const { storage, UPLOADS_DIR, OUTPUTS_DIR, ensureDirectories } = storageMod;
const { auditSourceRights } = contactMod;
const {
  renderAndReviewCut,
  selectThreeIndependentHighlights,
  syncCutToPublicationQueue,
} = agentsMod;
const { factoryAutomation, getYoutubePublicationReadiness } = automationMod;
const { ffmpegSemaphore } = concurrencyMod;
const { buildAssContent, probeVideo } = ffmpegMod;
const { isPermissiveOpenLicenseUrl } = rightsMod;
const { isBlockedPrivateOrLoopbackIp, validateAllowedDownloadUrl } = acqMod;

let testServer: http.Server;
let baseUrl = '';

async function loginAdmin(): Promise<{ token: string; cookie: string }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ passcode: process.env.ADMIN_PASSCODE }),
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { token: string };
  const setCookie = res.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0] || '';
  return { token: data.token, cookie };
}

before(async () => {
  ensureDirectories();
  const built = await createApp({ isProd: true, enableVite: false });
  testServer = await new Promise<http.Server>((resolve) => {
    const s = built.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = testServer.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  factoryAutomation.shutdown();
  await new Promise<void>((resolve) => (testServer ? testServer.close(() => resolve()) : resolve()));
  fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
});

describe('Phase 4 Autonomous Activation & Real FFmpeg Short Pipeline Tests', () => {
  it('1. Infrastructure defaults & 14 agents initialized cleanly', () => {
    const db = storage.getState();
    assert.equal(db.agents.length, 14);
    const ids = db.agents.map((a) => a.id);
    for (const reqId of [
      'HERMES',
      'RADAR',
      'VERIFICADOR',
      'AQUISICAO',
      'CONTATO',
      'ANALISTA',
      'TRANSCRITOR',
      'SELETOR',
      'EDITOR',
      'NARRADOR',
      'LEGENDADOR',
      'REVISOR',
      'EXPORTADOR',
      'ENTREGADOR',
    ]) {
      assert.ok(ids.includes(reqId), `Agent ${reqId} missing`);
    }
    assert.equal(ffmpegSemaphore.getMaxConcurrent(), 1);
    assert.equal(db.settings.targetShortDurationSec, 60);
    assert.equal(db.settings.productionStrategy, 'mix_inteligente');
    assert.equal(db.settings.subtitleFontSize, 62);

    const yt = getYoutubePublicationReadiness();
    assert.equal(yt.configured, false);
    assert.ok(yt.requiredScopes.includes('https://www.googleapis.com/auth/youtube.upload'));
  });

  it('2. Automation & Queue endpoints strictly enforce admin auth (401 without session)', async () => {
    const unauthRoutes: Array<[string, string]> = [
      ['GET', '/api/factory/status'],
      ['POST', '/api/factory/start'],
      ['POST', '/api/factory/pause'],
      ['POST', '/api/factory/resume'],
      ['POST', '/api/factory/stop'],
      ['POST', '/api/factory/tick'],
      ['POST', '/api/production-queue/enqueue'],
      ['GET', '/api/publication-queue'],
      ['POST', '/api/publication-queue/fake/decision'],
      ['POST', '/api/radar/sources/fake/verify'],
      ['POST', '/api/radar/sources/fake/acquire'],
    ];
    for (const [method, route] of unauthRoutes) {
      const res = await fetch(`${baseUrl}${route}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: method === 'POST' ? JSON.stringify({}) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 on ${method} ${route}, got ${res.status}`);
    }
  });

  it('3. MODO MIX INTELIGENTE prioritizes pure gameplay, respects <= 60s ceiling, and formats large PT-BR subtitles', () => {
    const selected = selectThreeIndependentHighlights(
      [
        {
          id: 'ev-cam',
          startSec: 5,
          endSec: 25,
          category: 'acao',
          title: 'Streamer reagindo na webcam',
          visualDescription: 'Facecam no canto superior com webcam grande do criador.',
          dialogueTranscript: 'Look at that car!',
          whyInteresting: 'Reaction',
          suggestedHook: 'Olha isso!',
          recommendedForCut: true,
        },
        {
          id: 'ev-pure-1',
          startSec: 40,
          endSec: 65,
          category: 'acao',
          title: 'Perseguição noturna em Vice City',
          visualDescription: 'Gameplay pura sem webcam com helicóptero e viaturas.',
          dialogueTranscript: 'Floor it right now!',
          whyInteresting: 'Alta tensão',
          suggestedHook: 'Fuga alucinante',
          recommendedForCut: true,
        },
        {
          id: 'ev-pure-2',
          startSec: 120,
          endSec: 195,
          category: 'tensao',
          title: 'Troca de tiros na ponte',
          visualDescription: 'Gameplay pura em primeira pessoa sem rosto do streamer.',
          dialogueTranscript: 'Cover the bridge!',
          whyInteresting: 'Clímax da missão',
          suggestedHook: 'Sem saída na ponte',
          recommendedForCut: true,
        },
        {
          id: 'ev-pure-3',
          startSec: 215,
          endSec: 245,
          category: 'humor',
          title: 'Salto acrobático na rodovia',
          visualDescription: 'Gameplay pura com carro esportivo saltando sobre caminhão.',
          dialogueTranscript: 'No way we made that jump!',
          whyInteresting: 'Final épico',
          suggestedHook: 'Salto impossível',
          recommendedForCut: true,
        },
      ],
      300,
      60
    );

    assert.equal(selected.length, 3);
    // Pure gameplay highlights should all outrank the webcam clip
    assert.ok(selected.every((s) => s.id !== 'ev-cam'), 'Pure gameplay should be prioritized over webcam');
    for (const s of selected) {
      const len = s.endSec - s.startSec;
      assert.ok(len <= 60.01, `Short exceeded 60s ceiling: ${len}s`);
    }

    const ass = buildAssContent(
      [{ id: 'c1', startSec: 0, endSec: 2.5, text: 'Acelera agora, estão atrás da gente!' }],
      62
    );
    assert.ok(ass.includes('PlayResX: 1080'));
    assert.ok(ass.includes('PlayResY: 1920'));
    assert.ok(ass.includes('Default,DejaVu Sans,62,'), 'ASS style should enforce large readable font size 62');
  });

  it('4. Real FFmpeg end-to-end Short render (1080x1920 + audio + ASS subtitles) -> Publication Queue -> Owner Approval', async () => {
    const auth = await loginAdmin();

    // Register a verified source with admin documentary proof (owned local synthetic fixture)
    const regRes = await fetch(`${baseUrl}/api/radar/sources/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({
        title: 'Fixture Tecnico Local Proprio 16x9',
        channelTitle: 'Proprietario Interno',
        url: 'https://localhost/owned-fixture',
        durationText: '00:08',
        durationSec: 8,
      }),
    });
    assert.equal(regRes.status, 200);
    const { source } = (await regRes.json()) as { source: { id: string } };

    const proofDigest = crypto.createHash('sha256').update('owned-test-fixture-v1').digest('hex');
    await auditSourceRights(
      source.id,
      {
        sourceType: 'external_statement',
        recordedBy: 'Proprietario Interno',
        publishedBy: 'Proprietario Interno',
        hasRockstarCommercialRights: true,
        hasThirdPartyMusicRestrictions: false,
        declaredLicense: 'Owned Local Test Asset',
        evidenceNotes: 'Fixture sintetico proprio gerado por FFmpeg apenas para verificacao tecnica do pipeline 9:16.',
        decision: 'rights_verified',
        documentaryProof: {
          proofType: 'signed_license',
          documentRef: 'INTERNAL-FFMPEG-FIXTURE-001',
          evidenceSha256: proofDigest,
          summary: 'Ativo sintetico gerado localmente para teste tecnico real do pipeline.',
          verifiedByAdmin: true,
        },
      },
      { sessionId: 'test-admin-sid' }
    );

    // Generate real local 1280x720 8s MP4 + 440Hz audio fixture with FFmpeg
    const fixtureFilename = 'local-test-fixture.mp4';
    const fixturePath = path.join(UPLOADS_DIR, fixtureFilename);
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30:duration=8',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100:duration=8',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      fixturePath,
    ]);
    assert.ok(fs.existsSync(fixturePath));
    const probed = await probeVideo(fixturePath);
    assert.equal(probed.width, 1280);
    assert.equal(probed.height, 720);

    const videoId = 'vid-fixture-1';
    storage.addVideo({
      id: videoId,
      originalName: fixtureFilename,
      filename: fixtureFilename,
      mimeType: 'video/mp4',
      sizeBytes: fs.statSync(fixturePath).size,
      durationSec: probed.durationSec,
      width: probed.width,
      height: probed.height,
      fps: probed.fps,
      hasAudio: probed.hasAudio,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex'),
      authorizedByUser: true,
      uploadedAt: new Date().toISOString(),
      thumbnailUrl: null,
      status: 'uploaded',
      radarSourceId: source.id,
      licenseReference: 'INTERNAL-FFMPEG-FIXTURE-001',
    });

    // Create draft cut via API & render via real FFmpeg pipeline
    const cutId = 'cut-e2e-real-1';
    storage.addCut({
      id: cutId,
      videoId,
      videoName: fixtureFilename,
      videoSha256: storage.getVideo(videoId)!.sha256,
      title: 'Teste Real Pipeline 9:16',
      category: 'acao',
      startSec: 0,
      endSec: 4,
      durationSec: 4,
      cropPan: 0,
      transcript: 'Floor it right now, cops are behind us!',
      visualSummary: 'Cena tecnica verificada de teste sem webcam.',
      captions: [
        { id: 'c-1', startSec: 0, endSec: 2, text: 'Acelera agora!' },
        { id: 'c-2', startSec: 2, endSec: 4, text: 'Polícia logo atrás!' },
      ],
      narrationEnabled: false,
      narrationText: '',
      narrationVoice: 'Kore',
      narrationAudioUrl: null,
      outputUrl: null,
      srtUrl: null,
      thumbnailUrl: null,
      outputSizeBytes: 0,
      width: 1080,
      height: 1920,
      frameSignature: [],
      status: 'draft',
      deduplicationReport: null,
      reviewNotes: '',
      createdAt: new Date().toISOString(),
      renderedAt: null,
      approvedAt: null,
    });

    const rendered = await renderAndReviewCut({ cutId, sessionId: 'test-admin-sid' });
    assert.equal(rendered.status, 'review');
    assert.equal(rendered.width, 1080);
    assert.equal(rendered.height, 1920);
    assert.ok(rendered.outputSizeBytes > 4096);
    assert.ok(rendered.deduplicationReport?.passed);

    const outMp4 = path.join(OUTPUTS_DIR, `cut-${cutId}.mp4`);
    assert.ok(fs.existsSync(outMp4));
    const outProbe = await probeVideo(outMp4);
    assert.equal(outProbe.width, 1080);
    assert.equal(outProbe.height, 1920);
    assert.equal(outProbe.hasAudio, true);

    // Publication Queue item automatically created as awaiting_approval
    const pubItem = storage.getPublicationByCutId(cutId);
    assert.ok(pubItem, 'Publication queue item should be generated automatically');
    assert.equal(pubItem.status, 'awaiting_approval');
    assert.equal(pubItem.requiresOwnerAuthorization, true);

    // Owner authorizes publication item explicitly (still does NOT auto-publish externally)
    const pubRes = await fetch(`${baseUrl}/api/publication-queue/${pubItem.id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({
        decision: 'approve',
        title: 'Corte Teste Verificado #Shorts',
      }),
    });
    assert.equal(pubRes.status, 200);
    const pubJson = (await pubRes.json()) as { item: { status: string; title: string } };
    assert.equal(pubJson.item.status, 'ready_to_publish');
    assert.equal(pubJson.item.title, 'Corte Teste Verificado #Shorts');

    // Sync check idempotency
    const syncedAgain = syncCutToPublicationQueue(storage.getCut(cutId)!);
    assert.equal(syncedAgain?.status, 'ready_to_publish');
  });

  it('5. Autonomous 24h Start/Pause/Resume/Stop controls & anti-duplication queue checks work cleanly', async () => {
    const auth = await loginAdmin();

    // Enqueue existing fixture video (should succeed cleanly, and second call without force should dedupe)
    const enq1 = await fetch(`${baseUrl}/api/production-queue/enqueue`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ videoId: 'vid-fixture-1' }),
    });
    assert.equal(enq1.status, 200);
    const j1 = (await enq1.json()) as { created: boolean; job: { id: string } };
    assert.equal(j1.created, true);

    const enq2 = await fetch(`${baseUrl}/api/production-queue/enqueue`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ videoId: 'vid-fixture-1' }),
    });
    assert.equal(enq2.status, 200);
    const j2 = (await enq2.json()) as { created: boolean; job: { id: string } };
    assert.equal(j2.created, false);
    assert.equal(j2.job.id, j1.job.id);

    // Start (without immediate heavy tick), Pause, Resume, Stop
    const startRes = await fetch(`${baseUrl}/api/factory/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ runImmediateTick: false }),
    });
    assert.equal(startRes.status, 200);
    assert.equal(((await startRes.json()) as { automationState: { mode: string } }).automationState.mode, 'running');

    const pauseRes = await fetch(`${baseUrl}/api/factory/pause`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ reason: 'Pausa de validação controlada' }),
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(((await pauseRes.json()) as { automationState: { mode: string } }).automationState.mode, 'paused');

    const resumeRes = await fetch(`${baseUrl}/api/factory/resume`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ runImmediateTick: false }),
    });
    assert.equal(resumeRes.status, 200);
    assert.equal(((await resumeRes.json()) as { automationState: { mode: string } }).automationState.mode, 'running');

    // Manual tick with no GEMINI_API_KEY runs deterministic MODO HEURÍSTICA LOCAL cleanly (does not crash)
    const tickRes = await fetch(`${baseUrl}/api/factory/tick`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ forceRadar: false }),
    });
    assert.equal(tickRes.status, 200);
    const tickJson = (await tickRes.json()) as {
      ran: boolean;
      processedJobStatus: string | null;
      summary: string;
    };
    assert.equal(tickJson.ran, true);
    assert.equal(tickJson.processedJobStatus, 'completed');
    assert.ok(tickJson.summary.includes('Shorts gerados'));

    const stopRes = await fetch(`${baseUrl}/api/factory/stop`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ reason: 'Encerramento limpo após validação' }),
    });
    assert.equal(stopRes.status, 200);
    assert.equal(((await stopRes.json()) as { automationState: { mode: string } }).automationState.mode, 'stopped');
    assert.equal(storage.getState().settings.autonomousPipeline24h, false);
  });

  it('6. Strict open-license allowlist (-ND/-NC rejected), SSRF URL/IP guards, and fail-closed verify/acquire boundaries', async () => {
    // Open-license URL allowlist checks
    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/licenses/by/4.0/'), true);
    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/licenses/by-sa/4.0/'), true);
    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/publicdomain/zero/1.0/'), true);
    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/publicdomain/mark/1.0/'), true);

    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/licenses/by-nd/4.0/'), false);
    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/licenses/by-nc/4.0/'), false);
    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/licenses/by-nc-sa/4.0/'), false);
    assert.equal(isPermissiveOpenLicenseUrl('https://creativecommons.org/licenses/by-nc-nd/4.0/'), false);
    assert.equal(isPermissiveOpenLicenseUrl('https://evil.example/licenses/by/4.0/'), false);
    assert.equal(isPermissiveOpenLicenseUrl(''), false);

    // SSRF IP & URL checks
    assert.equal(isBlockedPrivateOrLoopbackIp('127.0.0.1'), true);
    assert.equal(isBlockedPrivateOrLoopbackIp('169.254.169.254'), true);
    assert.equal(isBlockedPrivateOrLoopbackIp('10.0.0.1'), true);
    assert.equal(isBlockedPrivateOrLoopbackIp('192.168.1.5'), true);
    assert.equal(isBlockedPrivateOrLoopbackIp('::1'), true);
    assert.equal(isBlockedPrivateOrLoopbackIp('::ffff:127.0.0.1'), true);
    assert.equal(isBlockedPrivateOrLoopbackIp('207.241.224.2'), false);

    await assert.rejects(() => validateAllowedDownloadUrl('http://archive.org/download/x/y.mp4'));
    await assert.rejects(() => validateAllowedDownloadUrl('https://evil.example/video.mp4'));
    await assert.rejects(() => validateAllowedDownloadUrl('https://127.0.0.1/video.mp4'));
    await assert.rejects(() => validateAllowedDownloadUrl('https://user:pass@archive.org/download/x/y.mp4'));
    await assert.rejects(() => validateAllowedDownloadUrl('https://archive.org:8443/download/x/y.mp4'));

    // Client spoofing & fail-closed acquisition boundary
    const auth = await loginAdmin();
    const regRes = await fetch(`${baseUrl}/api/radar/sources/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({
        title: 'Unverified External Video Test',
        channelTitle: 'ThirdPartyCreator',
        url: 'https://www.youtube.com/watch?v=unverified99',
        durationText: '02:00',
        durationSec: 120,
      }),
    });
    assert.equal(regRes.status, 200);
    const { source } = (await regRes.json()) as { source: { id: string } };

    // Attempt to spoof proofType: 'verified_open_license' via HTTP audit route -> must fail 400
    const spoofRes = await fetch(`${baseUrl}/api/radar/sources/${source.id}/audit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({
        manualEvidence: {
          sourceType: 'youtube_video',
          recordedBy: 'ThirdPartyCreator',
          publishedBy: 'ThirdPartyCreator',
          hasRockstarCommercialRights: true,
          hasThirdPartyMusicRestrictions: false,
          declaredLicense: 'CC BY 4.0',
          evidenceNotes: 'Spoof attempt via client audit endpoint',
          decision: 'rights_verified',
          documentaryProof: {
            proofType: 'verified_open_license',
            documentRef: 'https://archive.org/metadata/fake-spoof',
            evidenceSha256: 'a'.repeat(64),
            summary: 'Attempting to bypass admin documentary proof requirements',
            verifiedByAdmin: true,
          },
        },
      }),
    });
    assert.equal(spoofRes.status, 400);

    // Attempt to acquire an unverified source -> must fail closed 403
    const acqRes = await fetch(`${baseUrl}/api/radar/sources/${source.id}/acquire`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({}),
    });
    assert.equal(acqRes.status, 403);
  });
});

