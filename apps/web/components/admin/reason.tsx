'use client';

import { ADMIN_REASON_MAX } from '@clipx/contracts';
import { Field, Textarea } from '@clipx/ui';
import { ApiError } from '@/lib/api';

/**
 * MS §38 / D-035: every administrative change records a reason in the audit log. The API
 * trims it and refuses an empty or whitespace-only one (400 VALIDATION_FAILED,
 * error.details.fields.reason); the same rule is checked here before sending.
 */
export function reasonError(value: string): string | undefined {
  const t = value.trim();
  if (!t) return 'Enter a reason';
  if (t.length > ADMIN_REASON_MAX) return `Keep the reason under ${ADMIN_REASON_MAX} characters`;
  return undefined;
}

/** The API's message for the reason field, when it refused the reason. */
export const apiReasonError = (e: unknown): string | undefined =>
  e instanceof ApiError ? e.fields.reason : undefined;

export function ReasonField({
  id,
  label = 'Reason',
  hint = 'Required. Recorded in the audit log.',
  value,
  onChange,
  error,
}: {
  id: string;
  label?: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      {(p) => (
        <Textarea
          {...p}
          required
          maxLength={ADMIN_REASON_MAX}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}
