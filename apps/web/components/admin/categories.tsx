'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { CategoryDto } from '@clipx/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Input,
  Skeleton,
  useToast,
} from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { LoadError, PageHeader, TAP, errText, useActiveOrg } from '../brand/common';
import { NotAuthorised, ignoreCancel, useRecentAuth } from './reauth';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

function checkName(name: string) {
  const n = name.trim();
  return n.length < 2 || n.length > 80 ? 'Use 2 to 80 characters.' : undefined;
}
function checkOrder(v: string) {
  const n = Number(v);
  return !v || !Number.isInteger(n) || n < 0 || n > 10_000
    ? 'Use a whole number from 0 to 10000.'
    : undefined;
}

type RunWithAuth = ReturnType<typeof useRecentAuth>['withRecentAuth'];

export function CategoriesScreen() {
  const org = useActiveOrg();
  if (org.loading) return <Skeleton className="h-64" />;
  if (!org.canPlatform('admin:categories:manage'))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Campaign categories" />
        <NotAuthorised what="manage campaign categories" />
      </div>
    );
  return <Categories />;
}

function Categories() {
  const qc = useQueryClient();
  const toast = useToast();
  const { withRecentAuth, dialog } = useRecentAuth();
  const list = useQuery({
    queryKey: ['admin-categories'],
    queryFn: () => api<CategoryDto[]>('/admin/categories'),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-categories'] });
    void qc.invalidateQueries({ queryKey: ['campaign-categories'] });
  };

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [sortOrder, setSortOrder] = useState('0');
  const [isActive, setIsActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const effectiveSlug = slugTouched ? slug : slugify(name);
  const create = useMutation({
    mutationFn: () =>
      withRecentAuth(() =>
        api<CategoryDto>('/admin/categories', {
          method: 'POST',
          body: {
            name: name.trim(),
            slug: effectiveSlug.trim().toLowerCase(),
            sortOrder: Number(sortOrder),
            isActive,
          },
        }),
      ),
    onSuccess: (c) => {
      toast(`Category "${c.name}" created.`, 'success');
      setName('');
      setSlug('');
      setSlugTouched(false);
      setSortOrder('0');
      setIsActive(true);
      refresh();
    },
    onError: (e) => {
      if (ignoreCancel(e)) return;
      if (e instanceof ApiError) setErrors(e.fields);
      setFormError(errText(e, 'Could not create the category.'));
    },
  });

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader
        title="Campaign categories"
        description="Categories brands choose for campaigns and creators filter by in Discover. URL names cannot change once created because they appear in links. Changes need a recent password check."
      />
      <Card>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setFormError(null);
            const v = {
              name: checkName(name),
              slug:
                !effectiveSlug || effectiveSlug.length > 60 || !SLUG_RE.test(effectiveSlug)
                  ? 'Use lowercase letters, numbers and single hyphens (up to 60).'
                  : undefined,
              sortOrder: checkOrder(sortOrder),
            };
            setErrors(v);
            if (!v.name && !v.slug && !v.sortOrder) create.mutate();
          }}
        >
          <h2 className="text-lg font-semibold text-fg">Add a category</h2>
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div className="grid gap-4 md:grid-cols-3">
            <Field id="cat-name" label="Name" error={errors.name}>
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field
              id="cat-slug"
              label="URL name"
              hint="Made from the name unless you change it."
              error={errors.slug}
            >
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  maxLength={60}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={effectiveSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value);
                  }}
                />
              )}
            </Field>
            <Field
              id="cat-order"
              label="Display order"
              hint="Lower numbers first."
              error={errors.sortOrder}
            >
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={10000}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Checkbox
            label="Active (shown to brands and creators)"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
          />
          <div>
            <Button type="submit" className={TAP} loading={create.isPending}>
              Add category
            </Button>
          </div>
        </form>
      </Card>

      <section className="flex flex-col gap-3" aria-labelledby="cat-list-heading">
        <h2 id="cat-list-heading" className="text-lg font-semibold text-fg">
          All categories
        </h2>
        {list.isLoading && <Skeleton className="h-32" />}
        {list.error && (
          <LoadError what="categories" error={list.error} onRetry={() => void list.refetch()} />
        )}
        {list.data?.length === 0 && (
          <EmptyState title="No categories" description="Add the first category above." />
        )}
        {!!list.data?.length && (
          <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
            {list.data.map((c) => (
              <li key={c.id}>
                <CategoryRow category={c} withRecentAuth={withRecentAuth} onChanged={refresh} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {dialog}
    </div>
  );
}

function CategoryRow({
  category: c,
  withRecentAuth,
  onChanged,
}: {
  category: CategoryDto;
  withRecentAuth: RunWithAuth;
  onChanged: () => void;
}) {
  const toast = useToast();
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const [sortOrder, setSortOrder] = useState(String(c.sortOrder));
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: Partial<Pick<CategoryDto, 'name' | 'sortOrder' | 'isActive'>>) =>
      withRecentAuth(() =>
        api<CategoryDto>(`/admin/categories/${c.id}`, { method: 'PATCH', body }),
      ),
    onSuccess: (x, body) => {
      setEditing(false);
      toast(
        'isActive' in body
          ? x.isActive
            ? `"${x.name}" is active again.`
            : `"${x.name}" was deactivated.`
          : `"${x.name}" saved.`,
        'success',
      );
      onChanged();
    },
    onError: (e) => {
      if (ignoreCancel(e)) return;
      setError(errText(e, 'Could not save the category.'));
    },
  });

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium break-words text-fg">{c.name}</p>
          <p className="text-xs break-all text-fg-muted">
            URL name: {c.slug} · order {c.sortOrder}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={c.isActive ? 'success' : 'neutral'}>
            {c.isActive ? 'Active' : 'Inactive'}
          </Badge>
          {!editing && (
            <Button
              variant="secondary"
              className={TAP}
              onClick={() => {
                setName(c.name);
                setSortOrder(String(c.sortOrder));
                setErrors({});
                setError(null);
                setEditing(true);
              }}
              aria-label={`Rename ${c.name}`}
            >
              Rename
            </Button>
          )}
          <Button
            variant="ghost"
            className={TAP}
            loading={save.isPending && !editing}
            onClick={() => {
              setError(null);
              save.mutate({ isActive: !c.isActive });
            }}
            aria-label={`${c.isActive ? 'Deactivate' : 'Activate'} ${c.name}`}
          >
            {c.isActive ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {editing && (
        <form
          noValidate
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const v = { name: checkName(name), sortOrder: checkOrder(sortOrder) };
            setErrors(v);
            if (v.name || v.sortOrder) return;
            const body: { name?: string; sortOrder?: number } = {};
            if (name.trim() !== c.name) body.name = name.trim();
            if (Number(sortOrder) !== c.sortOrder) body.sortOrder = Number(sortOrder);
            if (Object.keys(body).length === 0) {
              setEditing(false);
              return;
            }
            save.mutate(body);
          }}
        >
          <div className="min-w-0 flex-1">
            <Field id={`${uid}-name`} label="Name" error={errors.name}>
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="sm:w-36">
            <Field id={`${uid}-order`} label="Display order" error={errors.sortOrder}>
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={10000}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" className={TAP} loading={save.isPending}>
              Save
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
      )}
    </div>
  );
}
