import type { Request } from 'express';
import type { Tx } from '@clipx/database';

/** Documents a user can accept (MS §12 step 1, MS §15 step 8). */
export type LegalDocumentKey =
  | 'terms'
  | 'privacy'
  | 'creator_agreement'
  | 'brand_agreement'
  | 'campaign_policy'
  | 'content_rights'
  | 'commercial_terms';

/** Recorded until legal text is published; production must not launch with it (D-030). */
export const UNPUBLISHED_VERSION = 'unpublished-draft';
const VERSIONS_SETTING = 'legal.document_versions';

/** Current version of each document, from the newest `legal.document_versions` setting row. */
export async function currentDocumentVersions(tx: Tx): Promise<Record<string, string>> {
  const row = await tx.platformSetting.findFirst({
    where: { key: VERSIONS_SETTING },
    orderBy: { version: 'desc' },
  });
  const value = row?.value;
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, string>)
    : {};
}

/** Append acceptance records (append-only table) for the given documents. */
export async function recordAcceptances(
  tx: Tx,
  req: Request,
  userId: string,
  documents: LegalDocumentKey[],
  context: string,
  scope: { organizationId?: string; campaignId?: string } = {},
): Promise<void> {
  const versions = await currentDocumentVersions(tx);
  await tx.legalAcceptance.createMany({
    data: documents.map((documentKey) => ({
      userId,
      documentKey,
      documentVersion: versions[documentKey] ?? UNPUBLISHED_VERSION,
      context,
      organizationId: scope.organizationId ?? null,
      campaignId: scope.campaignId ?? null,
      ipAddress: req.ip?.slice(0, 64) ?? null,
      userAgent: req.get('user-agent')?.slice(0, 400) ?? null,
    })),
  });
}
