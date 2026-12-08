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
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-editorial-directives-'));

process.env.FACTORY_DATA_DIR = TEMP_DATA_DIR;
process.env.ADMIN_PASSCODE = 'Editorial-Directives-Passcode-2026!';
process.env.SESSION_SECRET = 'editorial-directives-session-secret-32b';
process.env.TRUST_PROXY = '1';
process.env.SMTP_SEND_ENABLED = 'false';
process.env.MAX_CONCURRENT_FFMPEG_JOBS = '1';
process.env.RATE_LIMIT_READ_PER_MIN = '120';
process.env.RATE_LIMIT_HEAVY_PER_MIN = '30';
process.env.GEMINI_API_KEY = '';
process.env.YOUTUBE_API_KEY = '';

const serverMod = await import('../server.ts');
const storageMod = await import('../server/storage.ts');
const contactMod = await import('../server/contactAgent.ts');
const agentsMod = await import('../server/agents.ts');
const automationMod = await import('../server/automation.ts');
const ffmpegMod = await import('../server/ffmpeg.ts');
const rightsMod = await import('../server/radar.ts');
const guardMod = await import('../server/rightsGuard.ts');

const { createApp } = serverMod;
const { storage, UPLOADS_DIR, OUTPUTS_DIR, ensureDirectories } = storageMod;
const { auditSourceRights } = contactMod;
const { runThreeCutPipeline } = agentsMod;
const { factoryAutomation } = automationMod;
const { buildAssContent, probeVideo, renderVerticalCut } = ffmpegMod;
const { classifyMonitoredContent, validateMonitoredRadarQuery, MONITORED_FRANCHISES } = rightsMod;
const { evaluateMonetizationCompliance } = guardMod;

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

describe('Editorial Directives: Exclusive Radar Monitoring, Fair-Use Guard, AI Narration & Polishing', () => {
  it('1. Monitors strictly GTA 6, Marvel\'s Wolverine, Death Stranding 2, Phantom Blade Zero & Street Fighter Live-Action and rejects older/unlisted games', async () => {
    assert.equal(MONITORED_FRANCHISES.length, 5);

    assert.equal(classifyMonitoredContent('GTA 6 Trailer 2 Vice City Gameplay 4K'), 'GTA 6');
    assert.equal(classifyMonitoredContent("Marvel's Wolverine PS5 Combat Reveal"), "Marvel's Wolverine");
    assert.equal(classifyMonitoredContent('Death Stranding 2 On The Beach Gameplay Showcase'), 'Death Stranding 2');
    assert.equal(classifyMonitoredContent('Phantom Blade Zero Boss Fight Demo'), 'Phantom Blade Zero');
    assert.equal(classifyMonitoredContent('Street Fighter Live-Action Movie Teaser Trailer'), 'Street Fighter (Live-Action)');

    // Older / unlisted titles strictly excluded
    assert.equal(classifyMonitoredContent('GTA 5 Online RP Heist Live'), null);
    assert.equal(classifyMonitoredContent('GTA San Andreas Nostalgia Speedrun'), null);
    assert.equal(classifyMonitoredContent('Death Stranding 1 Director Cut Walkthrough'), null);
    assert.equal(classifyMonitoredContent('Street Fighter 6 Ranked Tournament Finals'), null);
    assert.equal(classifyMonitoredContent('Minecraft Survival 100 Days'), null);

    assert.equal(
      validateMonitoredRadarQuery("Marvel's Wolverine gameplay").franchise,
      "Marvel's Wolverine"
    );
    assert.equal(
      validateMonitoredRadarQuery('Phantom Blade Zero combat').franchise,
      'Phantom Blade Zero'
    );
    assert.equal(
      validateMonitoredRadarQuery('Street Fighter live action trailer').franchise,
      'Street Fighter (Live-Action)'
    );
    assert.throws(() => validateMonitoredRadarQuery('GTA V RP live'));
    assert.throws(() => validateMonitoredRadarQuery('Elden Ring boss fight'));

    // HTTP /api/radar/search rejects excluded/older titles cleanly with 400
    const auth = await loginAdmin();
    const rejRes = await fetch(`${baseUrl}/api/radar/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ query: 'GTA V RP online live' }),
    });
    assert.equal(rejRes.status, 400);
    const rejJson = (await rejRes.json()) as { error: string };
    assert.ok(rejJson.error.includes('Restrição de Monitoramento'));
  });

  it('2. Blocks integral reuploads (>=90% of source without express written contract) and validates fair-use commentary signals', () => {
    const now = new Date().toISOString();
    const ccSource = {
      id: 'src-cc-integral',
      title: 'GTA 6 CC Gameplay Full Clip',
      channelTitle: 'OpenCreator',
      publishedAt: now,
      durationText: '00:40',
      durationSec: 40,
      url: 'https://archive.org/details/gta6-cc-clip',
      thumbnailUrl: '',
      isLive: false,
      mediaAccessStatus: 'verified_open_license_downloadable' as const,
      accessNotice: 'CC BY 4.0',
      foundAt: now,
      rightsAuditStatus: 'rights_verified' as const,
      contactRecord: null,
      auditEvidence: [],
    };
    const ccEvidence = {
      id: 'ev-cc-1',
      radarResultId: ccSource.id,
      timestamp: now,
      auditorAgent: 'VERIFICADOR',
      auditedAt: now,
      sourceType: 'open_license_repository' as const,
      recordedBy: 'OpenCreator',
      publishedBy: 'OpenCreator',
      hasRockstarCommercialRights: true,
      hasThirdPartyMusicRestrictions: false,
      declaredLicense: 'CC BY 4.0',
      evidenceNotes: 'Open license clip.',
      decision: 'rights_verified' as const,
      documentaryProof: {
        proofType: 'verified_open_license' as const,
        verifiedByAgent: 'VERIFICADOR' as const,
        repositoryProvider: 'archive_org' as const,
        documentRef: 'https://archive.org/metadata/gta6-cc-clip',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        evidenceSha256: 'b'.repeat(64),
        summary: 'CC BY 4.0 verified.',
        verifiedByAdmin: true,
      },
    };

    // Trying to reupload 38s of a 40s clip (95%) without written contract -> blocked!
    const integralBlock = evaluateMonetizationCompliance({
      cut: {
        id: 'c-integral',
        title: 'Republicação integral quase completa',
        transcript: 'Momento intenso na pista de Vice City.',
        visualSummary: 'Trecho longo de gameplay.',
        durationSec: 38,
        dynamicEditing: true,
        fastTransitions: true,
        coloredSubtitles: true,
        soundtrackMood: 'phonk_intense',
        reactionText: 'Olha isso',
        narrationEnabled: true,
        narrationText: 'Comentário em PT-BR sobre este momento.',
        captions: [{ id: '1', startSec: 0, endSec: 2, text: 'Momento intenso!' }],
        deduplicationReport: {
          passed: true,
          maxTimestampOverlapRatio: 0,
          maxTranscriptSimilarity: 0,
          maxSceneSimilarity: 0,
          conflictingCutIds: [],
          reason: 'OK',
          checkedAt: now,
        },
      },
      source: ccSource,
      evidence: ccEvidence,
      sourceDurationSec: 40,
    });
    assert.equal(integralBlock.status, 'blocked');
    assert.equal(integralBlock.checks.noIntegralReuploadPassed, false);

    // Focused partial highlight (14s of 40s = 35%) with narration, reaction, fast cuts & colorful captions -> eligible!
    const partialOk = evaluateMonetizationCompliance({
      cut: {
        id: 'c-partial',
        title: 'Destaque comentado e reagido',
        transcript: 'Tensão máxima na perseguição noturna.',
        visualSummary: 'Corte parcial com edição transformativa e voz de IA.',
        durationSec: 14,
        dynamicEditing: true,
        fastTransitions: true,
        coloredSubtitles: true,
        soundtrackMood: 'phonk_intense',
        reactionText: 'Tensão máxima!',
        narrationEnabled: true,
        narrationText: 'Análise comentada em voz de IA destacando o ápice da cena.',
        captions: [{ id: '1', startSec: 0, endSec: 2, text: 'Tensão máxima!' }],
        deduplicationReport: {
          passed: true,
          maxTimestampOverlapRatio: 0,
          maxTranscriptSimilarity: 0,
          maxSceneSimilarity: 0,
          conflictingCutIds: [],
          reason: 'OK',
          checkedAt: now,
        },
      },
      source: ccSource,
      evidence: ccEvidence,
      sourceDurationSec: 40,
    });
    assert.equal(partialOk.status, 'eligible');
    assert.equal(partialOk.checks.fairUseCommentaryEligible, true);
    assert.equal(partialOk.checks.noIntegralReuploadPassed, true);
  });

  it('3. Builds colorful highlighted ASS captions and renders FFmpeg 9:16 with tension zoom, fast cuts & phonk beat on silent/audio sources', async () => {
    const ass = buildAssContent(
      [
        { id: 'c1', startSec: 0, endSec: 1.5, text: 'Primeiro destaque!' },
        { id: 'c2', startSec: 1.5, endSec: 3.0, text: 'Segundo impacto!' },
      ],
      62,
      'MOMENTO ÉPICO!',
      3.5,
      true
    );
    assert.ok(ass.includes('Style: Default,DejaVu Sans,62,&H0000EAFF'));
    assert.ok(ass.includes('Primeiro destaque!'));
    assert.ok(ass.includes('{\\c&H0058F5FF&}Segundo impacto!'));

    const silentSrc = path.join(UPLOADS_DIR, 'silent-editorial-fixture.mp4');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30:duration=4',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      silentSrc,
    ]);

    const outMp4 = path.join(OUTPUTS_DIR, 'test-phonk-silent.mp4');
    const outSrt = path.join(OUTPUTS_DIR, 'test-phonk-silent.srt');
    const rendered = await renderVerticalCut({
      cutId: 'phonk-silent-1',
      sourcePath: silentSrc,
      sourceWidth: 1280,
      sourceHeight: 720,
      sourceHasAudio: false,
      outputPath: outMp4,
      srtPath: outSrt,
      startSec: 0,
      endSec: 3.2,
      cropPan: 0,
      dynamicEditing: true,
      fastTransitions: true,
      coloredSubtitles: true,
      soundtrackMood: 'phonk_intense',
      tensionScore: 95,
      reactionText: 'TENSÃO MÁXIMA',
      captions: [
        { id: 'c1', startSec: 0, endSec: 1.5, text: 'Legenda dourada!' },
        { id: 'c2', startSec: 1.5, endSec: 3.0, text: 'Zoom dinâmico!' },
      ],
    });
    assert.equal(rendered.width, 1080);
    assert.equal(rendered.height, 1920);
    assert.ok(rendered.outputSizeBytes > 4096);

    const probed = await probeVideo(outMp4);
    assert.equal(probed.width, 1080);
    assert.equal(probed.height, 1920);
    assert.equal(probed.hasAudio, true);
  });

  it('4. runThreeCutPipeline enables AI narration script and polishing defaults automatically', async () => {
    const sourceId = 'src-pipeline-directives';
    const now = new Date().toISOString();
    storage.saveRadarResults([
      {
        id: sourceId,
        title: 'GTA 6 Gameplay Trailer Showcase',
        channelTitle: 'Proprietario Studio',
        publishedAt: now,
        durationText: '00:12',
        durationSec: 12,
        url: 'https://localhost/gta6-showcase',
        thumbnailUrl: '',
        isLive: false,
        mediaAccessStatus: 'verified_open_license_downloadable',
        accessNotice: 'Signed local fixture',
        foundAt: now,
        rightsAuditStatus: 'pending_review',
        monitoredFranchise: 'GTA 6',
        contactRecord: null,
        auditEvidence: [],
      },
    ]);

    const proofDigest = crypto.createHash('sha256').update('editorial-fixture-v1').digest('hex');
    await auditSourceRights(
      sourceId,
      {
        sourceType: 'external_statement',
        recordedBy: 'Proprietario Studio',
        publishedBy: 'Proprietario Studio',
        hasRockstarCommercialRights: true,
        hasThirdPartyMusicRestrictions: false,
        declaredLicense: 'Signed License',
        evidenceNotes: 'Fixture local para teste de diretrizes editoriais.',
        decision: 'rights_verified',
        documentaryProof: {
          proofType: 'signed_license',
          documentRef: 'EDITORIAL-FIXTURE-001',
          evidenceSha256: proofDigest,
          summary: 'Licença assinada para testes automatizados.',
          verifiedByAdmin: true,
        },
      },
      { sessionId: 'test-admin-sid' }
    );

    const fixtureFilename = 'editorial-12s.mp4';
    const fixturePath = path.join(UPLOADS_DIR, fixtureFilename);
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30:duration=12',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100:duration=12',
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

    const probed = await probeVideo(fixturePath);
    const videoId = 'vid-editorial-12s';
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
      uploadedAt: now,
      thumbnailUrl: null,
      status: 'uploaded',
      radarSourceId: sourceId,
      licenseReference: 'EDITORIAL-FIXTURE-001',
    });

    const result = await runThreeCutPipeline(videoId, { sessionId: 'test-admin-sid' });
    assert.ok(result.cuts.length > 0);
    for (const cut of result.cuts) {
      assert.equal(cut.narrationEnabled, true);
      assert.ok(cut.narrationText.trim().length > 10);
      assert.equal(cut.fastTransitions, true);
      assert.equal(cut.coloredSubtitles, true);
      assert.equal(cut.soundtrackMood, 'phonk_intense');
      assert.equal(cut.width, 1080);
      assert.equal(cut.height, 1920);
      assert.ok(cut.monetizationReport?.checks.fairUseCommentaryEligible);
    }
  });
});
