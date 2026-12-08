import nodemailer, { type Transporter } from 'nodemailer';
import { Resend } from 'resend';

/**
 * Email transport for price alerts.
 *
 * EMAIL_PROVIDER selects how mail is sent:
 * - `gmail`  — Gmail SMTP with an app password (GMAIL_USER, GMAIL_APP_PASSWORD).
 *              Needs no domain and can mail any recipient (~500/day).
 * - `resend` — Resend API (RESEND_API_KEY, optional EMAIL_FROM). Without a
 *              verified domain it can only mail the Resend account's own address.
 * Defaults to `resend` so existing deployments keep working.
 */
export type EmailProvider = 'gmail' | 'resend';

export type EmailMessage = { to: string; subject: string; html: string };

export function emailProvider(): EmailProvider {
  return process.env.EMAIL_PROVIDER?.toLowerCase() === 'gmail' ? 'gmail' : 'resend';
}

/** Env vars the selected provider still needs. Empty means ready to send. */
export function missingEmailConfig(): string[] {
  const required =
    emailProvider() === 'gmail' ? ['GMAIL_USER', 'GMAIL_APP_PASSWORD'] : ['RESEND_API_KEY'];
  return required.filter((k) => !process.env[k]);
}

let gmailTransport: Transporter | null = null;

function getGmailTransport() {
  if (!gmailTransport) {
    gmailTransport = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.GMAIL_USER,
        // Google shows app passwords with spaces; strip them.
        pass: process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, ''),
      },
    });
  }
  return gmailTransport;
}

export async function sendEmail({ to, subject, html }: EmailMessage): Promise<void> {
  if (emailProvider() === 'gmail') {
    await getGmailTransport().sendMail({
      from: `Stock Review <${process.env.GMAIL_USER}>`,
      to,
      subject,
      html,
    });
    return;
  }

  const resend = new Resend(process.env.RESEND_API_KEY);
  // Resend returns { data, error } instead of throwing. Surface the error, or a
  // failed send gets logged as "notified" and then deduped for 24h.
  const { error } = await resend.emails.send({
    from: process.env.EMAIL_FROM ?? 'Stock Review <onboarding@resend.dev>',
    to,
    subject,
    html,
  });
  if (error) throw new Error(`Resend error: ${error.name ?? ''} ${error.message}`);
}
