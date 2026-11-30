import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Clock, CornerDownLeft, FileSpreadsheet, FileText, FolderPlus, HardDrive, HelpCircle, Home, Link2, Search, Star, Trash2, Upload, Users, UsersRound } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Item, type User } from '../api/drive';
import { useActions } from '../lib/actions';
import { FileIcon } from './FileIcon';
import { cx } from './ui';
import { useTarget } from './AppShell';

interface Row {
  key: string;
  icon: ReactNode;
  label: string;
  hint?: string;
  run: () => void;
}

/** "Search files and commands": / or Ctrl K. Finds files, folders and app commands. */
export function CommandBox() {
  const navigate = useNavigate();
  const actions = useActions();
  const qc = useQueryClient();
  const { target, openUpload } = useTarget();
  const me = qc.getQueryData<User>(['me']);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const term = q.trim();

  // Debounced search.
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 180);
    return () => clearTimeout(t);
  }, [term]);
  const results = useQuery({ queryKey: ['cmd-search', debounced], queryFn: () => api.search(debounced), enabled: open && debounced.length >= 2 });
  const recent = useQuery({ queryKey: ['list', 'recent'], queryFn: () => api.list({ view: 'recent' }), enabled: open && !term });

  // Global shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]');
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        input.current?.focus();
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        input.current?.focus();
      } else if (e.key === '?' && !typing) {
        actions.ask({ kind: 'shortcuts' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions]);

  useEffect(() => {
    const close = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const done = () => {
    setOpen(false);
    setQ('');
    input.current?.blur();
  };

  const rows = useMemo<Row[]>(() => {
    const where = target.canAdd ? target : { folderId: null, label: 'My drive' };
    const commands: Row[] = [
      { key: 'home', icon: <Home size={15} />, label: 'Go to Home', run: () => navigate({ to: '/' }) },
      { key: 'my', icon: <HardDrive size={15} />, label: 'Go to My drive', run: () => navigate({ to: '/my' }) },
      { key: 'shared', icon: <UsersRound size={15} />, label: 'Go to Shared with me', run: () => navigate({ to: '/shared' }) },
      { key: 'recent', icon: <Clock size={15} />, label: 'Go to Recent', run: () => navigate({ to: '/recent' }) },
      { key: 'starred', icon: <Star size={15} />, label: 'Go to Starred', run: () => navigate({ to: '/starred' }) },
      { key: 'trash', icon: <Trash2 size={15} />, label: 'Go to Trash', run: () => navigate({ to: '/trash' }) },
      { key: 'doc', icon: <FileText size={15} />, label: 'New document', hint: `in ${where.label}`, run: () => actions.ask({ kind: 'doc', parentId: where.folderId, label: where.label }) },
      { key: 'sheet', icon: <FileSpreadsheet size={15} />, label: 'New spreadsheet', hint: `in ${where.label}`, run: () => actions.ask({ kind: 'sheet', parentId: where.folderId, label: where.label }) },
      { key: 'folder', icon: <FolderPlus size={15} />, label: 'New folder', hint: `in ${where.label}`, run: () => actions.ask({ kind: 'folder', parentId: where.folderId, label: where.label }) },
      { key: 'upload', icon: <Upload size={15} />, label: 'Upload files', hint: `to ${where.label}`, run: openUpload },
      { key: 'link', icon: <Link2 size={15} />, label: 'Link to a web page', hint: `in ${where.label}`, run: () => actions.ask({ kind: 'link', parentId: where.folderId, label: where.label }) },
      { key: 'help', icon: <HelpCircle size={15} />, label: 'Help and shortcuts', run: () => navigate({ to: '/help' }) },
      ...(me?.role === 'admin' ? [{ key: 'people', icon: <Users size={15} />, label: 'Open People (admin)', run: () => navigate({ to: '/admin' }) }] : []),
    ];
    const asRow = (i: Item, hint?: string): Row => ({
      key: i.id,
      icon: <FileIcon item={i} size={15} />,
      label: i.type === 'folder' ? `Open folder ${i.name}` : i.name,
      hint: hint ?? i.ownerName,
      run: () => actions.open(i),
    });
    if (!term) return [...(recent.data?.items ?? []).slice(0, 5).map((i) => asRow(i, 'Recent')), ...commands];
    const t = term.toLowerCase();
    return [
      { key: 'search', icon: <Search size={15} />, label: `Search all of Drive for “${term}”`, hint: 'Enter', run: () => navigate({ to: '/search', search: { q: term } }) },
      ...(results.data ?? []).slice(0, 8).map((i) => asRow(i)),
      ...commands.filter((c) => c.label.toLowerCase().includes(t)),
    ];
  }, [term, results.data, recent.data, target, me, navigate, actions, openUpload]);

  useEffect(() => setActive(0), [term]);

  return (
    <div ref={wrap} className="relative w-full">
      <Search size={18} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3.5 z-10 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(rows.length - 1, a + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const r = rows[active];
            if (r) {
              done();
              r.run();
            }
          } else if (e.key === 'Escape') done();
        }}
        placeholder="Search in Drive"
        aria-label="Search files and commands"
        className={cx('h-10 w-full border-0 bg-secondary pr-12 pl-11 text-[14px] transition-[background-color,box-shadow] placeholder:text-muted-foreground focus:bg-popover focus:shadow-pop focus:outline-none', open ? 'rounded-t-lg rounded-b-none bg-popover shadow-pop' : 'rounded-lg')}
      />
      {!open && <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-faint/50 px-1.5 font-mono text-[12px] text-muted-foreground sm:block">/</kbd>}
      {open && (
        <div className="absolute top-10 right-0 left-0 z-40 max-h-[60vh] overflow-y-auto rounded-b-lg border-t bg-popover py-2 shadow-pop" role="listbox">
          {rows.map((r, i) => (
            <button
              key={r.key}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                done();
                r.run();
              }}
              className={cx('flex h-10 w-full items-center gap-3 px-4 text-left text-[14px]', i === active && 'bg-hover')}
            >
              <span className="flex w-4 justify-center text-muted-foreground">{r.icon}</span>
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              {r.hint && <span className="shrink-0 text-[12px] text-faint">{r.hint}</span>}
              {i === active && <CornerDownLeft size={13} className="shrink-0 text-faint" />}
            </button>
          ))}
          {term.length >= 2 && results.isFetching && <div className="px-3 py-2 text-[12px] text-muted-foreground">Searching…</div>}
        </div>
      )}
    </div>
  );
}
