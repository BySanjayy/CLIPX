/**
 * Validate a post-login `next` target (MS §45: no open redirects). Accepts only a
 * same-origin path. Resolving with the WHATWG URL parser matters: it strips tab and
 * newline characters, so "/\t/evil.example" would otherwise slip past a prefix check
 * and resolve to https://evil.example/.
 */
export function safeNext(next: string | null | undefined, origin: string): string | null {
  if (!next || !next.startsWith('/')) return null;
  // Control characters and backslashes have no place in our own paths.
  // eslint-disable-next-line no-control-regex -- matching control characters is the point here
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return null;
  let url: URL;
  try {
    url = new URL(next, origin);
  } catch {
    return null;
  }
  if (url.origin !== new URL(origin).origin) return null;
  return url.pathname + url.search + url.hash;
}
