import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTransport } from 'nodemailer';
import { BRAND } from '@clipx/config';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailTransport {
  send(msg: EmailMessage): Promise<void>;
}

/**
 * Local-only transport (env schema forbids it in production). Writes each email
 * to .local/mail/ instead of printing it, so links containing tokens never
 * reach logs (MS §45 "never log tokens").
 */
export function fileTransport(dir: string, log: (msg: string) => void): EmailTransport {
  return {
    async send(msg) {
      mkdirSync(dir, { recursive: true });
      const file = join(
        dir,
        `${new Date().toISOString().replace(/[:.]/g, '-')}-${msg.subject.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}.txt`,
      );
      writeFileSync(file, `To: ${msg.to}\nSubject: ${msg.subject}\n\n${msg.text}\n`, 'utf8');
      log(`email written to ${file}`);
    },
  };
}

export function smtpTransport(url: string, from: string): EmailTransport {
  const t = createTransport(url);
  return {
    async send(msg) {
      await t.sendMail({ from, to: msg.to, subject: msg.subject, text: msg.text });
    },
  };
}

type Payload = Record<string, unknown>;
const str = (p: Payload, k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');

/**
 * Map outbox topics to emails. Returns null for topics this worker does not
 * handle (they stay for later phases' consumers). Copy is placeholder product
 * copy pending review (MS §52), not legal text.
 */
export function renderEmail(
  topic: string,
  payload: Payload,
  webOrigin: string,
  recipient?: string,
): EmailMessage | null {
  const name = str(payload, 'displayName') || 'there';
  const to = str(payload, 'email') || recipient || '';
  if (!to) return null;
  switch (topic) {
    case 'email.verification_requested':
      return {
        to,
        subject: `Verify your ${BRAND.name} email`,
        text: `Hi ${name},\n\nConfirm your email address to finish setting up your ${BRAND.name} account:\n${webOrigin}/verify-email?token=${encodeURIComponent(str(payload, 'token'))}\n\nThis link expires in 24 hours. If you did not sign up, ignore this email.`,
      };
    case 'email.account_exists_notice':
      return {
        to,
        subject: `Someone tried to sign up with your email`,
        text: `Someone tried to create a ${BRAND.name} account with this email, but you already have one.\nSign in: ${webOrigin}/login\nForgot your password? ${webOrigin}/forgot-password`,
      };
    case 'email.password_reset_requested':
      return {
        to,
        subject: `Reset your ${BRAND.name} password`,
        text: `Hi ${name},\n\nReset your password here:\n${webOrigin}/reset-password?token=${encodeURIComponent(str(payload, 'token'))}\n\nThis link expires in 1 hour and can be used once. If you did not ask for this, ignore this email.`,
      };
    case 'email.password_changed_notice':
      return {
        to,
        subject: `Your ${BRAND.name} password was changed`,
        text: `Your password was just changed and other devices were signed out. If this was not you, reset your password now: ${webOrigin}/forgot-password`,
      };
    case 'email.organization_invitation':
      return {
        to,
        subject: `You're invited to join ${str(payload, 'organizationName')} on ${BRAND.name}`,
        text: `You have been invited to join ${str(payload, 'organizationName')} as ${str(payload, 'role').replace(/_/g, ' ')}.\nAccept: ${webOrigin}/invite/${encodeURIComponent(str(payload, 'token'))}\n\nThis invitation expires in 7 days.`,
      };
    default:
      return null;
  }
}
