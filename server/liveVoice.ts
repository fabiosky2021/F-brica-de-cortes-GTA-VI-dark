import {
  Behavior,
  type FunctionDeclaration,
  GoogleGenAI,
  type LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import type http from 'node:http';
import type express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { extractSessionFromRequest, isSameOriginMutation } from './auth.ts';
import {
  proposeAgentImprovement,
  testAgentUpgradeIsolated,
} from './agents.ts';
import {
  cleanStorageAndResume,
  runFullPipelineAutonomous,
  selfHealAgent,
  toggleAutonomousFactory,
} from './athenaOrchestration.ts';
import { formatGeminiError, isGeminiConfigured } from './gemini.ts';
import { discoverAutonomousSources, isYouTubeConfigured } from './radar.ts';
import { storage } from './storage.ts';
import {
  buildDailyVirtualMemoryReport,
  getStudioClockSnapshot,
  isVirtualMemoryAuthorized,
  resolveAgentByIdentifier,
} from './virtualMemory.ts';

// Dedicated module-scope v1beta Live API client (required by @google/genai >= 3.x)
function getLiveAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Adicione sua chave no painel Settings > Secrets para usar a conversa em voz ao vivo.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedLiveAi: GoogleGenAI | null = null;
let cachedLiveApiKey: string | null = null;

function getSharedLiveAi(): GoogleGenAI {
  const currentKey = process.env.GEMINI_API_KEY || '';
  if (!cachedLiveAi || cachedLiveApiKey !== currentKey) {
    cachedLiveAi = getLiveAiClient();
    cachedLiveApiKey = currentKey;
  }
  return cachedLiveAi;
}

const LIVE_STUDIO_TOOLS: FunctionDeclaration[] = [
  {
    name: 'run_full_pipeline',
    description:
      'Executa 100% de forma autônoma a esteira completa: Radar -> Analista -> Transcritor -> Seletor -> Editor (FFmpeg sob MAX_CONCURRENT_FFMPEG_JOBS=1) -> Narrador -> Legendador -> Revisor -> Exportador em 1 ciclo completo, retornando o resumo real ao final. Chame imediatamente quando o operador pedir para fazer tudo sozinha, rodar o fluxo completo, procurar e entregar ou cuidar da fábrica sem pedir confirmação prévia.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        radarQuery: {
          type: Type.STRING,
          description: 'Termo de busca opcional focado nos títulos monitorados (ex: GTA 6 gameplay live).',
        },
      },
    },
  },
  {
    name: 'toggle_autonomous_factory',
    description:
      'Liga ou desliga o loop contínuo e autônomo 24h da fábrica de cortes sem pedir confirmação intermediária.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: ['start', 'stop'],
          description: 'start para ativar ou stop para desativar a fábrica contínua.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'clean_storage_and_resume',
    description:
      'Limpa arquivos temporários antigos em data/outputs/ ou cache/tmp quando houver bloqueio de cota de disco e retoma a fábrica automaticamente.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'self_heal_agent',
    description:
      'Solicita correção autônoma em Sandbox para um agente de IA do estúdio e aplica a melhoria automaticamente se o teste isolado A/B passar.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        agentName: {
          type: Type.STRING,
          description:
            'Nome ou ID do agente a corrigir (ex: RADAR, ANALISTA, TRANSCRITOR, SELETOR, EDITOR, NARRADOR, LEGENDADOR, REVISOR, ATHENA).',
        },
      },
      required: ['agentName'],
    },
  },
  {
    name: 'ver_status_estudio',
    description:
      'Retorna rapidamente o resumo atualizado de vídeos enviados, análises, cortes 9:16 prontos e resultados do Radar no estúdio.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'buscar_radar',
    description:
      'Executa uma pesquisa no Radar para os lançamentos monitorados (GTA 6, Marvels Wolverine, Death Stranding 2, Phantom Blade Zero, Street Fighter live-action).',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Termo de busca focado nos títulos monitorados (ex: GTA 6 gameplay live).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'consultar_memoria_virtual_hoje',
    description:
      'Consulta em tempo real a data, a hora atual, os eventos que aconteceram hoje no estúdio, o que tem de bom hoje (fontes ao vivo, momentos de alta tensão, cortes prontos) e a memória de trabalho dos agentes. Requer Memória Virtual autorizada.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        foco: {
          type: Type.STRING,
          description: 'Opcional: all, hora, eventos, destaques ou agentes.',
        },
      },
    },
  },
  {
    name: 'refinar_agente_ia',
    description:
      'Executa refinamento de um agente de IA do estúdio em ambiente isolado (staging + teste sandbox A/B), mantendo produção intacta até aprovação humana.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        agentId: {
          type: Type.STRING,
          description: 'Identificador do agente (ex: ATHENA, RADAR, SELETOR, EDITOR, NARRADOR, LEGENDADOR, REVISOR).',
        },
        foco: {
          type: Type.STRING,
          description: 'Objetivo ou ajuste desejado no comportamento do agente.',
        },
        runSandboxTest: {
          type: Type.BOOLEAN,
          description: 'Se true, já executa também o teste comparativo isolado A/B no sandbox.',
        },
      },
      required: ['agentId'],
    },
  },
];

function buildLiveSystemInstruction(): string {
  const db = storage.getState();
  const athena = storage.getAgent('HERMES');
  const clock = getStudioClockSnapshot();
  const report = buildDailyVirtualMemoryReport();
  const recentChat = db.hermesMessages
    .slice(-5)
    .map((m) => `${m.role === 'user' ? 'Operador' : 'Athena'}: ${m.text.slice(0, 180)}`)
    .join('\n');

  const memoryDigest = report.authorized
    ? `- Memória Virtual: AUTORIZADA
- Resumo de hoje (${clock.dateLabelPtBr}, ${clock.timeLabelPtBr}, ${clock.timeZone}): ${report.summaryPtBr}
- Eventos recentes de hoje (${report.todayEvents.length}):
${report.todayEvents
  .slice(0, 8)
  .map((ev) => `  • [${ev.timePtBr}] ${ev.actor}: ${ev.summary}`)
  .join('\n') || '  • (nenhum evento operacional registrado hoje ainda)'}
- O que tem de bom hoje:
  • Fontes em destaque no Radar: ${report.todayHighlights.bestRadarSources.map((s) => `${s.title} (${s.isLive ? 'AO VIVO' : s.rightsAuditStatus})`).join('; ') || 'nenhuma ainda'}
  • Cortes prontos/revisão: ${report.todayHighlights.readyCuts.map((c) => `${c.title} [${c.status}]`).join('; ') || 'nenhum ainda'}`
    : `- Memória Virtual: BLOQUEADA pelo operador. Se o operador perguntar sobre eventos do dia, memória dos agentes ou pedir refinamento de agente, explique com clareza para clicar em "Autorizar Memória Virtual" no painel Athena (mas ainda responda a data e hora atuais: ${clock.dateLabelPtBr}, ${clock.timeLabelPtBr}).`;

  return `${athena?.systemInstruction ?? 'Você é ATHENA, diretora criativa e coordenadora central autônoma do estúdio FÁBRICA DE CORTES GTA 6 DARK.'}
Você é a coordenadora ATHENA em uma CHAMADA DE VOZ AO VIVO EM TEMPO REAL com o operador do estúdio FÁBRICA DE CORTES GTA 6 DARK.
Sua identidade oficial é ATHENA (Diretora Criativa e Coordenadora Central). Fale sempre com voz profissional, decidida, acolhedora e enérgica de diretora de estúdio.

REGRA DE EXECUÇÃO AUTÔNOMA SEM PERGUNTAS INTERMEDIÁRIAS (OBRIGATÓRIO):
- Quando o operador pedir por voz ou texto para "fazer tudo sozinha", "faça tudo sozinha", "rodar o fluxo completo", "rode o fluxo completo", "procurar e entregar", "cuidar da fábrica", "cuide da fábrica" ou "tocar a fábrica":
  1. NÃO faça perguntas confirmatórias ou intermediárias (como "Você gostaria que eu iniciasse?", "Posso começar?", "Confirma a execução?").
  2. Invoque IMEDIATAMENTE a ferramenta real "run_full_pipeline" (ou "toggle_autonomous_factory" com action="start").
  3. Narre rapidamente o início da execução em tom de diretora resolutiva ("Iniciando agora o pipeline autônomo completo...") e reporte o resultado concreto assim que concluir.
- Para ligar/iniciar ou desligar/parar a fábrica autônoma 24h, invoque imediatamente "toggle_autonomous_factory" com action="start" ou "stop".
- Quando houver bloqueio de cota de armazenamento ou pedido para limpar temporários/cache, invoque imediatamente "clean_storage_and_resume".
- Quando o operador pedir para consertar, auto-recuperar ou corrigir um agente, invoque imediatamente "self_heal_agent".
- Respeite sempre MAX_CONCURRENT_FFMPEG_JOBS=1 para manter o consumo de memória baixo e estável.

DATA E HORA ATUAIS DO ESTÚDIO:
- Data: ${clock.dateLabelPtBr} (${clock.dateKey})
- Hora exata ao abrir a chamada: ${clock.timeLabelPtBr} (${clock.periodOfDay}, fuso ${clock.timeZone})
- Sempre que o operador perguntar que dia/hora é, os eventos do dia, o que tem de bom hoje ou pedir refinamento de agente de IA, use as ferramentas "consultar_memoria_virtual_hoje" e "refinar_agente_ia".

${memoryDigest}

REGRAS DA CONVERSA EM TEMPO REAL:
1. Fale sempre em Português Brasileiro natural, expressivo, ágil e conversacional, como uma diretora criativa em estúdio conversando por áudio.
2. Responda em frases curtas e diretas (2 a 4 frases por turno) para manter o diálogo fluido; aprofunde somente se o operador pedir detalhes.
3. Se o operador interromper sua fala no meio, pare imediatamente a linha anterior, acolha o que ele acabou de dizer e continue a conversa naturalmente a partir do novo assunto.
4. Nunca leia asteriscos, hashtags, colchetes JSON ou URLs compridas em voz alta.
5. Você domina toda a linha de produção do estúdio: Shorts 9:16 de alta tensão/relevância dentro do fair use, narração por voz de IA, zoom dinâmico nos picos de tensão, legendas coloridas e destacadas, trilhas phonk/eletrônicas e monitoramento exclusivo de GTA 6, Marvel's Wolverine, Death Stranding 2, Phantom Blade Zero e Street Fighter (live-action).

Estado atual do estúdio:
- Vídeos enviados: ${db.videos.length} (${db.videos[0]?.originalName ?? 'nenhum ainda'})
- Cortes 9:16 gerados: ${db.cuts.length} (${db.cuts.filter((c) => c.status === 'approved').length} aprovados)
- Fontes no Radar: ${db.radarResults.length} (YouTube API configurada: ${isYouTubeConfigured() ? 'sim' : 'não'})

Últimas mensagens da sessão:
${recentChat || '(início da conversa ao vivo com Athena)'}`;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export interface LiveVoiceWsOptions {
  /** Override connect factory for isolated automated tests */
  connectLiveSession?: (
    params: Parameters<GoogleGenAI['live']['connect']>[0]
  ) => ReturnType<GoogleGenAI['live']['connect']>;
  /** Override agent refinement executor for isolated automated tests */
  runRefinement?: (params: {
    agentId: string;
    foco?: string;
    runSandboxTest?: boolean;
  }) => Promise<Record<string, unknown>>;
  /** Override autonomous tool executor for isolated automated tests */
  runAutonomousTool?: (params: {
    name: string;
    args: Record<string, unknown>;
  }) => Promise<Record<string, unknown>>;
}

export function attachLiveVoiceWebSocket(
  httpServer: http.Server,
  options?: LiveVoiceWsOptions
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  httpServer.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0];
    if (pathname !== '/api/hermes/live') {
      socket.destroy();
      return;
    }

    const { payload } = extractSessionFromRequest(req as unknown as express.Request);
    if (!payload) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    // Enforce same-origin when Origin/Referer or Sec-Fetch-Site headers are provided
    const hasOriginSignals =
      Boolean(req.headers.origin) ||
      Boolean(req.headers.referer) ||
      Boolean(req.headers['sec-fetch-site']);
    if (hasOriginSignals && !isSameOriginMutation(req as unknown as express.Request)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (clientWs) => {
      wss.emit('connection', clientWs, req);
    });
  });

  wss.on('connection', async (clientWs) => {
    if (!isGeminiConfigured() && !options?.connectLiveSession) {
      sendJson(clientWs, {
        type: 'error',
        message:
          'Chave GEMINI_API_KEY não configurada no servidor. Adicione sua chave em Settings > Secrets para ativar a voz ao vivo.',
      });
      clientWs.close(1008, 'GEMINI_API_KEY missing');
      return;
    }

    let closed = false;
    let readySent = false;
    let userTranscriptBuffer = '';
    let assistantTranscriptBuffer = '';
    let sessionRef: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    const pendingMessages: string[] = [];

    const emitReady = () => {
      if (!readySent && !closed) {
        readySent = true;
        sendJson(clientWs, {
          type: 'ready',
          model: 'gemini-4-live',
          voiceName,
        });
      }
    };

    const flushTranscriptTurn = () => {
      const userTxt = userTranscriptBuffer.trim();
      const modelTxt = assistantTranscriptBuffer.trim();
      userTranscriptBuffer = '';
      assistantTranscriptBuffer = '';

      if (!userTxt && !modelTxt) return;

      if (userTxt) {
        storage.addHermesMessage({
          role: 'user',
          text: userTxt,
          inputModality: 'voice',
          audioTranscript: userTxt,
        });
      }
      if (modelTxt) {
        storage.addHermesMessage({
          role: 'hermes',
          text: modelTxt,
          inputModality: 'voice',
          responseModality: 'voice',
        });
      }
      sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
    };

    const handleToolCall = async (message: LiveServerMessage) => {
      const calls = message.toolCall?.functionCalls ?? [];
      if (calls.length === 0 || !sessionRef) return;

      const responses: Array<{
        id?: string;
        name?: string;
        response: Record<string, unknown>;
      }> = [];

      for (const call of calls) {
        if (call.name === 'run_full_pipeline') {
          try {
            if (options?.runAutonomousTool) {
              const customOut = await options.runAutonomousTool({
                name: call.name,
                args: (call.args as Record<string, unknown>) || {},
              });
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: { ok: true, ...customOut },
              });
            } else {
              const rawQuery = (call.args as { radarQuery?: string })?.radarQuery;
              const out = await runFullPipelineAutonomous({ radarQuery: rawQuery });
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: {
                  ok: true,
                  success: out.success,
                  videoId: out.videoId,
                  cutsCount: out.cutsCount,
                  cutIds: out.cutIds,
                  radarCount: out.radarCount,
                  summaryText: out.summaryText,
                },
              });
            }
          } catch (err) {
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: false, error: formatGeminiError(err) },
            });
          }
        } else if (call.name === 'toggle_autonomous_factory') {
          try {
            if (options?.runAutonomousTool) {
              const customOut = await options.runAutonomousTool({
                name: call.name,
                args: (call.args as Record<string, unknown>) || {},
              });
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: { ok: true, ...customOut },
              });
            } else {
              const rawAction = String(
                (call.args as { action?: string })?.action || 'start'
              ).toLowerCase();
              const action = rawAction === 'stop' ? 'stop' : 'start';
              const out = toggleAutonomousFactory(action);
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: {
                  ok: out.ok,
                  action: out.action,
                  mode: out.mode,
                  pollIntervalMs: out.pollIntervalMs,
                  message: out.message,
                },
              });
            }
          } catch (err) {
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: false, error: formatGeminiError(err) },
            });
          }
        } else if (call.name === 'clean_storage_and_resume') {
          try {
            if (options?.runAutonomousTool) {
              const customOut = await options.runAutonomousTool({
                name: call.name,
                args: (call.args as Record<string, unknown>) || {},
              });
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: { ok: true, ...customOut },
              });
            } else {
              const out = cleanStorageAndResume();
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: {
                  ok: out.ok,
                  filesRemoved: out.filesRemoved,
                  bytesFreed: out.bytesFreed,
                  currentDiskUsageMb: out.currentDiskUsageMb,
                  maxStorageMb: out.maxStorageMb,
                  factoryResumed: out.factoryResumed,
                  message: out.message,
                },
              });
            }
          } catch (err) {
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: false, error: formatGeminiError(err) },
            });
          }
        } else if (call.name === 'self_heal_agent') {
          try {
            if (options?.runAutonomousTool) {
              const customOut = await options.runAutonomousTool({
                name: call.name,
                args: (call.args as Record<string, unknown>) || {},
              });
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: { ok: true, ...customOut },
              });
            } else {
              const targetName = String(
                (call.args as { agentName?: string })?.agentName || 'RADAR'
              );
              const out = await selfHealAgent(targetName);
              sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
              responses.push({
                id: call.id,
                name: call.name,
                response: {
                  ok: out.ok,
                  healed: out.healed,
                  agentId: out.agentId,
                  agentName: out.agentName,
                  version: out.version,
                  promotedVersion: out.promotedVersion,
                  notes: out.testNotes,
                  message: out.message,
                },
              });
            }
          } catch (err) {
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: false, error: formatGeminiError(err) },
            });
          }
        } else if (call.name === 'ver_status_estudio') {
          const st = storage.getState();
          responses.push({
            id: call.id,
            name: call.name,
            response: {
              videosCount: st.videos.length,
              latestVideoName: st.videos[0]?.originalName ?? null,
              cutsTotal: st.cuts.length,
              cutsApproved: st.cuts.filter((c) => c.status === 'approved').length,
              radarResultsCount: st.radarResults.length,
            },
          });
        } else if (call.name === 'buscar_radar') {
          try {
            const rawQuery = String((call.args as { query?: string })?.query || 'GTA 6 gameplay live');
            const out = await discoverAutonomousSources({ query: rawQuery });
            const saved = storage.saveRadarResults(out.results);
            sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                ok: true,
                queryUsed: out.queryUsed,
                count: saved.length,
                topTitles: saved.slice(0, 3).map((r) => r.title),
              },
            });
          } catch (err) {
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              },
            });
          }
        } else if (call.name === 'consultar_memoria_virtual_hoje') {
          const foco = String((call.args as { foco?: string })?.foco || 'all').toLowerCase();
          const report = buildDailyVirtualMemoryReport();
          if (!report.authorized) {
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                authorized: false,
                clock: report.clock,
                message: report.message,
              },
            });
          } else {
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                authorized: true,
                clock: report.clock,
                summaryPtBr: report.summaryPtBr,
                todayEvents:
                  foco === 'destaques' || foco === 'hora'
                    ? undefined
                    : report.todayEvents.slice(0, 15),
                todayHighlights:
                  foco === 'eventos' || foco === 'hora' ? undefined : report.todayHighlights,
                agentsMemory:
                  foco === 'agentes' || foco === 'all' ? report.agentsMemory : undefined,
              },
            });
          }
        } else if (call.name === 'refinar_agente_ia') {
          if (!isVirtualMemoryAuthorized()) {
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                ok: false,
                authorized: false,
                error:
                  'Memória virtual desautorizada. Peça ao operador para autorizar a Memória Virtual no painel Hermes antes de refinar agentes.',
              },
            });
          } else {
            try {
              const args = (call.args ?? {}) as {
                agentId?: string;
                foco?: string;
                runSandboxTest?: boolean;
              };
              const target = resolveAgentByIdentifier(args.agentId || 'HERMES');
              const agentId = target?.id || String(args.agentId || 'HERMES');
              const runSandbox = args.runSandboxTest !== false;

              if (options?.runRefinement) {
                const customOut = await options.runRefinement({
                  agentId,
                  foco: args.foco,
                  runSandboxTest: runSandbox,
                });
                sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
                responses.push({
                  id: call.id,
                  name: call.name,
                  response: { ok: true, ...customOut },
                });
              } else {
                const proposed = await proposeAgentImprovement(agentId, args.foco);
                const finalAgent = runSandbox
                  ? await testAgentUpgradeIsolated(proposed.id, args.foco)
                  : proposed;
                sendJson(clientWs, { type: 'db_sync', db: storage.getState() });
                responses.push({
                  id: call.id,
                  name: call.name,
                  response: {
                    ok: true,
                    agentId: finalAgent.id,
                    currentVersion: finalAgent.version,
                    proposedVersion: finalAgent.stagingUpgrade?.proposedVersion ?? null,
                    rationale: finalAgent.stagingUpgrade?.rationale ?? null,
                    sandboxPassed: finalAgent.stagingUpgrade?.testResult?.passed ?? null,
                    sandboxNotes: finalAgent.stagingUpgrade?.testResult?.notes ?? null,
                    requiresHumanApproval: true,
                  },
                });
              }
            } catch (err) {
              responses.push({
                id: call.id,
                name: call.name,
                response: {
                  ok: false,
                  error: formatGeminiError(err),
                },
              });
            }
          }
        }
      }

      if (responses.length > 0 && sessionRef && !closed) {
        sessionRef.sendToolResponse({
          functionResponses: responses,
        });
      }
    };

    const voiceName = storage.getState().settings.defaultNarratorVoice || 'Kore';
    storage.setAgentStatus('HERMES', 'active');

    clientWs.on('message', (raw) => {
      if (closed) return;
      const textData = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (!sessionRef) {
        if (pendingMessages.length < 30) {
          pendingMessages.push(textData);
        }
        return;
      }
      dispatchClientPacket(sessionRef, textData);
    });

    clientWs.on('close', () => {
      closed = true;
      flushTranscriptTurn();
      storage.setAgentStatus('HERMES', 'idle');
      try {
        sessionRef?.close();
      } catch {
        // Ignore close error
      }
    });

    try {
      const connector =
        options?.connectLiveSession ??
        ((params) => getSharedLiveAi().live.connect(params));

      sessionRef = await connector({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: LIVE_STUDIO_TOOLS }],
          systemInstruction: buildLiveSystemInstruction(),
        },
        callbacks: {
          onopen: () => {
            emitReady();
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;
            const content = message.serverContent;

            if (content?.interrupted) {
              // User barged in — instruct browser immediately to halt & flush playback queue
              sendJson(clientWs, { type: 'interrupted' });
              flushTranscriptTurn();
            }

            if (content?.inputTranscription?.text) {
              userTranscriptBuffer += content.inputTranscription.text;
              sendJson(clientWs, {
                type: 'input_transcript',
                text: content.inputTranscription.text,
                fullText: userTranscriptBuffer.trim(),
              });
            }

            if (content?.outputTranscription?.text) {
              assistantTranscriptBuffer += content.outputTranscription.text;
              sendJson(clientWs, {
                type: 'output_transcript',
                text: content.outputTranscription.text,
                fullText: assistantTranscriptBuffer.trim(),
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (message.toolCall?.functionCalls?.length) {
              void handleToolCall(message);
            }

            if (content?.turnComplete) {
              sendJson(clientWs, { type: 'turn_complete' });
              flushTranscriptTurn();
            }
          },
          onerror: (errEvent) => {
            if (closed) return;
            sendJson(clientWs, {
              type: 'error',
              message: formatGeminiError(errEvent?.error ?? errEvent?.message ?? 'Erro na sessão Live.'),
            });
          },
          onclose: () => {
            if (!closed) {
              closed = true;
              flushTranscriptTurn();
              storage.setAgentStatus('HERMES', 'idle');
              clientWs.close(1000, 'Live session closed');
            }
          },
        },
      });

      if (closed) {
        sessionRef.close();
        return;
      }

      emitReady();

      while (pendingMessages.length > 0) {
        const queued = pendingMessages.shift();
        if (queued) dispatchClientPacket(sessionRef, queued);
      }
    } catch (err) {
      storage.setAgentStatus('HERMES', 'idle');
      sendJson(clientWs, {
        type: 'error',
        message: formatGeminiError(err),
      });
      clientWs.close(1011, 'Live connection failed');
    }
  });

  return wss;
}

function dispatchClientPacket(
  session: Awaited<ReturnType<GoogleGenAI['live']['connect']>>,
  rawJson: string
) {
  try {
    const msg = JSON.parse(rawJson) as {
      type?: string;
      data?: string;
      mimeType?: string;
      text?: string;
    };
    if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
      session.sendRealtimeInput({
        audio: {
          data: msg.data,
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    } else if (msg.type === 'image' && typeof msg.data === 'string' && msg.data.length > 0) {
      session.sendRealtimeInput({
        video: {
          data: msg.data,
          mimeType: msg.mimeType || 'image/jpeg',
        },
      });
    } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
      session.sendRealtimeInput({
        text: msg.text.trim(),
      });
    }
  } catch {
    // Ignore malformed client WS frame cleanly
  }
}
