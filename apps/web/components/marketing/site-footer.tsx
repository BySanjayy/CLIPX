import Link from 'next/link';
import { Container, Logo } from '@clipx/ui';
import { BRAND } from '@clipx/config/brand';

const COLUMNS = [
  {
    title: 'Product',
    links: [
      ['Discover', '/discover'],
      ['How it works', '/how-it-works'],
      ['Pricing', '/pricing'],
    ],
  },
  {
    title: 'For you',
    links: [
      ['Creators', '/creators'],
      ['Brands', '/brands'],
      ['Agencies', '/agencies'],
    ],
  },
  {
    title: 'Company',
    links: [
      ['About', '/about'],
      ['Help', '/help'],
      ['Contact', '/contact'],
      ['Brand kit', '/brand-kit'],
    ],
  },
  {
    title: 'Legal',
    links: [
      ['Terms', '/legal/terms'],
      ['Privacy', '/legal/privacy'],
      ['Creator agreement', '/legal/creator-agreement'],
      ['Community guidelines', '/legal/community-guidelines'],
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface">
      <Container className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-5">
        <div className="flex flex-col gap-3">
          <Logo />
          <p className="text-sm text-fg-secondary">
            A {BRAND.parentCompany} company. Amounts in INR.
          </p>
        </div>
        {COLUMNS.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <h2 className="mb-3 text-sm font-semibold text-fg">{col.title}</h2>
            <ul className="flex flex-col">
              {col.links.map(([label, href]) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="inline-flex min-h-11 min-w-11 items-center text-sm text-fg-secondary hover:text-fg"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </Container>
      <Container className="border-t border-line py-6 text-xs text-fg-muted">
        &copy; {new Date().getFullYear()} {BRAND.parentCompany}. {BRAND.name} is in development;
        real-money payments are not enabled.
      </Container>
    </footer>
  );
}
