import { Check, ChevronDown, X } from 'lucide-react';
import { useState } from 'react';
import type { Item } from '../api/drive';
import { Menu, cx, type MenuItem } from './ui';

/** The filter chips above a file list (Type, People, Modified), as in Drive. Filtering is done here, on the list already loaded. */
export interface Filters {
  type: string | null;
  people: string | null;
  modified: string | null;
}
export const noFilters: Filters = { type: null, people: null, modified: null };

const TYPES: { id: string; label: string; test: (i: Item) => boolean }[] = [
  { id: 'folder', label: 'Folders', test: (i) => i.type === 'folder' },
  { id: 'doc', label: 'Documents', test: (i) => i.type === 'doc' || /(word|document|^text\/)/.test(i.mimeType ?? '') },
  { id: 'sheet', label: 'Spreadsheets', test: (i) => i.type === 'sheet' || /(spreadsheet|excel|csv)/.test(i.mimeType ?? '') },
  { id: 'slides', label: 'Presentations', test: (i) => /(presentation|powerpoint)/.test(i.mimeType ?? '') },
  { id: 'pdf', label: 'PDFs', test: (i) => /pdf/.test(i.mimeType ?? '') },
  { id: 'image', label: 'Photos & images', test: (i) => (i.mimeType ?? '').startsWith('image/') },
  { id: 'video', label: 'Videos', test: (i) => (i.mimeType ?? '').startsWith('video/') },
  { id: 'audio', label: 'Audio', test: (i) => (i.mimeType ?? '').startsWith('audio/') },
  { id: 'archive', label: 'Archives (zip)', test: (i) => /(zip|compressed|tar|rar|7z)/.test(i.mimeType ?? '') },
  { id: 'link', label: 'Web links', test: (i) => i.type === 'link' },
];

const DAY = 86_400_000;
const MODIFIED: { id: string; label: string; test: (t: number, now: Date) => boolean }[] = [
  { id: 'today', label: 'Today', test: (t, now) => new Date(t).toDateString() === now.toDateString() },
  { id: '7', label: 'Last 7 days', test: (t, now) => now.getTime() - t <= 7 * DAY },
  { id: '30', label: 'Last 30 days', test: (t, now) => now.getTime() - t <= 30 * DAY },
  { id: 'year', label: `This year (${new Date().getFullYear()})`, test: (t, now) => new Date(t).getFullYear() === now.getFullYear() },
  { id: 'lastyear', label: `Last year (${new Date().getFullYear() - 1})`, test: (t, now) => new Date(t).getFullYear() === now.getFullYear() - 1 },
];

export function applyFilters(items: Item[], f: Filters, date: (i: Item) => string = (i) => i.updatedAt): Item[] {
  const type = TYPES.find((t) => t.id === f.type);
  const mod = MODIFIED.find((m) => m.id === f.modified);
  const now = new Date();
  return items.filter((i) => (!type || type.test(i)) && (!f.people || i.ownerId === f.people) && (!mod || mod.test(new Date(date(i)).getTime(), now)));
}

export function FilterChips({ items, value, onChange, meId, people = true }: { items: Item[]; value: Filters; onChange: (f: Filters) => void; meId?: string; people?: boolean }) {
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: (MenuItem | 'sep')[] } | null>(null);
  const owners = [...new Map(items.map((i) => [i.ownerId, i.ownerId === meId ? 'Me' : i.ownerName])).entries()].sort((a, b) => (a[0] === meId ? -1 : b[0] === meId ? 1 : a[1].localeCompare(b[1])));

  const open = (e: React.MouseEvent<HTMLButtonElement>, key: keyof Filters, options: { id: string; label: string }[]) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({
      at: { x: r.left, y: r.bottom + 4 },
      items: options.map((o) => ({ label: o.label, icon: value[key] === o.id ? <Check size={15} /> : undefined, onSelect: () => onChange({ ...value, [key]: value[key] === o.id ? null : o.id }) })),
    });
  };

  const chip = (key: keyof Filters, label: string, options: { id: string; label: string }[]) => {
    const current = options.find((o) => o.id === value[key]);
    return (
      <span key={key} className={cx('inline-flex h-8 items-center rounded-full border font-display text-[14px] font-medium transition-colors', current ? 'border-transparent bg-primary-soft text-primary-soft-foreground' : 'border-faint text-foreground')}>
        <button onClick={(e) => open(e, key, options)} className={cx('flex h-full items-center gap-2 rounded-full', current ? 'pr-1 pl-2.5' : 'px-3.5 hover:bg-accent')}>
          {current && <Check size={16} />}
          {current ? current.label : label}
          {!current && <ChevronDown size={16} />}
        </button>
        {current && (
          <button aria-label={`Clear ${label}`} onClick={() => onChange({ ...value, [key]: null })} className="mr-1 flex size-6 items-center justify-center rounded-full hover:bg-black/10">
            <X size={14} />
          </button>
        )}
      </span>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Filters">
      {chip('type', 'Type', TYPES)}
      {people && chip('people', 'People', owners.map(([id, label]) => ({ id, label })))}
      {chip('modified', 'Modified', MODIFIED)}
      {menu && <Menu at={menu.at} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
