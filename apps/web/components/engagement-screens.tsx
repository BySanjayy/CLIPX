'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Bell } from 'lucide-react';
import {
  NOTIFICATION_TYPES,
  REFERRAL_CLAIM_WINDOW_DAYS,
  STAFF_TICKET_STATUSES,
  TICKET_CATEGORIES,
  canTransitionTicket,
  type NotificationDto,
  type StaffTicketStatus,
  type NotificationPreferencesDto,
  type TicketDetailDto,
  type TicketDto,
} from '@clipx/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Switch,
  Textarea,
  useToast,
} from '@clipx/ui';
import { formatIst } from '@clipx/utilities/time-format';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import { ReasonField, apiReasonError, reasonError } from './admin/reason';
import { UUID_RE, useActiveOrg } from './brand/common';
import { notificationLink } from '@/lib/links';
import { clearStoredReferral } from './referral-claim';
import { normaliseReferralCode } from '@/lib/referral-code';
import { claimErrorText } from '@/lib/referral-errors';

const human = (s: string) =>
  s
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
const when = (iso: string) => `${formatIst(new Date(iso))} IST`;
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Error state with a retry (acceptance criterion 30): every load failure can be recovered. */
function RetryAlert({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Alert tone="danger">
      <p>{message}</p>
      <Button variant="secondary" size="sm" className="mt-2" onClick={onRetry}>
        Try again
      </Button>
    </Alert>
  );
}

/** Header bell with the real unread count (polled every 60 s; MS §41). */
export function NotificationBell({ href }: { href: string }) {
  const q = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => api<{ count: number }>('/notifications/unread-count'),
    refetchInterval: 60_000,
  });
  const count = q.data?.count ?? 0;
  return (
    <Link
      href={href}
      className="relative inline-flex size-11 items-center justify-center rounded-control text-fg-secondary hover:bg-surface-muted"
      aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
    >
      <Bell className="size-5" aria-hidden />
      {count > 0 && (
        <span className="absolute right-1 top-1 min-w-4 rounded-full bg-danger-fill px-1 text-center text-[10px] font-bold leading-4 text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

export function NotificationsScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useQuery({
    queryKey: ['notifications', 'list', unreadOnly],
    queryFn: () =>
      api<NotificationDto[]>(`/notifications?limit=50${unreadOnly ? '&unreadOnly=true' : ''}`),
  });
  const prefs = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: () => api<NotificationPreferencesDto>('/notification-preferences'),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const read = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const readAll = useMutation({
    mutationFn: () => api('/notifications/read-all', { method: 'POST' }),
    onSuccess: refresh,
  });
  const setPref = useMutation({
    mutationFn: (p: { type: string; inApp?: boolean; email?: boolean }) =>
      api('/notification-preferences', { method: 'PATCH', body: { preferences: [p] } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notification-preferences'] }),
    onError: (e) => toast(errText(e, 'Could not save the preference.'), 'danger'),
  });

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Notifications</h1>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-fg-secondary">
            <Switch checked={unreadOnly} onCheckedChange={setUnreadOnly} label="Show unread only" />
            Unread only
          </label>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => readAll.mutate()}
            loading={readAll.isPending}
          >
            Mark all read
          </Button>
        </div>
      </div>
      {list.isLoading && (
        <div aria-busy="true" aria-live="polite">
          <span className="sr-only">Loading notifications…</span>
          <Skeleton className="h-32" />
        </div>
      )}
      {list.error && (
        <RetryAlert message="Could not load notifications." onRetry={() => void list.refetch()} />
      )}
      {list.data?.length === 0 && (
        <EmptyState
          title="No notifications"
          description="Updates about your campaigns, applications and support requests appear here."
        />
      )}
      <ul className="flex flex-col gap-2">
        {list.data?.map((n) => {
          const link = notificationLink(n);
          return (
            <li key={n.id}>
              <Card className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium text-fg">
                    {!n.readAt && (
                      <>
                        <span className="size-2 rounded-full bg-primary" aria-hidden />
                        <span className="sr-only">Unread: </span>
                      </>
                    )}
                    {n.title}
                  </p>
                  <p className="mt-1 text-sm text-fg-secondary">{n.body}</p>
                  <p className="mt-1 text-xs text-fg-muted">{when(n.createdAt)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {link && (
                    <Link
                      href={link.href}
                      onClick={() => {
                        if (!n.readAt) read.mutate(n.id);
                      }}
                      className="inline-flex min-h-11 items-center rounded-control px-3 text-sm font-semibold text-primary-ink underline-offset-4 hover:underline"
                    >
                      {link.label}
                      <span className="sr-only">: {n.title}</span>
                    </Link>
                  )}
                  {!n.readAt && (
                    <Button variant="ghost" size="sm" onClick={() => read.mutate(n.id)}>
                      Mark read
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => remove.mutate(n.id)}
                    aria-label={`Delete notification: ${n.title}`}
                  >
                    Delete
                  </Button>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      <Card className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-fg">Preferences</h2>
        <p className="text-sm text-fg-secondary">
          Choose how you hear about each kind of update. SMS is not available yet.
        </p>
        {prefs.isLoading && (
          <div aria-busy="true">
            <span className="sr-only">Loading preferences…</span>
            <Skeleton className="h-24" />
          </div>
        )}
        {prefs.error && (
          <RetryAlert
            message="Could not load your notification preferences."
            onRetry={() => void prefs.refetch()}
          />
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Notification preferences</caption>
            <thead className="text-fg-secondary">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Type
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  In app
                </th>
                <th scope="col" className="py-2 font-medium">
                  Email
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(prefs.data?.preferences ?? [])
                .filter((p) => (NOTIFICATION_TYPES as readonly string[]).includes(p.type))
                .map((p) => {
                  // Gated types (criterion 21) are shown but cannot be switched on or off.
                  const gated = p.available === false;
                  return (
                    <tr key={p.type} data-gated={gated || undefined}>
                      <td className="py-2 pr-4 text-fg">
                        {human(p.type)}
                        {gated && (
                          <Badge className="ml-2 border border-line" tone="neutral">
                            Not available yet
                          </Badge>
                        )}
                      </td>
                      <td className="py-2 pr-4">
                        <Switch
                          checked={gated ? false : p.inApp}
                          disabled={gated}
                          label={`${human(p.type)} in app${gated ? ' (not available yet)' : ''}`}
                          onCheckedChange={(v) => setPref.mutate({ type: p.type, inApp: v })}
                        />
                      </td>
                      <td className="py-2">
                        <Switch
                          checked={gated ? false : p.email}
                          disabled={gated}
                          label={`${human(p.type)} by email${gated ? ' (not available yet)' : ''}`}
                          onCheckedChange={(v) => setPref.mutate({ type: p.type, email: v })}
                        />
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

const statusTone = (s: string) =>
  (s === 'RESOLVED' || s === 'CLOSED' ? 'success' : s === 'ESCALATED' ? 'warning' : 'info') as
    'success' | 'warning' | 'info';

export function SupportScreen({ basePath }: { basePath: string }) {
  const params = useSearchParams();
  const ticketId = params.get('ticket');
  return ticketId ? (
    <TicketThread id={ticketId} basePath={basePath} />
  ) : (
    <TicketList basePath={basePath} />
  );
}

function TicketList({ basePath }: { basePath: string }) {
  const qc = useQueryClient();
  const router = useRouter();
  const tickets = useQuery({
    queryKey: ['tickets'],
    queryFn: () => api<TicketDto[]>('/support/tickets?limit=50'),
  });
  const [form, setForm] = useState({ category: 'OTHER', subject: '', body: '' });
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () =>
      api<TicketDto>('/support/tickets', {
        method: 'POST',
        body: form,
        headers: { 'Idempotency-Key': idempotencyKey() },
      }),
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: ['tickets'] });
      router.push(`${basePath}?ticket=${t.id}`);
    },
    onError: (e) => setError(errText(e, 'Could not create the request.')),
  });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Support</h1>
      <Card>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            create.mutate();
          }}
        >
          <h2 className="text-lg font-semibold text-fg">New request</h2>
          {error && <Alert tone="danger">{error}</Alert>}
          <Field id="t-category" label="Category">
            {(p) => (
              <Select
                {...p}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {TICKET_CATEGORIES.filter((c) => c !== 'REPORT_CAMPAIGN').map((c) => (
                  <option key={c} value={c}>
                    {human(c)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id="t-subject" label="Subject">
            {(p) => (
              <Input
                {...p}
                required
                minLength={3}
                maxLength={160}
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
            )}
          </Field>
          <Field id="t-body" label="How can we help?">
            {(p) => (
              <Textarea
                {...p}
                required
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
              />
            )}
          </Field>
          <Button type="submit" className="self-start" loading={create.isPending}>
            Send request
          </Button>
        </form>
      </Card>
      <section aria-labelledby="my-tickets">
        <h2 id="my-tickets" className="mb-3 text-lg font-semibold text-fg">
          Your requests
        </h2>
        {tickets.isLoading && (
          <div aria-busy="true">
            <span className="sr-only">Loading your requests…</span>
            <Skeleton className="h-24" />
          </div>
        )}
        {tickets.error && (
          <RetryAlert
            message="Could not load your support requests."
            onRetry={() => void tickets.refetch()}
          />
        )}
        {tickets.data?.length === 0 && <EmptyState title="No support requests yet" />}
        <ul className="flex flex-col gap-2">
          {tickets.data?.map((t) => (
            <li key={t.id}>
              <Link
                href={`${basePath}?ticket=${t.id}`}
                className="block rounded-card border border-line bg-surface p-4 hover:border-primary"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-fg">{t.subject}</span>
                  <Badge tone={statusTone(t.status)}>{human(t.status)}</Badge>
                </span>
                <span className="mt-1 block text-xs text-fg-muted">
                  {human(t.category)} · updated {when(t.updatedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function TicketThread({ id, basePath }: { id: string; basePath: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const t = useQuery({
    queryKey: ['ticket', id],
    queryFn: () => api<TicketDetailDto>(`/support/tickets/${id}`),
  });
  const [body, setBody] = useState('');
  const reply = useMutation({
    mutationFn: () => api(`/support/tickets/${id}/messages`, { method: 'POST', body: { body } }),
    onSuccess: () => {
      setBody('');
      void qc.invalidateQueries({ queryKey: ['ticket', id] });
    },
    onError: (e) => toast(errText(e, 'Could not send the reply.'), 'danger'),
  });
  const close = useMutation({
    mutationFn: () => api(`/support/tickets/${id}/close`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ticket', id] }),
  });
  if (t.isLoading) {
    return (
      <div aria-busy="true">
        <span className="sr-only">Loading the request…</span>
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (t.error || !t.data) {
    const missing = t.error instanceof ApiError && t.error.status === 404;
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <Link href={basePath} className="text-sm text-primary-ink underline">
          Back to support
        </Link>
        {missing || !t.error ? (
          <Alert tone="danger">This request could not be found.</Alert>
        ) : (
          <RetryAlert message="Could not load this request." onRetry={() => void t.refetch()} />
        )}
      </div>
    );
  }
  const closed = t.data.status === 'CLOSED';
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link href={basePath} className="text-sm text-primary-ink underline">
        Back to support
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-fg">{t.data.subject}</h1>
        <Badge tone={statusTone(t.data.status)}>{human(t.data.status)}</Badge>
      </div>
      <ol className="flex flex-col gap-3" aria-label="Conversation">
        {t.data.messages.map((m) => (
          <li key={m.id}>
            <Card className={m.authorRole === 'staff' ? 'border-primary p-4' : 'p-4'}>
              <p className="text-xs font-semibold text-fg-muted">
                {m.authorRole === 'staff' ? 'Support team' : 'You'} · {when(m.createdAt)}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{m.body}</p>
            </Card>
          </li>
        ))}
      </ol>
      {!closed && (
        <Card>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              reply.mutate();
            }}
          >
            <Field id="reply" label="Reply">
              {(p) => (
                <Textarea {...p} required value={body} onChange={(e) => setBody(e.target.value)} />
              )}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={reply.isPending}>
                Send reply
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => close.mutate()}
                loading={close.isPending}
              >
                Close request
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}

export function ReferralsScreen() {
  const toast = useToast();
  const r = useQuery({
    queryKey: ['referrals'],
    queryFn: () =>
      api<{
        code: string;
        shareLink: string;
        attributedCount: number;
        rewards: { status: string };
      }>('/referrals/me'),
  });
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Referrals</h1>
      {r.isLoading && (
        <div aria-busy="true">
          <span className="sr-only">Loading your referral link…</span>
          <Skeleton className="h-32" />
        </div>
      )}
      {r.error && (
        <RetryAlert message="Could not load your referral link." onRetry={() => void r.refetch()} />
      )}
      {r.data && (
        <Card className="flex flex-col gap-4">
          <p className="text-sm text-fg-secondary">
            Share your link. A sign-up is attributed to you when the person creates an account with
            it, then verifies their email and logs in on the same browser within{' '}
            {REFERRAL_CLAIM_WINDOW_DAYS} days. A creator who signed up without the link can enter
            your code on their own Referrals page within {REFERRAL_CLAIM_WINDOW_DAYS} days of
            creating their account.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input readOnly value={r.data.shareLink} aria-label="Your referral link" />
            <Button
              variant="secondary"
              onClick={() =>
                navigator.clipboard?.writeText(r.data!.shareLink).then(
                  () => toast('Link copied', 'success'),
                  () => toast('Copy failed', 'danger'),
                )
              }
            >
              Copy link
            </Button>
          </div>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-fg-muted">Your code</dt>
              <dd className="font-mono font-semibold text-fg">{r.data.code}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">Sign-ups attributed</dt>
              <dd className="tabular font-semibold text-fg">{r.data.attributedCount}</dd>
            </div>
          </dl>
          <Alert tone="info">
            Referral rewards are not available yet. Attribution is recorded so it can be honoured if
            a rewards programme launches with approved terms.
          </Alert>
        </Card>
      )}
      <ReferralClaimCard />
    </div>
  );
}

/** "Have a referral code?": manual POST /referrals/claim (R-3); shows the API's refusal. */
function ReferralClaimCard() {
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [done, setDone] = useState<string | null>(null);
  const claim = useMutation({
    mutationFn: (c: string) =>
      api<{ code: string; replayed: boolean }>('/referrals/claim', {
        method: 'POST',
        body: { code: c },
      }),
    onSuccess: (res) => {
      clearStoredReferral();
      setCode('');
      setDone(
        res.replayed
          ? `Referral code ${res.code} was already recorded for your account.`
          : `Referral code ${res.code} applied.`,
      );
    },
    onError: (e) => setFieldError(claimErrorText(e)),
  });
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-fg">Have a referral code?</h2>
      <p className="text-sm text-fg-secondary">
        If someone referred you, enter their code within {REFERRAL_CLAIM_WINDOW_DAYS} days of
        creating your account. Each account can be referred once, and your email must be verified.
      </p>
      {done && <Alert tone="success">{done}</Alert>}
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setDone(null);
          const valid = normaliseReferralCode(code);
          if (!valid) {
            setFieldError('Enter a referral code of 6 to 20 letters or numbers.');
            return;
          }
          setFieldError(undefined);
          claim.mutate(valid);
        }}
      >
        <Field id="referral-claim-code" label="Referral code" error={fieldError}>
          {(p) => (
            <Input
              {...p}
              className="h-11 font-mono uppercase"
              autoComplete="off"
              spellCheck={false}
              maxLength={20}
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setFieldError(undefined);
              }}
            />
          )}
        </Field>
        <Button
          type="submit"
          variant="secondary"
          className="min-h-11 self-start"
          loading={claim.isPending}
        >
          Apply code
        </Button>
      </form>
    </Card>
  );
}

/**
 * Staff ticket view. P-1 (D-036): `requester.email` is masked by the API for support staff
 * (for example "a***@example.com", with `emailMasked: true`) and is shown exactly as given.
 */
interface StaffPerson {
  id: string;
  displayName: string | null;
  email?: string | null;
  emailMasked?: boolean;
}
interface AdminTicketRow extends TicketDto {
  requester?: StaffPerson | null;
}
interface AdminTicket extends TicketDetailDto {
  requester?: StaffPerson | null;
  messages: (TicketDetailDto['messages'][number] & { isInternal?: boolean })[];
}

/** P-1 (D-036): reading the queue and working tickets are separate platform permissions. */
const SUPPORT_READ = 'admin:support:read';
const SUPPORT_WORK = 'admin:support:tickets';

/** Staff status changes need a reason (MS §38, D-035); replies and notes do not. */
interface StaffAction {
  status: StaffTicketStatus;
}

const actionText = (a: StaffAction) => ({
  title: `Mark this ticket ${human(a.status).toLowerCase()}?`,
  description:
    'The requester is notified of the new status. Your reason is recorded in the audit log and is not shown to the requester.',
  confirm: `Mark ${human(a.status).toLowerCase()}`,
  done: `Ticket marked ${human(a.status).toLowerCase()}.`,
});

function NoSupportAccess() {
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-bold tracking-tight text-fg">Support queue</h1>
      <Alert tone="danger">
        You do not have access to the support queue. It is open to support agents, risk reviewers
        and super admins.
      </Alert>
    </div>
  );
}

function Requester({ person }: { person: StaffPerson | null | undefined }) {
  if (!person) return <p className="text-sm text-fg-secondary">Requester: not available</p>;
  return (
    <p className="text-sm break-words text-fg-secondary" data-testid="ticket-requester">
      Requester: <span className="font-medium text-fg">{person.displayName ?? 'Unnamed user'}</span>
      {person.email && (
        <>
          {' · '}
          <span className="font-mono" data-testid="ticket-requester-email">
            {person.email}
          </span>
          {person.emailMasked && <span> (email partly hidden)</span>}
        </>
      )}
    </p>
  );
}

export function AdminSupportScreen() {
  const org = useActiveOrg();
  if (org.loading) {
    return (
      <div aria-busy="true">
        <span className="sr-only">Loading the support queue…</span>
        <Skeleton className="h-48" />
      </div>
    );
  }
  const canWork = org.hasPlatform(SUPPORT_WORK);
  const canRead = org.hasPlatform(SUPPORT_READ) || canWork;
  if (!canRead) return <NoSupportAccess />;
  return <SupportQueue canWork={canWork} />;
}

function SupportQueue({ canWork }: { canWork: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const params = useSearchParams();
  const [status, setStatus] = useState('');
  // ?ticket=<id> opens one ticket directly (the queue lists the oldest 50 only).
  const [selected, setSelected] = useState<string | null>(() => {
    const t = params.get('ticket');
    return t && UUID_RE.test(t) ? t : null;
  });
  const queue = useQuery({
    queryKey: ['admin-tickets', status],
    queryFn: () =>
      api<AdminTicketRow[]>(
        `/admin/support/tickets?limit=50${status ? `&status=${encodeURIComponent(status)}` : ''}`,
      ),
  });
  const detail = useQuery({
    queryKey: ['admin-ticket', selected],
    queryFn: () => api<AdminTicket>(`/admin/support/tickets/${encodeURIComponent(selected!)}`),
    enabled: !!selected,
  });
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-tickets'] });
    void qc.invalidateQueries({ queryKey: ['admin-ticket', selected] });
  };
  const send = useMutation({
    mutationFn: () =>
      api(`/admin/support/tickets/${selected}/messages`, {
        method: 'POST',
        body: { body, isInternal: internal },
      }),
    onSuccess: () => {
      setBody('');
      refresh();
    },
    onError: (e) => toast(errText(e, 'Could not send.'), 'danger'),
  });
  const [action, setAction] = useState<StaffAction | null>(null);
  const [reason, setReason] = useState('');
  const [reasonErr, setReasonErr] = useState<string | undefined>();
  const openAction = (a: StaffAction) => {
    setReason('');
    setReasonErr(undefined);
    setAction(a);
  };
  const act = useMutation({
    mutationFn: (v: { action: StaffAction; reason: string }) =>
      api(`/admin/support/tickets/${selected}/status`, {
        method: 'POST',
        body: {
          status: v.action.status,
          expectedVersion: detail.data!.version,
          reason: v.reason,
        },
      }),
    onSuccess: (_d, v) => {
      setAction(null);
      toast(actionText(v.action).done, 'success');
      refresh();
    },
    onError: (e) => {
      const r = apiReasonError(e);
      if (r) {
        // Keep the dialog open with the API's message on the reason field.
        setReasonErr(r);
        return;
      }
      setAction(null);
      toast(errText(e, 'Could not save the change.'), 'danger');
    },
  });
  const confirmAction = () => {
    if (!action) return;
    const invalid = reasonError(reason);
    setReasonErr(invalid);
    if (!invalid) act.mutate({ action, reason: reason.trim() });
  };
  const nextStatuses = detail.data
    ? STAFF_TICKET_STATUSES.filter((s) => canTransitionTicket(detail.data!.status, s))
    : [];
  const actionCopy = action ? actionText(action) : null;
  if (
    queue.error instanceof ApiError &&
    (queue.error.status === 403 || queue.error.status === 401)
  ) {
    return <NoSupportAccess />;
  }
  const closed = detail.data?.status === 'CLOSED';
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <section aria-labelledby="queue-title" className="flex flex-col gap-3">
        <h1 id="queue-title" className="text-2xl font-bold tracking-tight text-fg">
          Support queue
        </h1>
        {!canWork && (
          <Alert tone="info">
            <span data-testid="support-read-only">
              Read only: your role can read tickets but cannot reply, add notes or change their
              status. Support agents handle tickets.
            </span>
          </Alert>
        )}
        <Field id="q-status" label="Status">
          {(p) => (
            <Select {...p} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              {['OPEN', ...STAFF_TICKET_STATUSES].map((s) => (
                <option key={s} value={s}>
                  {human(s)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {queue.isLoading && (
          <div aria-busy="true">
            <span className="sr-only">Loading the support queue…</span>
            <Skeleton className="h-32" />
          </div>
        )}
        {queue.error && (
          <RetryAlert
            message="Could not load the support queue."
            onRetry={() => void queue.refetch()}
          />
        )}
        {queue.data?.length === 0 && <EmptyState title="Queue is empty" />}
        <ul className="flex flex-col gap-2">
          {queue.data?.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => setSelected(t.id)}
                aria-pressed={selected === t.id}
                className="w-full rounded-card border border-line bg-surface p-3 text-left hover:border-primary aria-pressed:border-primary"
              >
                <span className="block font-medium text-fg">{t.subject}</span>
                <span className="text-xs text-fg-muted">
                  {human(t.category)} · {human(t.status)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Ticket detail">
        {!selected && <EmptyState title="Select a ticket" />}
        {selected && detail.isLoading && (
          <div aria-busy="true">
            <span className="sr-only">Loading the ticket…</span>
            <Skeleton className="h-48" />
          </div>
        )}
        {selected && detail.error && (
          <RetryAlert message="Could not load this ticket." onRetry={() => void detail.refetch()} />
        )}
        {detail.data && (
          <div className="flex flex-col gap-3">
            <h2 className="text-xl font-semibold text-fg">{detail.data.subject}</h2>
            <p className="text-sm text-fg-secondary">Status: {human(detail.data.status)}</p>
            <Requester person={detail.data.requester} />
            {canWork &&
              (nextStatuses.length > 0 ? (
                <div role="group" aria-label="Change status" className="flex flex-wrap gap-2">
                  {nextStatuses.map((s) => (
                    <Button
                      key={s}
                      size="sm"
                      variant="secondary"
                      onClick={() => openAction({ status: s })}
                    >
                      Mark {human(s).toLowerCase()}
                    </Button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-fg-secondary">
                  A closed ticket cannot change status. The requester can open a new request.
                </p>
              ))}
            <ol className="flex flex-col gap-2" aria-label="Conversation">
              {detail.data.messages.map((m) => (
                <li key={m.id}>
                  <Card className="p-3">
                    <p className="text-xs font-semibold text-fg-muted">
                      {m.authorRole === 'staff' ? 'Staff' : 'Requester'}
                      {m.isInternal ? ' · internal note (not visible to the requester)' : ''} ·{' '}
                      {when(m.createdAt)}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-fg">{m.body}</p>
                  </Card>
                </li>
              ))}
            </ol>
            {canWork && !closed && (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  send.mutate();
                }}
              >
                <Field id="staff-msg" label={internal ? 'Internal note' : 'Reply to requester'}>
                  {(p) => (
                    <Textarea
                      {...p}
                      required
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                    />
                  )}
                </Field>
                <label className="flex items-center gap-2 text-sm text-fg">
                  <Switch checked={internal} onCheckedChange={setInternal} label="Internal note" />{' '}
                  Internal note
                </label>
                <Button type="submit" className="self-start" loading={send.isPending}>
                  {internal ? 'Add note' : 'Send reply'}
                </Button>
              </form>
            )}
          </div>
        )}
      </section>
      {canWork && (
        <Dialog
          open={!!action}
          onClose={() => setAction(null)}
          title={actionCopy?.title ?? ''}
          description={actionCopy?.description}
          footer={
            <>
              <Button variant="secondary" className="min-h-11" onClick={() => setAction(null)}>
                Cancel
              </Button>
              <Button className="min-h-11" loading={act.isPending} onClick={confirmAction}>
                {actionCopy?.confirm ?? 'Confirm'}
              </Button>
            </>
          }
        >
          <ReasonField
            id="ticket-action-reason"
            value={reason}
            onChange={setReason}
            error={reasonErr}
          />
        </Dialog>
      )}
    </div>
  );
}
