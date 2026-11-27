'use client';

import Link from 'next/link';
import { motion, useReducedMotion } from 'motion/react';
import { Button, Card, Container, PayoutBadge } from '@clipx/ui';
import { formatInr } from '@clipx/utilities/money';

/** Home hero. The sample card is labelled as an illustration, not real data (MS §10). */
export function HomeHero() {
  const reduce = useReducedMotion();
  const rise = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.4, delay },
        };
  return (
    <section className="border-b border-line bg-surface">
      <Container className="grid items-center gap-12 py-16 sm:py-20 lg:grid-cols-2 lg:py-24">
        <div className="flex flex-col gap-6">
          <motion.h1
            {...rise(0)}
            className="text-4xl font-bold tracking-tight text-fg sm:text-5xl lg:text-6xl"
          >
            Get paid for the views your content earns.
          </motion.h1>
          <motion.p {...rise(0.08)} className="max-w-xl text-lg text-fg-secondary">
            Brands fund campaigns. Creators and clippers post content, connect their accounts, and
            earn from verified results, with every rupee tracked.
          </motion.p>
          <motion.div {...rise(0.16)} className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/register/creator">Start earning</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/register/brand">Launch a campaign</Link>
            </Button>
          </motion.div>
        </div>
        <motion.div {...rise(0.24)}>
          <Card className="mx-auto flex max-w-md flex-col gap-4 p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                Example campaign
              </p>
              <PayoutBadge model="cpm" />
            </div>
            <h2 className="text-lg font-semibold text-fg">
              Short clips for a festive product launch
            </h2>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-fg-muted">Rate per 1,000 views</dt>
                <dd className="tabular font-semibold text-fg">
                  {formatInr(5000n, { trimZeroPaise: true })}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Platforms</dt>
                <dd className="font-semibold text-fg">Instagram, YouTube</dd>
              </div>
            </dl>
            <p className="text-xs text-fg-muted">Illustration only. Not a live campaign.</p>
          </Card>
        </motion.div>
      </Container>
    </section>
  );
}
