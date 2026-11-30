import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, downloadWithSession, type AuditFilter } from '../api/drive';
import { AuditTable, FilterChip } from '../components/AuditTable';
import { errText } from '../components/dialogs';
import { Button, Input, Spinner, useToast } from '../components/ui';

/** Every recorded action, with filters and a CSV export. Filters live in the address bar. */
export function AuditLog() {
  const toast = useToast();
  const navigate = useNavigate();
  const search = useSearch({ from: '/app/admin/audit' }) as AuditFilter & { actorName?: string; targetName?: string };
  const [q, setQ] = useState(search.q ?? '');
  useEffect(() => setQ(search.q ?? ''), [search.q]);
  const filter: AuditFilter = { group: search.group, actorId: search.actorId, targetId: search.targetId, from: search.from, to: search.to, q: search.q };

  const set = (patch: Record<string, string | undefined>) => void navigate({ to: '/admin/audit', search: { ...search, ...patch } as never });

  const list = useInfiniteQuery({
    queryKey: ['audit', filter],
    queryFn: ({ pageParam }) => api.audit({ ...filter, before: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.rows.length === 100 ? last.rows[last.rows.length - 1]!.at : undefined),
  });
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const groups = list.data?.pages[0]?.groups ?? [];

  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[24px] leading-tight font-semibold">Audit log</h1>
        <Button
          className="ml-auto"
          onClick={() => downloadWithSession(api.auditCsvUrl(filter), 'drive-activity.csv').catch((e) => toast(errText(e), 'error'))}
        >
          <Download size={15} /> Export CSV
        </Button>
      </div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <label className="text-[12px] text-muted-foreground">
          Event
          <select value={search.group ?? ''} onChange={(e) => set({ group: e.target.value || undefined })} className="mt-1 block h-9 rounded-xl border border-line bg-card px-2.5 text-[13px] text-ink">
            <option value="">All events</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label className="text-[12px] text-muted-foreground">
          From
          <Input type="date" value={search.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} className="mt-1 w-40" />
        </label>
        <label className="text-[12px] text-muted-foreground">
          To
          <Input type="date" value={search.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} className="mt-1 w-40" />
        </label>
        <form
          className="min-w-48 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: q.trim() || undefined });
          }}
        >
          <label className="text-[12px] text-muted-foreground">
            Search (person, action or item)
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Press Enter to search" className="mt-1" />
          </label>
        </form>
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {search.group && <FilterChip label={search.group} onClear={() => set({ group: undefined })} />}
        {search.actorId && <FilterChip label={`Person: ${search.actorName || 'chosen'}`} onClear={() => set({ actorId: undefined, actorName: undefined })} />}
        {search.targetId && <FilterChip label={`Item: ${search.targetName || search.targetId.slice(0, 8)}`} onClear={() => set({ targetId: undefined, targetName: undefined })} />}
        {search.from && <FilterChip label={`From ${search.from}`} onClear={() => set({ from: undefined })} />}
        {search.to && <FilterChip label={`To ${search.to}`} onClear={() => set({ to: undefined })} />}
        {search.q && <FilterChip label={`“${search.q}”`} onClear={() => set({ q: undefined })} />}
        {Object.values(filter).some(Boolean) && (
          <button className="text-[12px] text-primary hover:underline" onClick={() => void navigate({ to: '/admin/audit', search: {} as never })}>
            Clear filters
          </button>
        )}
      </div>
      {list.isLoading ? (
        <Spinner />
      ) : (
        <>
          <AuditTable rows={rows} onActor={(actorId, actorName) => set({ actorId, actorName })} onTarget={(targetId, targetName) => set({ targetId, targetName })} />
          {list.hasNextPage && (
            <div className="mt-3 text-center">
              <Button disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
