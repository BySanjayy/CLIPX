'use client';

import { cn } from '@clipx/ui';

/** Segmented status filter: buttons with aria-pressed inside a labelled group. */
export function StatusFilter<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-11 min-w-11 rounded-control border px-3 text-sm font-medium',
            value === o.value
              ? 'border-primary-ink bg-surface-muted text-fg'
              : 'border-line-control text-fg-secondary hover:bg-surface-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
