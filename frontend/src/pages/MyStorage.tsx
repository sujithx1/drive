import { useQuery } from '@tanstack/react-query';
import { api } from '../api/drive';
import { FileList } from '../components/FileList';
import { SelectionSlot, SelectionSlotProvider } from '../components/selection-slot';
import { Spinner } from '../components/ui';
import { bytes } from '../lib/format';

/** Kinds of files, in the order the bar shows them. */
const KINDS: { id: string; label: string; color: string }[] = [
  { id: 'docs', label: 'Documents & spreadsheets', color: '#4285f4' },
  { id: 'office', label: 'Office files', color: '#0f9d58' },
  { id: 'pdfs', label: 'PDFs', color: '#fa7b17' },
  { id: 'images', label: 'Photos & images', color: '#ea4335' },
  { id: 'videos', label: 'Videos', color: '#a142f4' },
  { id: 'audio', label: 'Audio', color: '#e52592' },
  { id: 'archives', label: 'Archives', color: '#5f6368' },
  { id: 'other', label: 'Other', color: '#9aa0a6' },
];

/** Your storage: how much is used, by what kind of file, and your biggest files. */
export function MyStorage() {
  const usage = useQuery({ queryKey: ['usage'], queryFn: api.usage });
  const largest = useQuery({ queryKey: ['list', 'largest'], queryFn: api.largest });
  const u = usage.data;
  const kinds = KINDS.map((k) => ({ ...k, ...(u?.byKind?.[k.id] ?? { bytes: 0, count: 0 }) })).filter((k) => k.bytes > 0 || k.count > 0);
  const total = u ? Math.max(u.quota ?? u.used, 1) : 1;

  return (
    <SelectionSlotProvider>
      <div className="px-4 pb-8 sm:px-6">
        <div className="flex min-h-16 items-center pt-2">
          <h1 className="px-2 text-[24px] leading-tight font-semibold">Storage</h1>
        </div>

        {!u ? (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        ) : (
          <section className="mb-6 rounded-2xl bg-muted p-5 sm:p-6">
            <p className="font-display text-[28px] leading-tight tabular sm:text-[32px]">
              {bytes(u.used)}
              {u.quota !== null && <span className="text-[16px] text-muted-foreground sm:text-[18px]"> of {bytes(u.quota)} used</span>}
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground tabular">
              {u.files.toLocaleString()} files{u.inTrash > 0 && ` · ${bytes(u.inTrash)} in the trash (counts until it is emptied)`}
            </p>
            {/* One bar, a segment per kind of file; on an unlimited plan it is scaled to what is used. */}
            <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-border" role="img" aria-label="Storage used by kind of file">
              {kinds.map((k) => (
                <div key={k.id} title={`${k.label}: ${bytes(k.bytes)}`} style={{ width: `${(k.bytes / total) * 100}%`, background: k.color }} className="h-full min-w-[3px]" />
              ))}
            </div>
            <ul className="mt-5 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              {kinds.map((k) => (
                <li key={k.id} className="flex items-start gap-3">
                  <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: k.color }} />
                  <span className="min-w-0">
                    <span className="block truncate text-[14px]">{k.label}</span>
                    <span className="text-[13px] text-muted-foreground tabular">
                      {bytes(k.bytes)} · {k.count.toLocaleString()} {k.count === 1 ? 'file' : 'files'}
                    </span>
                  </span>
                </li>
              ))}
              {!kinds.length && <li className="text-[14px] text-muted-foreground">Nothing stored yet</li>}
            </ul>
          </section>
        )}

        <div className="mb-2 flex min-h-12 items-center gap-2">
          <h2 className="px-2 text-[16px] font-medium">Biggest files</h2>
          <SelectionSlot>{null}</SelectionSlot>
        </div>
        {largest.isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        ) : largest.data?.length ? (
          <FileList items={largest.data} layout="list" fixedOrder />
        ) : (
          <p className="py-12 text-center text-[14px] text-muted-foreground">No files yet</p>
        )}
      </div>
    </SelectionSlotProvider>
  );
}
