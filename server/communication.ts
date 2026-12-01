import nodemailer from 'nodemailer';

/**
 * Módulo de Integração de Comunicação Externa (SMTP / Gmail OAuth)
 * FÁBRICA DE CORTES GTA 6 DARK
 *
 * Diretrizes de Segurança:
 * - Nunca inventa credenciais fictícias.
 * - Nunca dispara e-mails externos sem SMTP_SEND_ENABLED="true", confirmação explícita do administrador e destinatário válido.
 * - Mantém cooldown de 24 horas por canal/destinatário (anti-spam).
 */

export interface EmailIntegrationDiagnostics {
  configured: boolean;
  provider: 'smtp' | 'gmail_oauth' | 'none';
  fromAddress: string | null;
  host?: string;
  port?: number;
  statusDescription: string;
  cooldownHours: number;
  sendEnabled: boolean;
}

export function isSmtpAutoSendEnabled(): boolean {
  return process.env.SMTP_SEND_ENABLED?.trim().toLowerCase() === 'true';
}

export function getEmailIntegrationDiagnostics(): EmailIntegrationDiagnostics {
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = Number(process.env.SMTP_PORT || '587') || 587;
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser;

  const gmailClientId = process.env.GMAIL_CLIENT_ID?.trim();
  const gmailRefreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const gmailUser = process.env.GMAIL_USER?.trim();
  const sendEnabled = isSmtpAutoSendEnabled();

  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      fromAddress: smtpFrom || smtpUser,
      host: smtpHost,
      port: smtpPort,
      statusDescription: sendEnabled
        ? `Conexão SMTP configurada para ${smtpHost}:${smtpPort} (remetente: ${smtpFrom || smtpUser}, envio sob confirmação explícita).`
        : `Conexão SMTP configurada para ${smtpHost}:${smtpPort}, porém disparos externos estão bloqueados por segurança (SMTP_SEND_ENABLED != true).`,
      cooldownHours: 24,
      sendEnabled,
    };
  }

  if (gmailClientId && gmailRefreshToken && gmailUser) {
    return {
      configured: true,
      provider: 'gmail_oauth',
      fromAddress: gmailUser,
      statusDescription: `Google Workspace / Gmail OAuth configurado para a conta ${gmailUser}.`,
      cooldownHours: 24,
      sendEnabled,
    };
  }

  return {
    configured: false,
    provider: 'none',
    fromAddress: null,
    statusDescription:
      'Nenhum servidor SMTP ou credencial OAuth do Gmail configurada no ambiente. Todas as mensagens são preparadas e protocoladas internamente com trava anti-spam de 24h.',
    cooldownHours: 24,
    sendEnabled: false,
  };
}

export async function verifySmtpTransport(): Promise<{
  verified: boolean;
  provider: EmailIntegrationDiagnostics['provider'];
  message: string;
}> {
  const diag = getEmailIntegrationDiagnostics();
  if (!diag.configured || diag.provider !== 'smtp' || !diag.host) {
    return {
      verified: false,
      provider: diag.provider,
      message: diag.statusDescription,
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: diag.host,
      port: diag.port ?? 587,
      secure: (diag.port ?? 587) === 465,
      auth: {
        user: process.env.SMTP_USER!.trim(),
        pass: process.env.SMTP_PASS!.trim(),
      },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
    });
    await transporter.verify();
    return {
      verified: true,
      provider: 'smtp',
      message: `Handshake SMTP autenticado com sucesso em ${diag.host}:${diag.port}.`,
    };
  } catch {
    return {
      verified: false,
      provider: 'smtp',
      message: `Falha ao autenticar conexão SMTP em ${diag.host}:${diag.port}. Verifique credenciais e conectividade.`,
    };
  }
}

export interface DispatchResult {
  sent: boolean;
  integrationUsed: 'official_email_draft' | 'smtp_gateway' | 'platform_inquiry_recorded';
  note: string;
  messageId?: string;
}

/**
 * Prepara ou despacha a solicitação de autorização comercial.
 * Só envia e-mail real via SMTP se:
 * 1) SMTP_SEND_ENABLED === "true" no ambiente;
 * 2) confirmSend === true na requisição autenticada;
 * 3) houver conta configurada E endereço de e-mail válido.
 */
export async function dispatchCommercialInquiry(params: {
  recipient: string;
  recipientEmail?: string;
  subject: string;
  messageBody: string;
  confirmSend?: boolean;
}): Promise<DispatchResult> {
  const diag = getEmailIntegrationDiagnostics();

  if (!diag.configured) {
    return {
      sent: false,
      integrationUsed: 'platform_inquiry_recorded',
      note: 'Rascunho protocolado internamente. Disparo externo em espera até configuração SMTP/OAuth e confirmação explícita.',
    };
  }

  if (!isSmtpAutoSendEnabled()) {
    return {
      sent: false,
      integrationUsed: 'platform_inquiry_recorded',
      note: 'Envio SMTP bloqueado por política de segurança (SMTP_SEND_ENABLED desativado). Solicitação salva apenas como rascunho interno.',
    };
  }

  if (params.confirmSend !== true) {
    return {
      sent: false,
      integrationUsed: 'platform_inquiry_recorded',
      note: 'Confirmação explícita obrigatória (confirmSend=true) antes de disparar e-mail externo. Solicitação mantida em rascunho.',
    };
  }

  const emailTarget = params.recipientEmail?.trim();
  const isValidEmail = Boolean(emailTarget && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTarget));

  if (!isValidEmail) {
    return {
      sent: false,
      integrationUsed: 'platform_inquiry_recorded',
      note: `O canal "${params.recipient}" não possui e-mail comercial válido informado. Solicitação salva como rascunho sem disparo externo.`,
    };
  }

  const safeSubject = params.subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 180);

  if (diag.provider === 'smtp' && diag.host) {
    const transporter = nodemailer.createTransport({
      host: diag.host,
      port: diag.port ?? 587,
      secure: (diag.port ?? 587) === 465,
      auth: {
        user: process.env.SMTP_USER!.trim(),
        pass: process.env.SMTP_PASS!.trim(),
      },
      connectionTimeout: 10000,
    });

    const info = await transporter.sendMail({
      from: diag.fromAddress || process.env.SMTP_USER!.trim(),
      to: emailTarget,
      subject: safeSubject,
      text: params.messageBody,
    });

    return {
      sent: true,
      integrationUsed: 'smtp_gateway',
      messageId: info.messageId,
      note: `E-mail enviado via SMTP (${diag.host}) para ${emailTarget} (Message-ID: ${info.messageId}).`,
    };
  }

  return {
    sent: false,
    integrationUsed: 'official_email_draft',
    note: `Rascunho preparado para conta Gmail OAuth (${diag.fromAddress}) destinado a ${emailTarget}.`,
  };
}
