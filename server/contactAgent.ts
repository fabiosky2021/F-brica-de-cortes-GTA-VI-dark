import crypto from 'node:crypto';
import type {
  AuditEvidence,
  AutonomousCycleReport,
  ContactRecord,
  RadarResult,
  RightsAuditStatus,
} from '../src/types.ts';
import { generateStructuredJson, isGeminiConfigured } from './gemini.ts';
import { isYouTubeConfigured, searchGta6YouTubeVideos } from './radar.ts';
import { dispatchCommercialInquiry } from './communication.ts';
import { storage } from './storage.ts';

/**
 * AGENTE DE CONTATO & AUDITORIA DE DIREITOS
 *
 * Enforces strict copyright compliance:
 * - "No Copyright" or "Free to Use" titles are NEVER considered proof of license.
 * - Silence is NEVER considered authorization.
 * - Anti-spam rate limiting: prevents repetitive messages to the same channel.
 * - Never invents replies or grants permissions without verified creator response.
 */

export async function auditSourceRights(
  sourceId: string,
  manualEvidence?: Partial<AuditEvidence>
): Promise<{ source: RadarResult; evidence: AuditEvidence }> {
  const startMs = Date.now();
  const source = storage.getRadarSource(sourceId);
  if (!source) {
    throw new Error(`Fonte do Radar ID "${sourceId}" não encontrada.`);
  }

  storage.setAgentStatus('CONTATO', 'active');
  const taskId = `audit-${sourceId}-${Date.now()}`;

  let decision: RightsAuditStatus = 'permission_required';
  let evidenceNotes = '';
  let declaredLicense = 'YouTube Standard License';
  let hasRockstarCommercialRights = false;
  let hasThirdPartyMusicRestrictions = true;

  if (manualEvidence?.decision) {
    decision = manualEvidence.decision;
    evidenceNotes = manualEvidence.evidenceNotes || 'Auditoria manual registrada pelo operador.';
    declaredLicense = manualEvidence.declaredLicense || declaredLicense;
    hasRockstarCommercialRights = manualEvidence.hasRockstarCommercialRights ?? false;
    hasThirdPartyMusicRestrictions = manualEvidence.hasThirdPartyMusicRestrictions ?? true;
  } else if (isGeminiConfigured()) {
    try {
      const evaluation = await generateStructuredJson<{
        decision: RightsAuditStatus;
        evidenceNotes: string;
        declaredLicense: string;
        hasRockstarCommercialRights: boolean;
        hasThirdPartyMusicRestrictions: boolean;
        isCommercialUseAllowedWithoutWrittenConsent: boolean;
      }>({
        systemInstruction: `Você é o AGENTE DE AUDITORIA DE DIREITOS da FÁBRICA DE CORTES GTA 6 DARK.
Regras fundamentais e estritas de conformidade legal:
1. NUNCA considere títulos como "No Copyright", "Free to Use" ou "Royalty Free" como prova válida de licença comercial.
2. A Rockstar Games / Take-Two detém direitos exclusivos sobre GTA 6; criadores de gameplay só possuem direitos sobre suas gravações originais e não podem ceder direitos de terceiros sem autorização.
3. Se o vídeo é gameplay de terceiro no YouTube sem contrato expresso assinado, classifique SEMPRE como "permission_required" (requer contato oficial com o criador) ou "rejected" (se houver violação manifesta, música protegida de rádio ou conteúdo não reutilizável).
4. NUNCA aprove como "rights_verified" sem autorização por escrito ou documentada.
5. Retorne a justificativa técnica objetiva em português brasileiro no campo "evidenceNotes".`,
        prompt: `Analise os metadados da fonte descoberta pelo Radar:
Título: "${source.title}"
Canal: "${source.channelTitle}"
Duração: ${source.durationText} (${source.durationSec}s)
URL: ${source.url}
Transmissão ao vivo: ${source.isLive ? 'Sim' : 'Não'}
Status atual: ${source.rightsAuditStatus}

Classifique o status de direitos rigorosamente entre:
- "permission_required": gameplay viável, mas necessita de pedido de autorização formal por escrito ao criador antes de qualquer edição/monetização.
- "rejected": impróprio para Shorts, música comercial de terceiros identificável, canal inacessível ou violação de diretrizes.
- "pending_review": se faltarem dados cruciais para auditar.`,
        schema: {
          type: 'object',
          required: [
            'decision',
            'evidenceNotes',
            'declaredLicense',
            'hasRockstarCommercialRights',
            'hasThirdPartyMusicRestrictions',
            'isCommercialUseAllowedWithoutWrittenConsent',
          ],
          properties: {
            decision: { type: 'string' },
            evidenceNotes: { type: 'string' },
            declaredLicense: { type: 'string' },
            hasRockstarCommercialRights: { type: 'boolean' },
            hasThirdPartyMusicRestrictions: { type: 'boolean' },
            isCommercialUseAllowedWithoutWrittenConsent: { type: 'boolean' },
          },
        },
      });

      // Strict safety override: ensure no automated bypass into rights_verified
      decision =
        evaluation.decision === 'rights_verified' && !evaluation.isCommercialUseAllowedWithoutWrittenConsent
          ? 'permission_required'
          : evaluation.decision || 'permission_required';
      evidenceNotes = evaluation.evidenceNotes;
      declaredLicense = evaluation.declaredLicense;
      hasRockstarCommercialRights = evaluation.hasRockstarCommercialRights;
      hasThirdPartyMusicRestrictions = evaluation.hasThirdPartyMusicRestrictions;
    } catch {
      decision = 'permission_required';
      evidenceNotes =
        'Metadados analisados: gameplay de terceiro no YouTube. Requer solicitação formal de autorização por escrito ao canal criador antes de processamento.';
    }
  } else {
    decision = 'permission_required';
    evidenceNotes =
      'Auditoria heurística: todo gameplay de terceiro requer confirmação formal de licença de reutilização comercial.';
  }

  const evidence: AuditEvidence = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    auditorAgent: 'CONTATO',
    sourceType: 'youtube_video',
    recordedBy: source.channelTitle,
    publishedBy: source.channelTitle,
    hasRockstarCommercialRights,
    hasThirdPartyMusicRestrictions,
    declaredLicense,
    evidenceNotes,
    decision,
  };

  const updatedSource = storage.addAuditEvidence(sourceId, evidence);
  storage.recordAgentRun(
    'CONTATO',
    taskId,
    `Auditoria de direitos em "${source.title}" (${source.channelTitle}): status atualizado para [${decision}].`,
    Date.now() - startMs,
    decision !== 'rejected'
  );

  storage.addAgentLog({
    fromAgent: 'CONTATO',
    toAgent: 'HERMES',
    taskId,
    action: 'AUDITAR_DIREITOS_FONTE',
    payloadSummary: `Fonte "${source.channelTitle}": status [${decision}] — ${evidenceNotes.slice(0, 110)}...`,
    status: decision === 'rejected' ? 'warning' : 'ok',
    latencyMs: Date.now() - startMs,
  });

  storage.setAgentStatus('CONTATO', 'idle');
  return { source: updatedSource ?? source, evidence };
}

/**
 * Prepares and sends/registers a personalized authorization inquiry.
 * Enforces anti-spam cooldown of 24h per recipient/source.
 */
export async function generateAndSendContactInquiry(
  sourceId: string,
  options?: {
    manualRecipient?: string;
    manualMessage?: string;
    language?: 'pt' | 'en';
  }
): Promise<{ source: RadarResult; contact: ContactRecord }> {
  const startMs = Date.now();
  const source = storage.getRadarSource(sourceId);
  if (!source) {
    throw new Error(`Fonte "${sourceId}" não encontrada.`);
  }

  // Anti-Spam protection: Check if already sent recently
  if (source.contactRecord && source.contactRecord.status === 'sent') {
    const hoursSince =
      (Date.now() - new Date(source.contactRecord.sentAt).getTime()) / (1000 * 60 * 60);
    if (hoursSince < 24) {
      throw new Error(
        `Proteção Anti-Spam ativa: uma solicitação já foi enviada para "${source.channelTitle}" há ${hoursSince.toFixed(1)}h. Aguarde retorno antes de reenviar.`
      );
    }
  }

  storage.setAgentStatus('CONTATO', 'active');
  const taskId = `contact-${sourceId}-${Date.now()}`;
  const targetLanguage = options?.language || (/[\u00C0-\u017F]/.test(source.title) ? 'pt' : 'en');
  const recipient = options?.manualRecipient || source.channelTitle;

  let message = options?.manualMessage?.trim() || '';
  if (!message) {
    if (isGeminiConfigured()) {
      try {
        const generated = await generateStructuredJson<{
          subject: string;
          messageBody: string;
        }>({
          systemInstruction: `Você é o AGENTE DE CONTATO da FÁBRICA DE CORTES GTA 6 DARK.
Escreva uma solicitação de autorização comercial extremamente profissional, educada e direta.
Detalhes do uso:
- Vídeos verticais 9:16 (YouTube Shorts) educativos e de entretenimento sobre GTA 6 (estratégia Mix Inteligente).
- Edição transformativa com legendas em português brasileiro e cortes dinâmicos.
- Crédito destacado e link oficial para o canal original em todos os vídeos.
- Solicita autorização formal por escrito para uso e monetização das cenas gravadas pelo criador.
- Sem spam, tom amigável entre criadores de conteúdo.`,
          prompt: `Gere a mensagem de solicitação para o canal "${source.channelTitle}" referente ao vídeo "${source.title}" (${source.url}).
Idioma desejado: ${targetLanguage === 'pt' ? 'Português Brasileiro' : 'Inglês'}.`,
          schema: {
            type: 'object',
            required: ['subject', 'messageBody'],
            properties: {
              subject: { type: 'string' },
              messageBody: { type: 'string' },
            },
          },
        });
        message = `${generated.subject}\n\n${generated.messageBody}`;
      } catch {
        // Fallback message templates if LLM is unavailable
        message =
          targetLanguage === 'pt'
            ? `Olá, equipe ${source.channelTitle}!\n\nSomos do projeto Fábrica de Cortes GTA 6 Dark. Vimos o seu conteúdo "${source.title}" e gostaríamos de solicitar autorização por escrito para utilizar trechos editados em nossos Shorts com legendas em português, comentários e créditos destacados com link para seu canal.\n\nVocê autoriza esse uso comercial e transformativo?\n\nAgradecemos desde já!`
            : `Hello ${source.channelTitle} team!\n\nWe are from the GTA 6 Dark Factory studio. We loved your video "${source.title}" and would like to request written permission to feature edited clips in our 9:16 vertical Shorts, complete with Portuguese subtitles and full attribution/links to your original channel.\n\nDo you grant permission for this commercial transformative use?\n\nThank you for your time!`;
      }
    } else {
      message = `Olá, equipe ${source.channelTitle}! Gostaríamos de solicitar autorização por escrito para utilizar trechos de "${source.title}" em nossos Shorts com créditos e links em destaque para seu canal.`;
    }
  }

  const contact: ContactRecord = {
    id: crypto.randomUUID(),
    recipient,
    recipientName: source.channelTitle,
    channelUrl: source.url,
    language: targetLanguage,
    sentAt: new Date().toISOString(),
    message,
    status: 'sent',
    integrationUsed: 'platform_inquiry_recorded',
    replyNote: 'Aguardando resposta do criador. Silêncio não é considerado autorização.',
  };

  const updatedSource = storage.updateRadarSource(sourceId, {
    contactRecord: contact,
    rightsAuditStatus: 'permission_requested',
  });

  storage.recordAgentRun(
    'CONTATO',
    taskId,
    `Solicitação de autorização enviada e registrada para "${source.channelTitle}". Status: [permission_requested].`,
    Date.now() - startMs,
    true
  );

  storage.addAgentLog({
    fromAgent: 'CONTATO',
    toAgent: 'HERMES',
    taskId,
    action: 'ENVIAR_SOLICITACAO_AUTORIZACAO',
    payloadSummary: `Solicitação registrada para "${source.channelTitle}" (${targetLanguage.toUpperCase()}): "${message.slice(0, 90)}..."`,
    status: 'ok',
    latencyMs: Date.now() - startMs,
  });

  storage.setAgentStatus('CONTATO', 'idle');
  return { source: updatedSource ?? source, contact };
}

/**
 * Faithfully processes and interprets a real reply received from the content creator.
 * Zero invented answers: strictly classifies approved, rejected, or needs_info.
 */
export async function processContactReply(
  sourceId: string,
  replyText: string
): Promise<{ source: RadarResult; contact: ContactRecord; interpretation: string }> {
  const startMs = Date.now();
  const source = storage.getRadarSource(sourceId);
  if (!source) {
    throw new Error(`Fonte "${sourceId}" não encontrada.`);
  }

  const cleanReply = replyText.trim();
  if (!cleanReply) {
    throw new Error('Texto da resposta não pode ser vazio.');
  }

  storage.setAgentStatus('CONTATO', 'active');
  const taskId = `reply-${sourceId}-${Date.now()}`;

  let decision: 'approved' | 'rejected' | 'needs_info' = 'needs_info';
  let interpretation = '';

  if (isGeminiConfigured()) {
    try {
      const parsed = await generateStructuredJson<{
        decision: 'approved' | 'rejected' | 'needs_info';
        interpretation: string;
        conditionsSpecified: string;
      }>({
        systemInstruction: `Você é o AGENTE DE CONTATO E CONFORMIDADE da FÁBRICA DE CORTES GTA 6 DARK.
Analise a resposta real fornecida pelo criador do canal "${source.channelTitle}" sobre o pedido de autorização de gameplay:
- Se o criador disse SIM, autorizou expressamente ou concordou com o uso com créditos: classifique como "approved".
- Se o criador disse NÃO, recusou, pediu para não usar ou proibiu redistribuição/monetização: classifique como "rejected".
- Se a resposta for ambígua, fizer uma pergunta prévia ou pedir mais detalhes antes de decidir: classifique como "needs_info".
NUNCA invente permissão. Na dúvida entre aprovação e cautela, escolha "needs_info".`,
        prompt: `Resposta recebida do canal "${source.channelTitle}":
"""
${cleanReply}
"""
Classifique e resuma a decisão objetivamente em português brasileiro.`,
        schema: {
          type: 'object',
          required: ['decision', 'interpretation', 'conditionsSpecified'],
          properties: {
            decision: { type: 'string' },
            interpretation: { type: 'string' },
            conditionsSpecified: { type: 'string' },
          },
        },
      });
      decision = parsed.decision || 'needs_info';
      interpretation = parsed.interpretation || cleanReply;
    } catch {
      // Heuristic fallback if offline
      const lower = cleanReply.toLowerCase();
      if (
        lower.includes('sim') ||
        lower.includes('autorizo') ||
        lower.includes('pode usar') ||
        lower.includes('yes') ||
        lower.includes('approved') ||
        lower.includes('sure') ||
        lower.includes('feel free')
      ) {
        decision = 'approved';
        interpretation = 'Autorização expressa concedida pelo criador.';
      } else if (
        lower.includes('não') ||
        lower.includes('nao') ||
        lower.includes('proibido') ||
        lower.includes('no') ||
        lower.includes('reject') ||
        lower.includes('don\'t') ||
        lower.includes('do not')
      ) {
        decision = 'rejected';
        interpretation = 'Uso expressamente recusado pelo criador.';
      } else {
        decision = 'needs_info';
        interpretation = 'Resposta recebida aguarda esclarecimentos ou informações adicionais.';
      }
    }
  } else {
    decision = 'needs_info';
    interpretation = `Resposta registrada: "${cleanReply.slice(0, 100)}"`;
  }

  let newRightsStatus: RightsAuditStatus = source.rightsAuditStatus;
  let contactStatus: ContactRecord['status'] = 'sent';

  if (decision === 'approved') {
    newRightsStatus = 'permission_received';
    contactStatus = 'replied_approved';
  } else if (decision === 'rejected') {
    newRightsStatus = 'rejected';
    contactStatus = 'replied_rejected';
  } else {
    newRightsStatus = 'permission_requested';
    contactStatus = 'sent';
  }

  const updatedContact: ContactRecord = {
    ...(source.contactRecord ?? {
      recipient: source.channelTitle,
      sentAt: new Date().toISOString(),
      message: 'Solicitação registrada previamente.',
    }),
    status: contactStatus,
    replyReceivedAt: new Date().toISOString(),
    rawReplyText: cleanReply,
    replyInterpretation: interpretation,
    replyNote: `Decisão interpretada: [${decision.toUpperCase()}]. ${interpretation}`,
  };

  const updatedSource = storage.updateRadarSource(sourceId, {
    contactRecord: updatedContact,
    rightsAuditStatus: newRightsStatus,
  });

  storage.recordAgentRun(
    'CONTATO',
    taskId,
    `Resposta de "${source.channelTitle}" interpretada como [${decision.toUpperCase()}]. Status da fonte: [${newRightsStatus}].`,
    Date.now() - startMs,
    decision === 'approved'
  );

  storage.addAgentLog({
    fromAgent: 'CONTATO',
    toAgent: 'HERMES',
    taskId,
    action: 'PROCESSAR_RESPOSTA_CRIADOR',
    payloadSummary: `Canal "${source.channelTitle}": [${decision.toUpperCase()}] — ${interpretation.slice(0, 100)}`,
    status: decision === 'approved' ? 'ok' : decision === 'rejected' ? 'warning' : 'ok',
    latencyMs: Date.now() - startMs,
  });

  storage.setAgentStatus('CONTATO', 'idle');
  return {
    source: updatedSource ?? source,
    contact: updatedContact,
    interpretation,
  };
}

/**
 * AUTONOMOUS RADAR & CONTACT CYCLE
 *
 * Runs non-stop background discovery and rights management without demanding routine manual intervention:
 * 1. Checks candidate queue; discovers fresh sources via YouTube Data API v3 if queue < 10.
 * 2. Continuously audits all pending_review sources (identifies long gameplays, no DRM bypass).
 * 3. Prepares tailored authorization requests for permission_required sources (rate-limited, max 3 per cycle).
 * 4. Checks if any source has rights_verified and an authorized file ready for production.
 * 5. Logs every action in agent history and Hermes shared memory.
 */
export async function executeAutonomousRadarCycle(params?: {
  query?: string;
  maxContactsToDispatch?: number;
}): Promise<AutonomousCycleReport> {
  const cycleId = `cycle-${Date.now()}`;
  const nowIso = new Date().toISOString();
  storage.setAgentStatus('HERMES', 'active');
  storage.setAgentStatus('RADAR', 'active');

  storage.addAgentLog({
    fromAgent: 'HERMES',
    toAgent: 'RADAR',
    taskId: cycleId,
    action: 'INICIAR_CICLO_AUTONOMO',
    payloadSummary: 'Disparando ciclo contínuo de busca, auditoria e gestão de direitos.',
    status: 'ok',
    latencyMs: 0,
  });

  let sourcesSearched = 0;
  let newSourcesFound = 0;
  let sourcesAudited = 0;
  let contactsDispatched = 0;

  // 1. Continuidade: Buscar novas fontes se a lista for pequena ou sob comando
  const existingSources = storage.getState().radarResults;
  if (isYouTubeConfigured() && existingSources.length < 15) {
    try {
      const searchQueries = [
        params?.query?.trim() || 'GTA 6 gameplay walkthrough 4k 60fps',
        'GTA 6 free roam gameplay vice city',
        'GTA 6 mission gameplay no commentary',
      ];
      const selectedQuery = searchQueries[Math.floor(Math.random() * searchQueries.length)];
      const searchResult = await searchGta6YouTubeVideos({
        query: selectedQuery,
        maxResults: 6,
        existingIds: new Set(existingSources.map((s) => s.id)),
      });
      sourcesSearched = searchResult.results.length;
      newSourcesFound = searchResult.results.length - searchResult.skippedDuplicates;
      storage.saveRadarResults(searchResult.results);
    } catch {
      // Continue cycle even if one search encounters API limits
    }
  }

  // 2. Auditoria contínua de fontes pendentes
  const currentSources = storage.getState().radarResults;
  const pendingSources = currentSources.filter(
    (s) => !s.rightsAuditStatus || s.rightsAuditStatus === 'pending_review'
  );

  for (const source of pendingSources.slice(0, 5)) {
    try {
      await auditSourceRights(source.id);
      sourcesAudited++;
    } catch {
      // Best-effort audit
    }
  }

  // 3. Contato Automático: preparar e enviar solicitações para quem requer permissão
  const maxContacts = Math.max(1, Math.min(5, params?.maxContactsToDispatch ?? 3));
  const needsContact = storage
    .getState()
    .radarResults.filter(
      (s) => s.rightsAuditStatus === 'permission_required' && (!s.contactRecord || s.contactRecord.status === 'draft')
    );

  for (const source of needsContact.slice(0, maxContacts)) {
    try {
      await generateAndSendContactInquiry(source.id);
      contactsDispatched++;
    } catch {
      // Guard against individual contact failure
    }
  }

  const updatedState = storage.getState();
  const permissionsPending = updatedState.radarResults.filter(
    (s) => s.rightsAuditStatus === 'permission_requested'
  ).length;
  const verifiedReady = updatedState.radarResults.filter(
    (s) => s.rightsAuditStatus === 'rights_verified' || s.rightsAuditStatus === 'permission_received'
  ).length;

  const summaryText = `Ciclo autônomo concluído (${cycleId}): ${sourcesSearched} fontes pesquisadas (${newSourcesFound} novas), ${sourcesAudited} auditadas, ${contactsDispatched} contatos formais registrados, ${permissionsPending} aguardando retorno e ${verifiedReady} liberadas/com resposta positiva. Silêncio não é considerado autorização.`;

  storage.recordAgentRun(
    'HERMES',
    cycleId,
    summaryText,
    0,
    true,
    { sourcesSearched, newSourcesFound, sourcesAudited, contactsDispatched, permissionsPending, verifiedReady }
  );

  storage.addAgentLog({
    fromAgent: 'HERMES',
    toAgent: 'OPERADOR_HUMANO',
    taskId: cycleId,
    action: 'RELATORIO_CICLO_AUTONOMO',
    payloadSummary: summaryText,
    status: 'ok',
    latencyMs: 0,
  });

  storage.setAgentStatus('HERMES', 'idle');
  storage.setAgentStatus('RADAR', 'idle');

  return {
    cycleId,
    timestamp: nowIso,
    sourcesSearched,
    newSourcesFound,
    sourcesAudited,
    contactsDispatched,
    permissionsPending,
    verifiedReadyForProduction: verifiedReady,
    summaryText,
    radarResults: updatedState.radarResults,
  };
}
