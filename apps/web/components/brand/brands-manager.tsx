'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import type { BrandDto } from '@clipx/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Skeleton,
  Switch,
  Textarea,
  useToast,
} from '@clipx/ui';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import { LoadError, TAP, errText, safeHttpUrl, when } from './common';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

interface BrandForm {
  name: string;
  slug: string;
  websiteUrl: string;
  description: string;
}
const EMPTY: BrandForm = { name: '', slug: '', websiteUrl: '', description: '' };

/** Same rules as createBrandSchema/updateBrandSchema, checked early for clear messages. */
function validate(f: BrandForm, withSlug: boolean): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = f.name.trim();
  if (name.length < 2 || name.length > 120) errors.name = 'Use 2 to 120 characters.';
  if (withSlug && f.slug.trim()) {
    const slug = f.slug.trim().toLowerCase();
    if (slug.length > 80 || !SLUG_RE.test(slug))
      errors.slug = 'Use lowercase letters, digits and single hyphens (up to 80).';
  }
  const url = f.websiteUrl.trim();
  if (url && (!safeHttpUrl(url) || url.length > 300))
    errors.websiteUrl = 'Enter a full web address starting with http:// or https://';
  if (f.description.trim().length > 1000) errors.description = 'Use up to 1000 characters.';
  return errors;
}

/** Organization brands (MS §34, REQ-34.03): list, add, edit, archive and restore. */
export function OrganizationBrands({
  orgId,
  orgName,
  canManage,
}: {
  orgId: string;
  orgName: string | null;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const brands = useQuery({
    queryKey: ['org-brands', orgId, showArchived],
    queryFn: () =>
      api<BrandDto[]>(
        `/organizations/${orgId}/brands${showArchived ? '?includeArchived=true' : ''}`,
      ),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['org-brands', orgId] });

  const [form, setForm] = useState<BrandForm>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // One key per logical create: reused on a retry of the same payload, reset when it changes.
  const keyRef = useRef<string | null>(null);
  const update = (k: keyof BrandForm, v: string) => {
    keyRef.current = null;
    setForm((f) => ({ ...f, [k]: v }));
  };
  const create = useMutation({
    mutationFn: () => {
      keyRef.current ??= idempotencyKey();
      const body = {
        name: form.name.trim(),
        ...(form.slug.trim() ? { slug: form.slug.trim().toLowerCase() } : {}),
        ...(form.websiteUrl.trim() ? { websiteUrl: form.websiteUrl.trim() } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
      };
      return api<BrandDto>(`/organizations/${orgId}/brands`, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': keyRef.current },
      });
    },
    onSuccess: (b) => {
      keyRef.current = null;
      setForm(EMPTY);
      toast(`Brand "${b.name}" added.`, 'success');
      void refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fields);
      setFormError(errText(e, 'Could not add the brand.'));
    },
  });

  return (
    <section className="flex flex-col gap-4" aria-labelledby="brands-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="brands-heading" className="text-xl font-semibold text-fg">
            Brands{orgName ? ` in ${orgName}` : ''}
          </h2>
          <p className="text-sm text-fg-secondary">
            Campaigns run under one of your brands. Archived brands stay on record and can be
            restored.
          </p>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm text-fg-secondary">
          <Switch
            checked={showArchived}
            onCheckedChange={setShowArchived}
            label="Show archived brands"
          />
          Show archived
        </label>
      </div>

      {canManage ? (
        <Card>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              const v = validate(form, true);
              setErrors(v);
              if (Object.keys(v).length === 0) create.mutate();
            }}
          >
            <h3 className="text-base font-semibold text-fg">Add a brand</h3>
            {formError && <Alert tone="danger">{formError}</Alert>}
            <div className="grid gap-4 md:grid-cols-2">
              <Field id="brand-name" label="Brand name" error={errors.name}>
                {(p) => (
                  <Input
                    {...p}
                    className="h-11"
                    required
                    maxLength={120}
                    value={form.name}
                    onChange={(e) => update('name', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id="brand-slug"
                label="URL name (optional)"
                hint="Lowercase letters, digits and hyphens. Leave empty to create one from the name."
                error={errors.slug}
              >
                {(p) => (
                  <Input
                    {...p}
                    className="h-11"
                    maxLength={80}
                    autoCapitalize="none"
                    spellCheck={false}
                    value={form.slug}
                    onChange={(e) => update('slug', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id="brand-website"
                label="Website (optional)"
                hint="Must start with http:// or https://"
                error={errors.websiteUrl}
              >
                {(p) => (
                  <Input
                    {...p}
                    className="h-11"
                    type="url"
                    inputMode="url"
                    maxLength={300}
                    placeholder="https://"
                    value={form.websiteUrl}
                    onChange={(e) => update('websiteUrl', e.target.value)}
                  />
                )}
              </Field>
              <Field
                id="brand-description"
                label="Description (optional)"
                error={errors.description}
              >
                {(p) => (
                  <Textarea
                    {...p}
                    maxLength={1000}
                    rows={3}
                    value={form.description}
                    onChange={(e) => update('description', e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div>
              <Button type="submit" className={TAP} loading={create.isPending}>
                Add brand
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <p className="text-sm text-fg-secondary">
          Your role can view brands. Owners and admins can add or change them.
        </p>
      )}

      {brands.isLoading && <Skeleton className="h-24" />}
      {brands.error && (
        <LoadError what="brands" error={brands.error} onRetry={() => void brands.refetch()} />
      )}
      {brands.data?.length === 0 && (
        <EmptyState
          title={showArchived ? 'No brands yet' : 'No active brands'}
          description={
            canManage
              ? 'Add your first brand above to start building campaigns.'
              : 'An owner or admin can add the first brand.'
          }
        />
      )}
      {!!brands.data?.length && (
        <ul className="grid gap-3 lg:grid-cols-2">
          {brands.data.map((b) => (
            <li key={b.id}>
              <BrandItem orgId={orgId} brand={b} canManage={canManage} onChanged={refresh} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BrandItem({
  orgId,
  brand,
  canManage,
  onChanged,
}: {
  orgId: string;
  brand: BrandDto;
  canManage: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [form, setForm] = useState<BrandForm>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const website = safeHttpUrl(brand.websiteUrl);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<BrandDto>(`/organizations/${orgId}/brands/${brand.id}`, {
        method: 'PATCH',
        body,
        // Optimistic concurrency (F13): a save based on an old copy is refused, never merged.
        headers: { 'If-Match': String(brand.version) },
      }),
    onSuccess: (b, body) => {
      setEditing(false);
      setConfirmArchive(false);
      toast(
        'archived' in body
          ? b.archived
            ? `Brand "${b.name}" archived.`
            : `Brand "${b.name}" restored.`
          : `Brand "${b.name}" saved.`,
        'success',
      );
      onChanged();
    },
    onError: (e) => {
      setConfirmArchive(false);
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') {
        setError(
          'Someone else changed this brand while you were editing. The latest version has been loaded; review it and save again.',
        );
        onChanged();
        return;
      }
      if (e instanceof ApiError) setErrors(e.fields);
      setError(errText(e, 'Could not save the brand.'));
    },
  });

  const startEdit = () => {
    setForm({
      name: brand.name,
      slug: brand.slug,
      websiteUrl: brand.websiteUrl ?? '',
      description: brand.description ?? '',
    });
    setErrors({});
    setError(null);
    setEditing(true);
  };

  const submitEdit = () => {
    const v = validate(form, false);
    setErrors(v);
    setError(null);
    if (Object.keys(v).length) return;
    const body: Record<string, unknown> = {};
    if (form.name.trim() !== brand.name) body.name = form.name.trim();
    const url = form.websiteUrl.trim() || null;
    if (url !== brand.websiteUrl) body.websiteUrl = url;
    const desc = form.description.trim() || null;
    if (desc !== brand.description) body.description = desc;
    if (Object.keys(body).length === 0) {
      setEditing(false);
      return;
    }
    save.mutate(body);
  };

  return (
    <Card className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold break-words text-fg">{brand.name}</h3>
          <p className="text-xs break-all text-fg-muted">URL name: {brand.slug}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {brand.verified && <Badge tone="success">Verified</Badge>}
          {brand.archived && <Badge tone="warning">Archived</Badge>}
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      {editing ? (
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submitEdit();
          }}
        >
          <Field id={`${uid}-name`} label="Brand name" error={errors.name}>
            {(p) => (
              <Input
                {...p}
                className="h-11"
                maxLength={120}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            )}
          </Field>
          <Field
            id={`${uid}-website`}
            label="Website"
            hint="Leave empty to remove. Must start with http:// or https://"
            error={errors.websiteUrl}
          >
            {(p) => (
              <Input
                {...p}
                className="h-11"
                type="url"
                inputMode="url"
                maxLength={300}
                value={form.websiteUrl}
                onChange={(e) => setForm((f) => ({ ...f, websiteUrl: e.target.value }))}
              />
            )}
          </Field>
          <Field id={`${uid}-description`} label="Description" error={errors.description}>
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={1000}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className={TAP} loading={save.isPending}>
              Save changes
            </Button>
            <Button
              type="button"
              variant="secondary"
              className={TAP}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          {brand.description && (
            <p className="text-sm break-words whitespace-pre-line text-fg-secondary">
              {brand.description}
            </p>
          )}
          {website && (
            <a
              href={website}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-11 items-center text-sm font-medium break-all text-primary-ink underline-offset-4 hover:underline"
            >
              {new URL(website).host}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          <p className="text-xs text-fg-muted">
            Added {when(brand.createdAt)}
            {brand.archivedAt ? ` · archived ${when(brand.archivedAt)}` : ''}
          </p>
          {canManage && (
            <div className="mt-auto flex flex-wrap gap-2">
              {!brand.archived && (
                <Button
                  variant="secondary"
                  className={TAP}
                  onClick={startEdit}
                  aria-label={`Edit ${brand.name}`}
                >
                  Edit
                </Button>
              )}
              {brand.archived ? (
                <Button
                  variant="secondary"
                  className={TAP}
                  loading={save.isPending}
                  onClick={() => {
                    setError(null);
                    save.mutate({ archived: false });
                  }}
                  aria-label={`Restore ${brand.name}`}
                >
                  Restore
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  className={TAP}
                  onClick={() => setConfirmArchive(true)}
                  aria-label={`Archive ${brand.name}`}
                >
                  Archive
                </Button>
              )}
            </div>
          )}
        </>
      )}

      <Dialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        title={`Archive ${brand.name}?`}
        description="The brand is hidden from the brand list. Its campaigns and history stay on record, and you can restore it at any time."
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setConfirmArchive(false)}>
              Cancel
            </Button>
            <Button
              className={TAP}
              loading={save.isPending}
              onClick={() => {
                setError(null);
                save.mutate({ archived: true });
              }}
            >
              Archive brand
            </Button>
          </>
        }
      />
    </Card>
  );
}
