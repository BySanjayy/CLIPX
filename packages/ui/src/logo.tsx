import { cn } from './cn';

/**
 * PLACEHOLDER logo (D-017). Original mark: a rounded square with a forward
 * "play/clip" notch. Replace this component (and only this component) when the
 * real brand identity is approved.
 */
export function Logo({
  variant = 'wordmark',
  className,
  label = 'CLIPX',
}: {
  variant?: 'wordmark' | 'mark';
  className?: string;
  label?: string;
}) {
  return (
    <span
      className={cn('inline-flex items-center gap-2 font-bold tracking-tight text-fg', className)}
      data-placeholder-logo
    >
      <svg
        viewBox="0 0 32 32"
        className="size-7 shrink-0"
        role={variant === 'mark' ? 'img' : undefined}
        aria-label={variant === 'mark' ? label : undefined}
        aria-hidden={variant === 'wordmark' || undefined}
      >
        <rect width="32" height="32" rx="8" fill="var(--primary)" />
        <path d="M12 9.5v13l10-6.5-10-6.5Z" fill="var(--on-primary)" />
        <circle cx="24.5" cy="8" r="3" fill="var(--reward-gold)" />
      </svg>
      {variant === 'wordmark' && <span className="text-lg leading-none">{label}</span>}
    </span>
  );
}
