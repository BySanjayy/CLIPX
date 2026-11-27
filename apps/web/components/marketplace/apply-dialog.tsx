'use client';

import { useId, useRef, useState } from 'react';
import { ENABLED_PLATFORMS, type ApplicationDto, type Platform } from '@clipx/contracts';
import { Alert, Button, Dialog, Field, Select, Textarea, useToast } from '@clipx/ui';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import { PLATFORM_LABEL } from './format';
import { JoinProblem } from './join-errors';

interface Props {
  open: boolean;
  onClose: () => void;
  campaign: { id: string; title: string; platforms: Platform[]; applicationQuestions: string[] };
  sandboxAvailable?: boolean;
  onApplied: (application: ApplicationDto) => void;
}

const MAX_LINKS = 10;

function parseLinks(text: string): { links: string[]; error: string | null } {
  const links = text
    .split(/\s+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (links.length > MAX_LINKS) return { links, error: `Add at most ${MAX_LINKS} links.` };
  for (const l of links) {
    try {
      const u = new URL(l);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
    } catch {
      return { links, error: `"${l.slice(0, 60)}" is not a valid http or https link.` };
    }
  }
  return { links, error: null };
}

/**
 * MS §17 application (STATE_MACHINES A1): message, portfolio links, relevant platform,
 * experience and one answer per campaign question. Sent with an Idempotency-Key, reused
 * when the same unchanged form is retried (MS §39).
 */
export function ApplyDialog({ open, onClose, campaign, sandboxAvailable, onApplied }: Props) {
  const toast = useToast();
  const formId = useId();
  const [message, setMessage] = useState('');
  const [links, setLinks] = useState('');
  const [platform, setPlatform] = useState<Platform | ''>('');
  const [experience, setExperience] = useState('');
  const [answers, setAnswers] = useState<string[]>(() =>
    campaign.applicationQuestions.map(() => ''),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  const edited = () => {
    key.current = null;
  };
  const platforms = campaign.platforms.filter((p) =>
    (ENABLED_PLATFORMS as readonly string[]).includes(p),
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (message.trim().length < 10) next.message = 'Write at least 10 characters.';
    const parsed = parseLinks(links);
    if (parsed.error) next.portfolioUrls = parsed.error;
    campaign.applicationQuestions.forEach((_, i) => {
      if (!answers[i]?.trim()) next[`answers.${i}`] = 'Answer this question.';
    });
    setErrors(next);
    setProblem(null);
    if (Object.keys(next).length) return;
    key.current ??= idempotencyKey();
    setBusy(true);
    try {
      const created = await api<ApplicationDto>(`/campaigns/${campaign.id}/applications`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: {
          message: message.trim(),
          portfolioUrls: parsed.links,
          ...(platform ? { relevantPlatform: platform } : {}),
          ...(experience.trim() ? { experience: experience.trim() } : {}),
          answers: answers.map((a) => a.trim()),
        },
      });
      key.current = null;
      toast('Application sent. The brand will review it.', 'success');
      onApplied(created);
    } catch (err) {
      if (err instanceof ApiError) {
        if (Object.keys(err.fields).length) {
          const mapped: Record<string, string> = {};
          for (const [k, v] of Object.entries(err.fields)) {
            mapped[k.startsWith('portfolioUrls') ? 'portfolioUrls' : k] = v;
          }
          setErrors(mapped);
        }
        setProblem({ code: err.code, message: err.message });
        // A validation or eligibility failure is final for this payload: a new key next time.
        if (err.status < 500) key.current = null;
      } else {
        setProblem({ code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Apply to ${campaign.title}`}
      description="The brand reviews every application. You can withdraw it while it is pending."
      footer={
        <>
          <Button variant="ghost" className="h-11" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} className="h-11" loading={busy}>
            Send application
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => void submit(e)}
        onChange={edited}
        className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto pr-1"
      >
        <div aria-live="polite">
          {problem && (
            <JoinProblem
              code={problem.code}
              message={problem.message}
              sandboxAvailable={sandboxAvailable}
              tone="danger"
            />
          )}
        </div>
        <Field
          id={`${formId}-message`}
          label="Why are you a good fit?"
          hint="10 to 2,000 characters."
          error={errors.message}
        >
          {(p) => (
            <Textarea
              {...p}
              value={message}
              maxLength={2000}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
          )}
        </Field>
        <Field
          id={`${formId}-links`}
          label="Portfolio links (optional)"
          hint="Up to 10 links to your channel or past work, one per line."
          error={errors.portfolioUrls}
        >
          {(p) => (
            <Textarea
              {...p}
              value={links}
              rows={3}
              inputMode="url"
              onChange={(e) => setLinks(e.target.value)}
            />
          )}
        </Field>
        <Field
          id={`${formId}-platform`}
          label="Platform you will post on (optional)"
          error={errors.relevantPlatform}
        >
          {(p) => (
            <Select
              {...p}
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Platform | '')}
              className="h-11"
            >
              <option value="">Not specified</option>
              {platforms.map((pl) => (
                <option key={pl} value={pl}>
                  {PLATFORM_LABEL[pl]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          id={`${formId}-experience`}
          label="Relevant experience (optional)"
          hint="Up to 1,000 characters."
          error={errors.experience}
        >
          {(p) => (
            <Textarea
              {...p}
              value={experience}
              maxLength={1000}
              rows={3}
              onChange={(e) => setExperience(e.target.value)}
            />
          )}
        </Field>
        {campaign.applicationQuestions.length > 0 && (
          <fieldset className="flex flex-col gap-4">
            <legend className="mb-1 text-sm font-semibold text-fg">Questions from the brand</legend>
            {campaign.applicationQuestions.map((q, i) => (
              <Field
                key={`${i}-${q}`}
                id={`${formId}-answer-${i}`}
                label={q}
                error={errors[`answers.${i}`] ?? (i === 0 ? errors.answers : undefined)}
              >
                {(p) => (
                  <Textarea
                    {...p}
                    value={answers[i] ?? ''}
                    maxLength={2000}
                    rows={2}
                    required
                    onChange={(e) =>
                      setAnswers((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))
                    }
                  />
                )}
              </Field>
            ))}
          </fieldset>
        )}
        {Object.keys(errors).length > 0 && !problem && (
          <Alert tone="danger">Check the highlighted fields and try again.</Alert>
        )}
      </form>
    </Dialog>
  );
}
