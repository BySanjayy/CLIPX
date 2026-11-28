import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import * as AccordionPrimitive from '@radix-ui/react-accordion';
import { ChevronDown, Inbox } from 'lucide-react';
import { cn } from './cn';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('rounded-card border border-line bg-surface p-5', className)} {...props} />
  );
}

export function Container({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('mx-auto w-full max-w-page px-4 sm:px-6 lg:px-8', className)} {...props} />
  );
}

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'gold';
export function Badge({
  tone = 'neutral',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  const tones: Record<BadgeTone, string> = {
    neutral: 'bg-surface-muted text-fg-secondary',
    success: 'bg-surface-muted text-success',
    warning: 'bg-surface-muted text-warning',
    // --danger on --surface-muted is 4.41:1 light / 4.21:1 dark (below 4.5:1, D-036 R-10), so the
    // danger tone sits on --surface (4.83:1 / 4.59:1) with a danger outline; the 1 px border is
    // taken out of the padding so every tone keeps the same size.
    danger: 'border border-danger bg-surface px-[9px] py-px text-danger',
    info: 'bg-surface-muted text-info',
    gold: 'bg-surface-muted text-fg',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export type PayoutModel = 'cpm' | 'retainer' | 'per_post' | 'pool';
const PAYOUT: Record<PayoutModel, { label: string; swatch: string }> = {
  cpm: { label: 'CPM', swatch: 'bg-payout-cpm' },
  retainer: { label: 'Retainer', swatch: 'bg-payout-retainer' },
  per_post: { label: 'Per post', swatch: 'bg-payout-per-post' },
  pool: { label: 'Reward pool', swatch: 'bg-payout-pool' },
};

/** Colour is a swatch next to readable text, never the only signal (WCAG 1.4.1; DESIGN_SYSTEM payout rule). */
export function PayoutBadge({ model, className }: { model: PayoutModel; className?: string }) {
  const p = PAYOUT[model];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium text-fg',
        className,
      )}
    >
      <span className={cn('size-2 rounded-full', p.swatch)} aria-hidden />
      {p.label}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      data-empty-state=""
      className="flex flex-col items-center justify-center gap-3 rounded-card border border-dashed border-line bg-surface px-6 py-12 text-center"
    >
      <div className="text-fg-muted" aria-hidden>
        {icon ?? <Inbox className="size-8" />}
      </div>
      <h2 className="text-base font-semibold text-fg">{title}</h2>
      {description && <p className="max-w-md text-sm text-fg-secondary">{description}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cn('animate-pulse rounded-control bg-surface-muted', className)} aria-hidden />
  );
}

export const Tabs = TabsPrimitive.Root;
export function TabsList({
  className,
  ...p
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn('inline-flex gap-1 border-b border-line', className)}
      {...p}
    />
  );
}
export function TabsTrigger({
  className,
  ...p
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-fg-secondary data-[state=active]:border-primary data-[state=active]:text-fg',
        className,
      )}
      {...p}
    />
  );
}
export const TabsContent = TabsPrimitive.Content;

export function Accordion(props: React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Root>) {
  return <AccordionPrimitive.Root {...props} />;
}
export function AccordionItem({
  value,
  title,
  children,
}: {
  value: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <AccordionPrimitive.Item value={value} className="border-b border-line">
      <AccordionPrimitive.Header>
        <AccordionPrimitive.Trigger className="group flex w-full items-center justify-between py-4 text-left text-sm font-semibold text-fg">
          {title}
          <ChevronDown
            className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </AccordionPrimitive.Trigger>
      </AccordionPrimitive.Header>
      <AccordionPrimitive.Content className="pb-4 text-sm text-fg-secondary">
        {children}
      </AccordionPrimitive.Content>
    </AccordionPrimitive.Item>
  );
}
