import Link from 'next/link';
import { Button, Card, Container, cn } from '@clipx/ui';
import type { LucideIcon } from 'lucide-react';

export function PageHero({
  eyebrow,
  title,
  lead,
  primary,
  secondary,
  className,
}: {
  eyebrow?: string;
  title: string;
  lead: string;
  primary?: { href: string; label: string };
  secondary?: { href: string; label: string };
  className?: string;
}) {
  return (
    <section className={cn('border-b border-line bg-surface', className)}>
      <Container className="flex flex-col gap-6 py-16 sm:py-20 lg:py-24">
        {eyebrow && (
          <p className="text-sm font-semibold uppercase tracking-wide text-primary-ink">
            {eyebrow}
          </p>
        )}
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-fg sm:text-5xl lg:text-6xl">
          {title}
        </h1>
        <p className="max-w-2xl text-lg text-fg-secondary">{lead}</p>
        {(primary || secondary) && (
          <div className="flex flex-wrap gap-3">
            {primary && (
              <Button asChild size="lg">
                <Link href={primary.href}>{primary.label}</Link>
              </Button>
            )}
            {secondary && (
              <Button asChild size="lg" variant="secondary">
                <Link href={secondary.href}>{secondary.label}</Link>
              </Button>
            )}
          </div>
        )}
      </Container>
    </section>
  );
}

export interface Feature {
  icon: LucideIcon;
  title: string;
  body: string;
}

export function FeatureGrid({
  title,
  intro,
  features,
}: {
  title: string;
  intro?: string;
  features: Feature[];
}) {
  return (
    <section>
      <Container className="py-16">
        <h2 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">{title}</h2>
        {intro && <p className="mt-3 max-w-2xl text-fg-secondary">{intro}</p>}
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <Card key={f.title} className="flex flex-col gap-3">
              <f.icon className="size-6 text-primary-ink" aria-hidden />
              <h3 className="text-base font-semibold text-fg">{f.title}</h3>
              <p className="text-sm text-fg-secondary">{f.body}</p>
            </Card>
          ))}
        </div>
      </Container>
    </section>
  );
}

export function Steps({
  title,
  steps,
}: {
  title: string;
  steps: { title: string; body: string }[];
}) {
  return (
    <section className="bg-surface">
      <Container className="py-16">
        <h2 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">{title}</h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title} className="flex flex-col gap-2">
              <span
                className="flex size-9 items-center justify-center rounded-full bg-primary-light text-sm font-bold text-primary-ink"
                aria-hidden
              >
                {i + 1}
              </span>
              <h3 className="font-semibold text-fg">{s.title}</h3>
              <p className="text-sm text-fg-secondary">{s.body}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

export function CtaBand({
  title,
  body,
  href,
  label,
}: {
  title: string;
  body: string;
  href: string;
  label: string;
}) {
  return (
    <section>
      <Container className="py-16">
        <div className="flex flex-col items-start gap-5 rounded-card-lg bg-forest px-6 py-10 text-white sm:px-10 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
            <p className="mt-2 max-w-xl text-white/80">{body}</p>
          </div>
          <Button asChild size="lg" className="bg-white text-forest hover:bg-primary-light">
            <Link href={href}>{label}</Link>
          </Button>
        </div>
      </Container>
    </section>
  );
}

/** Honest placeholder for content that needs real data or approved copy (MS §10, §52). */
export function PendingContent({ title, reason }: { title: string; reason: string }) {
  return (
    <section>
      <Container className="py-16">
        <div className="rounded-card border border-dashed border-line-control bg-surface p-8">
          <h2 className="text-xl font-semibold text-fg">{title}</h2>
          <p className="mt-2 text-sm text-fg-secondary">{reason}</p>
        </div>
      </Container>
    </section>
  );
}
