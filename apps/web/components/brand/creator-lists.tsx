'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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
  useToast,
} from '@clipx/ui';
import { api } from '@/lib/api';
import {
  LoadError,
  NoOrganization,
  PageHeader,
  TAP,
  UUID_RE,
  count,
  errText,
  useActiveOrg,
  when,
} from './common';

export interface CreatorListSummary {
  id: string;
  organizationId: string;
  name: string;
  createdById: string;
  createdAt: string;
  itemCount: number;
}
export interface CreatorListDetail extends CreatorListSummary {
  items: {
    creatorId: string;
    addedAt: string;
    visible: boolean;
    handle: string | null;
    displayName: string | null;
  }[];
}

export const creatorListsKey = (orgId: string | null) => ['creator-lists', orgId] as const;

export function useCreatorLists(orgId: string | null) {
  return useQuery({
    queryKey: creatorListsKey(orgId),
    queryFn: () => api<CreatorListSummary[]>(`/organizations/${orgId}/creator-lists`),
    enabled: !!orgId,
  });
}

/** Saved creator lists (MS §44 brand growth). */
export function CreatorListsScreen() {
  const org = useActiveOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const lists = useCreatorLists(org.orgId);
  const canManage = org.can('creators:lists:manage');
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | undefined>();
  const create = useMutation({
    mutationFn: () =>
      api<CreatorListDetail>(`/organizations/${org.orgId}/creator-lists`, {
        method: 'POST',
        body: { name: name.trim() },
      }),
    onSuccess: (l) => {
      setName('');
      setSelected(l.id);
      toast(`List "${l.name}" created.`, 'success');
      void qc.invalidateQueries({ queryKey: creatorListsKey(org.orgId) });
    },
    onError: (e) => setNameError(errText(e, 'Could not create the list.')),
  });

  if (org.loading) return <Skeleton className="h-64" />;
  if (!org.orgId)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Creators" />
        <NoOrganization area="brand" />
      </div>
    );

  const activeId = selected ?? lists.data?.[0]?.id ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Creators"
        description="Keep lists of creators you want to work with again. Add creators from a campaign's applications, or by creator ID."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold text-fg">Saved lists</h2>
          {canManage && (
            <Card>
              <form
                noValidate
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = name.trim();
                  if (n.length < 1 || n.length > 80) {
                    setNameError('Use 1 to 80 characters.');
                    return;
                  }
                  setNameError(undefined);
                  create.mutate();
                }}
              >
                <Field id="list-name" label="New list name" error={nameError}>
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
                <div>
                  <Button type="submit" className={TAP} loading={create.isPending}>
                    Create list
                  </Button>
                </div>
              </form>
            </Card>
          )}
          {lists.isLoading && <Skeleton className="h-32" />}
          {lists.error && (
            <LoadError
              what="creator lists"
              error={lists.error}
              onRetry={() => void lists.refetch()}
            />
          )}
          {lists.data?.length === 0 && (
            <EmptyState
              title="No lists yet"
              description={
                canManage
                  ? 'Create a list, then add creators to it.'
                  : 'Your role can view lists. Someone with list access can create the first one.'
              }
            />
          )}
          {!!lists.data?.length && (
            <ul className="flex flex-col gap-2" aria-label="Saved lists">
              {lists.data.map((l) => {
                const current = l.id === activeId;
                return (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(l.id)}
                      aria-current={current ? 'true' : undefined}
                      className={`flex min-h-11 w-full flex-col items-start rounded-card border px-4 py-3 text-left hover:bg-surface-muted ${
                        current ? 'border-primary bg-surface-muted' : 'border-line bg-surface'
                      }`}
                    >
                      <span className="font-medium break-words text-fg">{l.name}</span>
                      <span className="text-xs text-fg-muted">
                        {count(l.itemCount)} {l.itemCount === 1 ? 'creator' : 'creators'}
                        {current ? ' · open' : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="min-w-0">
          {activeId ? (
            <ListDetail
              key={activeId}
              orgId={org.orgId}
              listId={activeId}
              canManage={canManage}
              onDeleted={() => setSelected(null)}
            />
          ) : (
            lists.data && (
              <p className="text-sm text-fg-secondary">Choose or create a list to see it here.</p>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function ListDetail({
  orgId,
  listId,
  canManage,
  onDeleted,
}: {
  orgId: string;
  listId: string;
  canManage: boolean;
  onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['creator-list', orgId, listId] as const;
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<CreatorListDetail>(`/organizations/${orgId}/creator-lists/${listId}`),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: creatorListsKey(orgId) });
  };
  const [creatorId, setCreatorId] = useState('');
  const [addError, setAddError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const add = useMutation({
    mutationFn: () =>
      api<CreatorListDetail>(`/organizations/${orgId}/creator-lists/${listId}/items`, {
        method: 'POST',
        body: { creatorId: creatorId.trim().toLowerCase() },
      }),
    onSuccess: () => {
      setCreatorId('');
      toast('Creator saved to the list.', 'success');
      refresh();
    },
    onError: (e) => setAddError(errText(e, 'Could not add the creator.')),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`/organizations/${orgId}/creator-lists/${listId}/items/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast('Creator removed from the list.', 'success');
      refresh();
    },
    onError: (e) => setError(errText(e, 'Could not remove the creator.')),
  });
  const del = useMutation({
    mutationFn: () => api(`/organizations/${orgId}/creator-lists/${listId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDelete(false);
      toast('List deleted.', 'success');
      void qc.invalidateQueries({ queryKey: creatorListsKey(orgId) });
      onDeleted();
    },
    onError: (e) => {
      setConfirmDelete(false);
      setError(errText(e, 'Could not delete the list.'));
    },
  });

  if (list.isLoading) return <Skeleton className="h-48" />;
  if (list.error)
    return <LoadError what="this list" error={list.error} onRetry={() => void list.refetch()} />;
  const l = list.data;
  if (!l) return null;

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words text-fg">{l.name}</h2>
          <p className="text-xs text-fg-muted">
            {count(l.itemCount)} {l.itemCount === 1 ? 'creator' : 'creators'} · created{' '}
            {when(l.createdAt)}
          </p>
        </div>
        {canManage && (
          <Button variant="ghost" className={TAP} onClick={() => setConfirmDelete(true)}>
            Delete list
          </Button>
        )}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}

      {canManage && (
        <form
          noValidate
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (!UUID_RE.test(creatorId.trim())) {
              setAddError('Enter a creator ID, for example from an application.');
              return;
            }
            setAddError(undefined);
            add.mutate();
          }}
        >
          <div className="min-w-0 flex-1">
            <Field
              id="list-creator-id"
              label="Add a creator by ID"
              hint="Only creators with a public profile, or who joined one of your campaigns, can be added."
              error={addError}
            >
              {(p) => (
                <Input
                  {...p}
                  className="h-11 font-mono"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={creatorId}
                  onChange={(e) => setCreatorId(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Button type="submit" className={TAP} loading={add.isPending}>
            Add
          </Button>
        </form>
      )}

      {l.items.length === 0 ? (
        <p className="text-sm text-fg-secondary">No creators in this list yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {l.items.map((i) => {
            const label = i.visible
              ? (i.displayName ?? (i.handle ? `@${i.handle}` : 'Creator'))
              : 'Creator not visible';
            return (
              <li
                key={i.creatorId}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium break-words text-fg">{label}</p>
                  {i.visible && i.handle && i.displayName && (
                    <p className="text-xs break-all text-fg-secondary">@{i.handle}</p>
                  )}
                  {!i.visible && (
                    <p className="text-xs text-fg-muted">
                      This creator made their profile private and has not worked with you.
                    </p>
                  )}
                  <p className="text-xs text-fg-muted">Added {when(i.addedAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  {!i.visible && <Badge>Hidden</Badge>}
                  {canManage && (
                    <Button
                      variant="ghost"
                      className={TAP}
                      loading={remove.isPending && remove.variables === i.creatorId}
                      onClick={() => {
                        setError(null);
                        remove.mutate(i.creatorId);
                      }}
                      aria-label={`Remove ${label} from ${l.name}`}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete "${l.name}"?`}
        description="The list and its saved creators are removed for everyone in your organization. This cannot be undone."
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className={TAP}
              loading={del.isPending}
              onClick={() => del.mutate()}
            >
              Delete list
            </Button>
          </>
        }
      />
    </Card>
  );
}
