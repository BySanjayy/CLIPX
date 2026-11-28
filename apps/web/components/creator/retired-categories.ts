/**
 * R-5 (D-036): stored preference categories that are no longer active. The API keeps them
 * valid when they are sent back unchanged but refuses adding an inactive one, so they are kept
 * unless the creator removes them and cannot be ticked again once removed.
 */
export function retiredCategories(stored: string[], active: { slug: string }[]): string[] {
  const activeSlugs = new Set(active.map((c) => c.slug));
  return stored.filter((s) => !activeSlugs.has(s));
}

/** Readable label for a stored slug the public category list no longer carries. */
export const retiredLabel = (slug: string) =>
  slug.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
