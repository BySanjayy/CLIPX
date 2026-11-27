import type { PlatformRole } from '@clipx/contracts';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      /** Set by `authenticate` when a valid access token + live session is present. */
      auth?: {
        userId: string;
        sessionId: string;
        platformRoles: PlatformRole[];
        emailVerified: boolean;
        /** Last password re-entry on this session (D-019 recent authentication). */
        reauthenticatedAt: Date | null;
        /** 'cookie' requests must pass CSRF checks; 'bearer' requests are exempt. */
        via: 'cookie' | 'bearer';
      };
    }
  }
}

export {};
