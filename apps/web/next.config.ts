import type { NextConfig } from 'next';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      // Next.js inline bootstrap scripts; tighten with nonces in Phase 4 hardening.
      "script-src 'self' 'unsafe-inline'" +
        (process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@clipx/ui', '@clipx/contracts', '@clipx/config', '@clipx/utilities'],
  // Same-origin API: browser calls /api/v1/*, Next forwards to the Express API.
  // Keeps auth cookies first-party (SameSite) without CORS.
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API}/api/v1/:path*` }];
  },
  async headers() {
    // Pages that carry one-time tokens in the URL never send it on as a Referer.
    const noReferrer = [{ key: 'Referrer-Policy', value: 'no-referrer' }];
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/reset-password', headers: noReferrer },
      { source: '/verify-email', headers: noReferrer },
      { source: '/invite/:token*', headers: noReferrer },
      { source: '/campaign-invitations/:token*', headers: noReferrer },
    ];
  },
};

export default config;
