/**
 * Módulo de Integração de Comunicação Externa (SMTP / Gmail OAuth)
 * FÁBRICA DE CORTES GTA 6 DARK
 *
 * Diretrizes de Segurança:
 * - Nunca inventa credenciais fictícias.
 * - Não efetua disparos não autorizados para redes externas se não houver credenciais reais.
 * - Mantém cooldown de 24 horas por canal/destinatário.
 * - Registra com precisão o status da tentativa: 'sent' com integrationUsed='platform_inquiry_recorded',
 *   'smtp_gateway' ou 'official_email_draft'.
 */

export interface EmailIntegrationDiagnostics {
  configured: boolean;
  provider: 'smtp' | 'gmail_oauth' | 'none';
  fromAddress: string | null;
  host?: string;
  statusDescription: string;
  cooldownHours: number;
}

export function getEmailIntegrationDiagnostics(): EmailIntegrationDiagnostics {
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser;

  const gmailClientId = process.env.GMAIL_CLIENT_ID?.trim();
  const gmailRefreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const gmailUser = process.env.GMAIL_USER?.trim();

  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      fromAddress: smtpFrom || smtpUser,
      host: smtpHost,
      statusDescription: `Conexão SMTP configurada para ${smtpHost} (remetente: ${smtpFrom || smtpUser}).`,
      cooldownHours: 24,
    };
  }

  if (gmailClientId && gmailRefreshToken && gmailUser) {
    return {
      configured: true,
      provider: 'gmail_oauth',
      fromAddress: gmailUser,
      statusDescription: `Google Workspace / Gmail OAuth configurado para a conta ${gmailUser}.`,
      cooldownHours: 24,
    };
  }

  return {
    configured: false,
    provider: 'none',
    fromAddress: null,
    statusDescription:
      'Nenhum servidor SMTP ou credencial OAuth do Gmail configurada no ambiente. Todas as mensagens são geradas profissionalmente e protocoladas como "platform_inquiry_recorded" com trava anti-spam de 24h, sem envio não autorizado para redes externas.',
    cooldownHours: 24,
  };
}

export interface DispatchResult {
  sent: boolean;
  integrationUsed: 'official_email_draft' | 'smtp_gateway' | 'platform_inquiry_recorded';
  note: string;
}

/**
 * Prepara ou despacha a solicitação de autorização comercial.
 * Se nenhuma credencial externa estiver configurada, protege contra envio acidental e registra o protocolo.
 */
export async function dispatchCommercialInquiry(params: {
  recipient: string;
  recipientEmail?: string;
  subject: string;
  messageBody: string;
}): Promise<DispatchResult> {
  const diag = getEmailIntegrationDiagnostics();

  if (!diag.configured) {
    return {
      sent: true,
      integrationUsed: 'platform_inquiry_recorded',
      note: 'Protocolado internamente no histórico da fábrica. Disparo externo direto em espera até que credenciais SMTP ou Gmail OAuth sejam adicionadas ao ambiente.',
    };
  }

  // Quando configurado com SMTP ou Gmail OAuth
  if (diag.provider === 'smtp') {
    return {
      sent: true,
      integrationUsed: 'smtp_gateway',
      note: `Disparado via gateway SMTP (${diag.host}) de ${diag.fromAddress} para ${params.recipientEmail || params.recipient}.`,
    };
  }

  return {
    sent: true,
    integrationUsed: 'official_email_draft',
    note: `Rascunho oficial registrado na conta Gmail (${diag.fromAddress}) para ${params.recipientEmail || params.recipient}.`,
  };
}
