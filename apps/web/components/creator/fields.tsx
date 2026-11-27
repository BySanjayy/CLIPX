'use client';

import { Checkbox } from '@clipx/ui';

/** Checkbox group with a visible legend (fieldset), two columns from small screens up. */
export function CheckboxGroup({
  legend,
  hint,
  options,
  value,
  onChange,
  error,
  id,
}: {
  legend: string;
  hint?: string;
  options: { value: string; label: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  error?: string;
  id: string;
}) {
  const toggle = (v: string, on: boolean) =>
    onChange(on ? [...new Set([...value, v])] : value.filter((x) => x !== v));
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <fieldset className="flex flex-col gap-1" aria-describedby={describedBy || undefined}>
      <legend className="mb-1 text-sm font-medium text-fg">{legend}</legend>
      {hint && (
        <p id={`${id}-hint`} className="mb-1 text-xs text-fg-muted">
          {hint}
        </p>
      )}
      <div className="grid gap-x-4 sm:grid-cols-2">
        {options.map((o) => (
          <Checkbox
            key={o.value}
            label={o.label}
            checked={value.includes(o.value)}
            onChange={(e) => toggle(o.value, e.target.checked)}
          />
        ))}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** "Hindi, English" <-> ["Hindi", "English"] for short tag lists (2-40 characters each). */
export const splitTags = (s: string) =>
  [
    ...new Set(
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ].slice(0, 10);
export const joinTags = (xs: string[]) => xs.join(', ');

export function tagError(s: string, label: string): string | undefined {
  const tags = s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (tags.length > 10) return `Add at most 10 ${label}.`;
  if (tags.some((t) => t.length < 2 || t.length > 40))
    return `Each entry needs 2 to 40 characters.`;
  return undefined;
}
