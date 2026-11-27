'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from './cn';

/** Native select styled with tokens (keyboard and screen-reader behaviour come from the platform). */
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'h-11 w-full rounded-control border border-line-control bg-surface px-3 text-sm text-fg',
      'disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger',
      className,
    )}
    {...props}
  />
));
Select.displayName = 'Select';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'min-h-24 w-full rounded-control border border-line-control bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-muted',
      'disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export function Checkbox({
  label,
  className,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: React.ReactNode }) {
  return (
    <label className={cn('flex min-h-11 items-start gap-2 text-sm text-fg', className)}>
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" {...props} />
      <span>{label}</span>
    </label>
  );
}

/** Accessible switch (role="switch", aria-checked). */
export function Switch({
  checked,
  onCheckedChange,
  label,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      // 44×44 px hit area (MS §7) around the smaller visual track.
      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        aria-hidden
        className={cn(
          'relative inline-flex h-6 w-11 items-center rounded-full border border-line-control transition-colors',
          checked ? 'bg-primary' : 'bg-surface-muted',
        )}
      >
        <span
          className={cn(
            'inline-block size-4 rounded-full bg-surface shadow transition-transform',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </span>
    </button>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal dialog on the native <dialog> element: showModal() gives Escape to close and an
 * inert background without a third-party dependency. Tab and Shift+Tab wrap inside the
 * dialog (the browser would otherwise move focus to its own toolbar), and focus returns to
 * the element that opened it when it closes (MS §7, acceptance criterion 29).
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const opener = React.useRef<HTMLElement | null>(null);
  const titleId = React.useId();
  const descId = React.useId();
  React.useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      d.showModal();
    }
    if (!open && d.open) d.close();
    if (!open && opener.current) {
      const back = opener.current;
      opener.current = null;
      // The opener may have re-rendered; only refocus it while it is still on the page.
      if (back.isConnected) back.focus();
    }
  }, [open]);
  const trapTab = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.getClientRects().length > 0,
    );
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !ref.current.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !ref.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onKeyDown={trapTab}
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-card-lg border border-line bg-surface p-0 text-fg backdrop:bg-black/50"
    >
      <div className="flex items-start justify-between gap-4 border-b border-line p-5">
        <div>
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          {description && (
            <p id={descId} className="mt-1 text-sm text-fg-secondary">
              {description}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex size-11 items-center justify-center rounded-control text-fg-secondary hover:bg-surface-muted"
          aria-label="Close dialog"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div className="p-5">{children}</div>
      {footer && <div className="flex justify-end gap-2 border-t border-line p-4">{footer}</div>}
    </dialog>
  );
}

// ───── Toasts (aria-live region; no dependency) ─────
type ToastTone = 'info' | 'success' | 'danger';
interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}
const ToastContext = React.createContext<(message: string, tone?: ToastTone) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const push = React.useCallback((message: string, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, tone, message }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 6000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'danger' ? 'alert' : 'status'}
            className={cn(
              'pointer-events-auto w-full max-w-md rounded-control border-l-4 bg-surface px-4 py-3 text-sm text-fg shadow-md',
              t.tone === 'success' && 'border-success',
              t.tone === 'danger' && 'border-danger',
              t.tone === 'info' && 'border-info',
            )}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => React.useContext(ToastContext);

// ───── Navigation helpers ─────
export function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-fg-secondary">
        {items.map((it, i) => (
          <li key={`${it.label}-${i}`} className="flex items-center gap-1">
            {i > 0 && <ChevronRight className="size-3.5" aria-hidden />}
            {it.href && i < items.length - 1 ? (
              <a
                href={it.href}
                className="inline-flex min-h-11 items-center underline-offset-4 hover:text-fg hover:underline"
              >
                {it.label}
              </a>
            ) : (
              <span aria-current={i === items.length - 1 ? 'page' : undefined} className="text-fg">
                {it.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Cursor pagination: Previous/Next (the API is cursor-based, MS §35). */
export function CursorPagination({
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  label = 'Pagination',
}: {
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  label?: string;
}) {
  const cls =
    'inline-flex min-h-11 items-center gap-1 rounded-control border border-line-control px-4 text-sm font-medium text-fg hover:bg-surface-muted disabled:opacity-50';
  const id = React.useId();
  // A disabled control says why (REQ-08.17): screen readers hear the reason with the button.
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-2">
      <button
        type="button"
        className={cls}
        onClick={onPrevious}
        disabled={!hasPrevious}
        aria-describedby={hasPrevious ? undefined : `${id}-first`}
      >
        <ChevronLeft className="size-4" aria-hidden /> Previous
      </button>
      <button
        type="button"
        className={cls}
        onClick={onNext}
        disabled={!hasNext}
        aria-describedby={hasNext ? undefined : `${id}-last`}
      >
        Next <ChevronRight className="size-4" aria-hidden />
      </button>
      <span id={`${id}-first`} className="sr-only">
        This is the first page.
      </span>
      <span id={`${id}-last`} className="sr-only">
        There are no more results.
      </span>
    </nav>
  );
}

// ───── Data display ─────
export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  sortable?: boolean;
  className?: string;
}

/** Table with optional sortable headers (aria-sort) and an empty state. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  sort,
  onSort,
  empty,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  caption: string;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?: (key: string) => void;
  empty?: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-card border border-line">
      <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-surface-muted text-fg-secondary">
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={
                    active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined
                  }
                  className={cn('px-4 py-3 font-medium', c.className)}
                >
                  {c.sortable && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(c.key)}
                      className="font-medium hover:text-fg"
                    >
                      {c.header}
                      {active ? (sort!.dir === 'asc' ? ' ↑' : ' ↓') : ''}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line bg-surface">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-fg-secondary">
                {empty ?? 'Nothing to show yet.'}
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={rowKey(r)}>
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-4 py-3 text-fg', c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function StatTile({
  label,
  value,
  note,
}: {
  label: string;
  /** null = data not available yet (never shown as 0). */
  value: React.ReactNode | null;
  note?: string;
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{label}</p>
      <p className="tabular mt-1 text-2xl font-semibold text-fg">
        {value === null ? (
          <span className="text-base font-medium text-fg-muted">Not available yet</span>
        ) : (
          value
        )}
      </p>
      {note && <p className="mt-1 text-xs text-fg-muted">{note}</p>}
    </div>
  );
}

/** Progress (e.g. builder steps). Uses role="progressbar" with values. */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-2 w-full overflow-hidden rounded-full bg-surface-muted"
    >
      <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Mandatory label next to every simulated amount (D-022). */
export function SimulatedBadge({
  label = 'Simulated — test only, no money moved',
}: {
  label?: string;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-warning px-2 py-0.5 text-xs font-medium text-fg">
      <span aria-hidden className="size-1.5 rounded-full bg-warning" />
      {label}
    </span>
  );
}
