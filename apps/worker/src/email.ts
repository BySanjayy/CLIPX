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
 * User-controlled names (organization, display name) go into emails from our domain.
 * Strip control characters and replace anything URL-like so the platform cannot be used
 * as a phishing relay ("Payout pending - verify at evil.example"), D-030.
 */
export function safeName(input: string, fallback: string): string {
  const cleaned = input
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!cleaned) return fallback;
  const urlLike = /(https?:|\/\/|www\.|@|\b[a-z0-9-]+\.(?:[a-z]{2,}|xn--[a-z0-9-]+)\b)/i;
  return urlLike.test(cleaned) ? fallback : cleaned;
}

const LINK_REMOVED = '[link removed]';
/** URL-like runs: schemes, protocol-relative, www., anything with @, bare domain names. */
const URL_LIKE_GLOBAL =
  /(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|www\.)[^\s"'<>()]*|[^\s"'<>()]*@[^\s"'<>()]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:[a-z]{2,}|xn--[a-z0-9-]+)\b[^\s"'<>()]*/gi;

/**
 * Notification text is composed by the API but can embed user-controlled values
 * (campaign titles, organization names, ticket subjects). Same rules as safeName (D-030):
 * control characters stripped, nothing URL-like survives. Longer text keeps its words and
 * loses only the URL-like parts, so the email still says what happened.
 */
export function safeText(input: string, max: number): string {
  return (
    input
      // eslint-disable-next-line no-control-regex -- removing control characters is the point
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(URL_LIKE_GLOBAL, LINK_REMOVED)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
  );
}

/**
 * Where a notification email sends the reader, by notification type (fixed paths only, never
 * built from payload values). Types not listed link to the sign-in page.
 */
const NOTIFICATION_PATHS: Readonly<Record<string, string>> = {
  // R-1: assigned private-campaign invitations are listed for the creator there.
  campaign_invitation: '/creator/invitations',
};

/** MS §41 notification email (topic email.notification, queued by notify()). */
function renderNotification(to: string, payload: Payload, webOrigin: string): EmailMessage | null {
  const title = safeText(str(payload, 'title'), 160);
  const body = safeText(str(payload, 'body'), 1000);
  if (!title && !body) return null;
  // The subject line never carries even a defanged link: fall back to a generic subject.
  const subject =
    title && !title.includes(LINK_REMOVED) ? title : `You have a new ${BRAND.name} notification`;
  const type = str(payload, 'type');
  const path = Object.prototype.hasOwnProperty.call(NOTIFICATION_PATHS, type)
    ? NOTIFICATION_PATHS[type]
    : '/login';
  return {
    to,
    subject,
    text: `${body || subject}\n\nSign in to see the details: ${webOrigin}${path}\n\nYou can choose which emails you receive in your ${BRAND.name} notification settings.`,
  };
}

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
  const name = safeName(str(payload, 'displayName'), 'there');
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
        subject: `You're invited to join ${safeName(str(payload, 'organizationName'), 'a workspace')} on ${BRAND.name}`,
        text: `You have been invited to join ${safeName(str(payload, 'organizationName'), 'a workspace')} as ${str(payload, 'role').replace(/_/g, ' ')}.\nAccept: ${webOrigin}/invite/${encodeURIComponent(str(payload, 'token'))}\n\nThis invitation expires in 7 days.`,
      };
    case 'email.notification':
      return renderNotification(to, payload, webOrigin);
    default:
      return null;
  }
}
