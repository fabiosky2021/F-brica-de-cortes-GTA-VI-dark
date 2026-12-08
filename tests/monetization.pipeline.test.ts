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
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-monetization-'));

process.env.FACTORY_DATA_DIR = TEMP_DATA_DIR;
process.env.ADMIN_PASSCODE = 'Monetization-Test-Passcode-2026!';
process.env.SESSION_SECRET = 'monetization-test-session-secret-material-32b';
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
const rightsMod = await import('../server/rightsGuard.ts');

const { createApp } = serverMod;
const { storage, UPLOADS_DIR, OUTPUTS_DIR, ensureDirectories } = storageMod;
const { auditSourceRights } = contactMod;
const { selectThreeIndependentHighlights, renderAndReviewCut } = agentsMod;
const { factoryAutomation } = automationMod;
const { buildAssContent, probeVideo, renderVerticalCut } = ffmpegMod;
const { evaluateMonetizationCompliance } = rightsMod;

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

describe('Long Broadcast Tension/Relevance Selection, Dynamic Cuts, Reactions & Monetization Compliance', () => {
  it('1. Prioritizes high tensionScore/relevanceScore pure gameplay over low-tension and webcam clips', () => {
    const selected = selectThreeIndependentHighlights(
      [
        {
          id: 'ev-webcam-high',
          startSec: 10,
          endSec: 40,
          category: 'tensao',
          title: 'Streamer gritando na webcam',
          visualDescription: 'Facecam grande com câmera do criador ocupando a tela.',
          dialogueTranscript: 'OMG look at that!',
          whyInteresting: 'Reação',
          suggestedHook: 'Olha a webcam',
          tensionScore: 99,
          relevanceScore: 99,
          reactionCue: 'NO LIMITE!',
          recommendedForCut: true,
        },
        {
          id: 'ev-low-tension',
          startSec: 70,
          endSec: 100,
          category: 'descoberta',
          title: 'Passeio calmo pela avenida',
          visualDescription: 'Gameplay pura sem webcam dirigindo devagar sem trânsito.',
          dialogueTranscript: 'Nice sunny day here.',
          whyInteresting: 'Ambiente tranquilo',
          suggestedHook: 'Passeio calmo',
          tensionScore: 22,
          relevanceScore: 30,
          reactionCue: 'PASSEIO CALMO',
          recommendedForCut: true,
        },
        {
          id: 'ev-high-tension-1',
          startSec: 150,
          endSec: 190,
          category: 'tensao',
          title: 'Cerco policial na ponte de Leonida',
          visualDescription: 'Gameplay pura sem webcam com helicóptero, faíscas e viaturas fechando a pista.',
          dialogueTranscript: 'Hold the wheel, roadblock ahead!',
          whyInteresting: 'Pico máximo de adrenalina na transmissão longa.',
          suggestedHook: 'CERCO TOTAL!',
          tensionScore: 96,
          relevanceScore: 92,
          reactionCue: 'CERCO SEM SAÍDA!',
          recommendedForCut: true,
        },
        {
          id: 'ev-high-tension-2',
          startSec: 260,
          endSec: 305,
          category: 'acao',
          title: 'Fuga de lancha sob fogo pesado',
          visualDescription: 'Gameplay pura sem rosto do streamer em perseguição aquática noturna.',
          dialogueTranscript: 'Full throttle into the bay!',
          whyInteresting: 'Virada crítica da live.',
          suggestedHook: 'FUGA NA ÁGUA!',
          tensionScore: 91,
          relevanceScore: 89,
          reactionCue: 'FUGA INSANA!',
          recommendedForCut: true,
        },
        {
          id: 'ev-high-tension-3',
          startSec: 390,
          endSec: 435,
          category: 'acao',
          title: 'Invasão ao cofre no último segundo',
          visualDescription: 'Gameplay pura sem webcam durante contagem regressiva de alarme.',
          dialogueTranscript: 'Ten seconds left, move!',
          whyInteresting: 'Clímax do assalto.',
          suggestedHook: '10 SEGUNDOS!',
          tensionScore: 88,
          relevanceScore: 94,
          reactionCue: 'NO ÚLTIMO SEGUNDO!',
          recommendedForCut: true,
        },
      ],
      600,
      60
    );

    assert.equal(selected.length, 3);
    assert.ok(selected.every((s) => s.id !== 'ev-webcam-high'), 'Webcam clip must stay deprioritized');
    assert.ok(selected.every((s) => s.id !== 'ev-low-tension'), 'Low tension clip should lose to 3 high-tension highlights');
    assert.equal(selected[0].id, 'ev-high-tension-1');
  });

  it('2. Builds ASS overlay with both Default size 62 PT-BR subtitles and top Reaction layer', () => {
    const ass = buildAssContent(
      [{ id: 'c1', startSec: 0, endSec: 3, text: 'Cerco fechado na ponte agora!' }],
      62,
      'TENSÃO MÁXIMA NA PONTE!',
      12
    );
    assert.ok(ass.includes('Default,DejaVu Sans,62,'));
    assert.ok(ass.includes('Style: Reaction,DejaVu Sans,44,'));
    assert.ok(ass.includes('Dialogue: 1,0:00:00.00,'));
    assert.ok(ass.includes('Reaction,,0,0,0,,TENSÃO MÁXIMA NA PONTE!'));
    assert.ok(ass.includes('Dialogue: 0,0:00:00.00,0:00:03.00,Default,,0,0,0,,Cerco fechado na ponte agora!'));
  });

  it('3. Renders real FFmpeg 9:16 dynamic punch-in cut with top reaction overlay and audio', async () => {
    const srcMp4 = path.join(UPLOADS_DIR, 'dynamic-fixture.mp4');
    const outMp4 = path.join(OUTPUTS_DIR, 'dynamic-out.mp4');
    const outSrt = path.join(OUTPUTS_DIR, 'dynamic-out.srt');

    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30:duration=6',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=520:sample_rate=44100:duration=6',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      srcMp4,
    ]);

    const res = await renderVerticalCut({
      cutId: 'dyn-test-1',
      sourcePath: srcMp4,
      sourceWidth: 1280,
      sourceHeight: 720,
      sourceHasAudio: true,
      outputPath: outMp4,
      srtPath: outSrt,
      startSec: 0,
      endSec: 5.5,
      cropPan: 0.15,
      dynamicEditing: true,
      reactionText: 'TENSÃO MÁXIMA NA FUGA!',
      captions: [
        { id: 'cap1', startSec: 0, endSec: 2.5, text: 'Helicóptero bloqueando a ponte!' },
        { id: 'cap2', startSec: 2.5, endSec: 5.2, text: 'Desvio perfeito no último instante!' },
      ],
      fontSize: 62,
    });

    assert.equal(res.width, 1080);
    assert.equal(res.height, 1920);
    assert.ok(res.outputSizeBytes > 4096);
    const probed = await probeVideo(outMp4);
    assert.equal(probed.width, 1080);
    assert.equal(probed.height, 1920);
    assert.equal(probed.hasAudio, true);
  });

  it('4. Evaluates monetization & acceptable-use compliance accurately across eligible, review_required, and blocked cases', () => {
    const validProofHash = crypto.createHash('sha256').update('compliant-proof').digest('hex');
    const verifiedSource = {
      id: 'src-ok',
      title: 'Live Gameplay Longa Verificada',
      channelTitle: 'Canal Parceiro',
      url: 'https://archive.org/details/long-gameplay',
      publishedAt: new Date().toISOString(),
      thumbnailUrl: '',
      durationText: '25:00',
      durationSec: 1500,
      isLive: false,
      isLongBroadcast: true,
      sourceProvider: 'archive_org' as const,
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      licenseShortName: 'CC BY 4.0',
      mediaAccessStatus: 'verified_open_license_downloadable' as const,
      accessNotice: 'Licença aberta verificada',
      foundAt: new Date().toISOString(),
      contactRecord: null,
      rightsAuditStatus: 'rights_verified' as const,
      auditEvidence: [
        {
          id: 'ev-ok',
          timestamp: new Date().toISOString(),
          auditorAgent: 'VERIFICADOR',
          sourceType: 'open_license_repository' as const,
          recordedBy: 'Canal Parceiro',
          publishedBy: 'Canal Parceiro',
          hasRockstarCommercialRights: true,
          hasThirdPartyMusicRestrictions: false,
          declaredLicense: 'CC BY 4.0',
          evidenceNotes: 'Licença aberta comercial verificada.',
          decision: 'rights_verified' as const,
          documentaryProof: {
            proofType: 'verified_open_license' as const,
            documentRef: 'https://archive.org/metadata/long-gameplay',
            evidenceSha256: validProofHash,
            summary: 'Licença aberta permissiva verificada via Archive.org.',
            verifiedByAdmin: true,
            verifiedByAgent: 'VERIFICADOR' as const,
            repositoryProvider: 'archive_org' as const,
            licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
          },
        },
      ],
      longGameplaySuitable: true,
    };

    const baseCut = {
      id: 'cut-ok',
      title: 'Cerco policial na ponte',
      durationSec: 42,
      transcript: 'Hold the bridge, helicopters incoming!',
      visualSummary: 'Gameplay pura com fuga noturna intensa.',
      captions: [{ id: 'c1', startSec: 0, endSec: 4, text: 'Helicópteros fechando a ponte!' }],
      narrationEnabled: false,
      narrationText: '',
      dynamicEditing: true,
      reactionText: 'TENSÃO MÁXIMA!',
      deduplicationReport: {
        checkedAt: new Date().toISOString(),
        passed: true,
        maxTimestampOverlapRatio: 0,
        maxTranscriptSimilarity: 0,
        maxSceneSimilarity: 0,
        conflictingCutIds: [],
        reason: 'Inédito',
      },
    };

    // Case A: Fully compliant
    const okReport = evaluateMonetizationCompliance({
      cut: baseCut,
      source: verifiedSource,
      evidence: verifiedSource.auditEvidence[0],
    });
    assert.equal(okReport.eligible, true);
    assert.equal(okReport.status, 'eligible');
    assert.equal(okReport.checks.transformativeAdded, true);
    assert.equal(okReport.checks.brandSafe, true);

    // Case B: Restricted third-party music -> blocked
    const musicBlocked = evaluateMonetizationCompliance({
      cut: baseCut,
      source: verifiedSource,
      evidence: {
        ...verifiedSource.auditEvidence[0],
        hasThirdPartyMusicRestrictions: true,
      },
    });
    assert.equal(musicBlocked.eligible, false);
    assert.equal(musicBlocked.status, 'blocked');
    assert.equal(musicBlocked.checks.noRestrictedMusic, false);

    // Case C: Non-commercial license (-NC) -> blocked
    const ncBlocked = evaluateMonetizationCompliance({
      cut: baseCut,
      source: verifiedSource,
      evidence: {
        ...verifiedSource.auditEvidence[0],
        documentaryProof: {
          ...verifiedSource.auditEvidence[0].documentaryProof,
          licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/',
        },
      },
    });
    assert.equal(ncBlocked.eligible, false);
    assert.equal(ncBlocked.status, 'blocked');
    assert.equal(ncBlocked.checks.commercialLicense, false);

    // Case D: Unacceptable-use / brand-safety violation -> blocked
    const safetyBlocked = evaluateMonetizationCompliance({
      cut: {
        ...baseCut,
        reactionText: 'Baixe aqui crack pirata e keygen grátis',
      },
      source: verifiedSource,
      evidence: verifiedSource.auditEvidence[0],
    });
    assert.equal(safetyBlocked.eligible, false);
    assert.equal(safetyBlocked.status, 'blocked');
    assert.equal(safetyBlocked.checks.brandSafe, false);

    // Case E: Not transformative (dynamicEditing false and no captions/reaction/narration) -> review_required
    const reusedBlocked = evaluateMonetizationCompliance({
      cut: {
        ...baseCut,
        dynamicEditing: false,
        captions: [],
        reactionText: '',
      },
      source: verifiedSource,
      evidence: verifiedSource.auditEvidence[0],
    });
    assert.equal(reusedBlocked.eligible, false);
    assert.equal(reusedBlocked.status, 'review_required');
    assert.equal(reusedBlocked.checks.transformativeAdded, false);
  });

  it('5. Enforces monetization compliance HTTP 409 guard on /api/cuts/:id/review and /api/publication-queue/:id/decision', async () => {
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
        title: 'Long Stream Restricted Music Test',
        channelTitle: 'Proprietario Teste',
        url: 'https://localhost/long-stream-music-test',
        durationText: '20:00',
        durationSec: 1200,
      }),
    });
    assert.equal(regRes.status, 200);
    const { source } = (await regRes.json()) as { source: { id: string } };

    const proofDigest = crypto.createHash('sha256').update('restricted-music-fixture').digest('hex');
    await auditSourceRights(
      source.id,
      {
        sourceType: 'external_statement',
        recordedBy: 'Proprietario Teste',
        publishedBy: 'Proprietario Teste',
        hasRockstarCommercialRights: true,
        hasThirdPartyMusicRestrictions: true, // Restricted radio music present
        declaredLicense: 'Owned Local Test Asset',
        evidenceNotes: 'Fonte com música licenciada restrita para validar bloqueio de monetização.',
        decision: 'rights_verified',
        documentaryProof: {
          proofType: 'signed_license',
          documentRef: 'INTERNAL-MUSIC-CHECK-001',
          evidenceSha256: proofDigest,
          summary: 'Teste de conformidade com música de terceiros restrita.',
          verifiedByAdmin: true,
        },
      },
      { sessionId: 'monetization-test-sid' }
    );

    const fixturePath = path.join(UPLOADS_DIR, 'music-check-src.mp4');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30:duration=6',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100:duration=6',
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
    const videoId = 'vid-music-check';
    storage.addVideo({
      id: videoId,
      originalName: 'music-check-src.mp4',
      filename: 'music-check-src.mp4',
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
      licenseReference: 'INTERNAL-MUSIC-CHECK-001',
    });

    const cutId = 'cut-music-blocked';
    storage.addCut({
      id: cutId,
      videoId,
      videoName: 'music-check-src.mp4',
      videoSha256: storage.getVideo(videoId)!.sha256,
      title: 'Corte com música restrita',
      category: 'tensao',
      startSec: 0,
      endSec: 4,
      durationSec: 4,
      cropPan: 0,
      dynamicEditing: true,
      reactionText: 'TENSÃO NA PISTA!',
      tensionScore: 90,
      relevanceScore: 85,
      transcript: 'Driving fast down the coast.',
      visualSummary: 'Gameplay pura sem webcam.',
      captions: [{ id: 'cm1', startSec: 0, endSec: 4, text: 'Acelerando pela costa!' }],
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
      monetizationReport: null,
      reviewNotes: '',
      createdAt: new Date().toISOString(),
      renderedAt: null,
      approvedAt: null,
    });

    const rendered = await renderAndReviewCut({ cutId, sessionId: 'monetization-test-sid' });
    assert.equal(rendered.monetizationReport?.eligible, false);
    assert.equal(rendered.monetizationReport?.status, 'blocked');
    assert.equal(rendered.monetizationReport?.checks.noRestrictedMusic, false);

    // Attempting to approve via /api/cuts/:id/review must fail with 409
    const revRes = await fetch(`${baseUrl}/api/cuts/${cutId}/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ decision: 'approved', notes: 'Tentativa manual' }),
    });
    assert.equal(revRes.status, 409);

    // Attempting to approve publication queue item must also fail with 409
    const pubItem = storage.getPublicationByCutId(cutId);
    assert.ok(pubItem);
    assert.equal(pubItem.monetizationStatus, 'blocked');

    const pubDecisionRes = await fetch(`${baseUrl}/api/publication-queue/${pubItem.id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${auth.token}`,
        Cookie: auth.cookie,
      },
      body: JSON.stringify({ decision: 'approve', title: 'Tentativa com música restrita' }),
    });
    assert.equal(pubDecisionRes.status, 409);
  });
});
