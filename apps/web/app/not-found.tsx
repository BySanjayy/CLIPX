import Link from 'next/link';
import { Button, Logo } from '@clipx/ui';

export default function NotFound() {
  return (
    <main
      id="main"
      data-theme="light"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center"
    >
      <Logo />
      <h1 className="text-2xl font-bold text-fg">Page not found</h1>
      <p className="text-fg-secondary">The page you are looking for does not exist or has moved.</p>
      <Button asChild>
        <Link href="/">Go home</Link>
      </Button>
    </main>
  );
}
