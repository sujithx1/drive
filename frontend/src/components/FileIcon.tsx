import { AlignLeft, Archive, File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, FolderLock, Image as ImageIcon, Link2, Music, Play, Presentation, RectangleHorizontal, Table, type LucideIcon } from 'lucide-react';
import type { Item } from '../api/drive';
import { cn } from '@/lib/utils';

type Kind = { icon: LucideIcon; color: string; filled?: boolean };
type IconItem = Pick<Item, 'type' | 'mimeType'> & { vaultId?: string | null; color?: string | null };

/** Folder colours people can pick (names match the backend's FOLDER_COLORS); null = amber default. */
export const FOLDER_COLORS: { id: string; label: string; hex: string }[] = [
  { id: 'grey', label: 'Grey', hex: '#5f6368' },
  { id: 'red', label: 'Red', hex: '#d93025' },
  { id: 'orange', label: 'Orange', hex: '#e8710a' },
  { id: 'yellow', label: 'Yellow', hex: '#f9ab00' },
  { id: 'green', label: 'Green', hex: '#188038' },
  { id: 'teal', label: 'Teal', hex: '#12a4af' },
  { id: 'blue', label: 'Blue', hex: '#1a73e8' },
  { id: 'purple', label: 'Purple', hex: '#9334e6' },
  { id: 'pink', label: 'Pink', hex: '#e52592' },
];
export const DEFAULT_FOLDER = '#dcae57';
const folderHex = (c?: string | null) => FOLDER_COLORS.find((f) => f.id === c)?.hex ?? DEFAULT_FOLDER;

/** One colour per kind of file, so a list is easy to scan. */
const byMime: { test: RegExp; kind: Kind }[] = [
  { test: /^image\//, kind: { icon: FileImage, color: '#f2711c' } },
  { test: /^video\//, kind: { icon: FileVideo, color: '#8b5cf6' } },
  { test: /^audio\//, kind: { icon: FileAudio, color: '#e0457b' } },
  { test: /pdf/, kind: { icon: FileText, color: '#e5484d' } },
  { test: /(spreadsheet|excel|csv)/, kind: { icon: FileSpreadsheet, color: '#1f9d55' } },
  { test: /(presentation|powerpoint)/, kind: { icon: Presentation, color: '#e8920c' } },
  { test: /(zip|compressed|tar|rar|7z)/, kind: { icon: FileArchive, color: '#64748b' } },
  { test: /(word|document|^text\/)/, kind: { icon: FileText, color: '#3a7bf0' } },
];

function kindOf(item: IconItem): Kind {
  if (item.type === 'folder') return { icon: item.vaultId ? FolderLock : Folder, color: '#f0a020', filled: true };
  if (item.type === 'doc') return { icon: FileText, color: '#3a7bf0' };
  if (item.type === 'sheet') return { icon: FileSpreadsheet, color: '#1f9d55' };
  if (item.type === 'link') return { icon: Link2, color: '#0ea5e9' };
  return byMime.find((k) => k.test.test(item.mimeType ?? ''))?.kind ?? { icon: File, color: '#64748b' };
}

/** The colour that marks this kind of file. */
export const fileColor = (item: IconItem) => kindOf(item).color;

type Glyph = { icon?: LucideIcon; text?: string; color: string };

/** Material file-type glyphs: a coloured rounded square with a white symbol, as in Drive lists. */
function glyphOf(item: IconItem): Glyph {
  if (item.type === 'doc') return { icon: AlignLeft, color: '#4285f4' };
  if (item.type === 'sheet') return { icon: Table, color: '#0f9d58' };
  if (item.type === 'link') return { icon: Link2, color: '#4285f4' };
  const m = item.mimeType ?? '';
  if (m.startsWith('image/')) return { icon: ImageIcon, color: '#ea4335' };
  if (m.startsWith('video/')) return { icon: Play, color: '#ea4335' };
  if (m.startsWith('audio/')) return { icon: Music, color: '#ea4335' };
  if (m.includes('pdf')) return { text: 'PDF', color: '#ea4335' };
  if (/(spreadsheet|excel|csv)/.test(m)) return { icon: Table, color: '#0f9d58' };
  if (/(presentation|powerpoint)/.test(m)) return { icon: RectangleHorizontal, color: '#f4b400' };
  if (/(zip|compressed|tar|rar|7z)/.test(m)) return { icon: Archive, color: '#5f6368' };
  if (/(word|document|^text\/)/.test(m)) return { icon: AlignLeft, color: '#4285f4' };
  return { icon: File, color: '#5f6368' };
}

/** The file-type icon used in lists, menus and cards. Folders are filled grey. */
export function FileIcon({ item, size = 20 }: { item: IconItem; size?: number }) {
  if (item.type === 'folder') return <ManilaFolder color={folderHex(item.color)} size={size} locked={!!item.vaultId} />;
  const g = glyphOf(item);
  const box = Math.round(size * 0.84);
  return (
    <span className="inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <span className="inline-flex items-center justify-center text-white" style={{ width: box, height: box, background: g.color, borderRadius: Math.max(2, Math.round(size * 0.14)) }}>
        {g.text ? (
          <span className="font-sans leading-none font-bold" style={{ fontSize: Math.max(6, Math.round(size * 0.3)) }}>
            {g.text}
          </span>
        ) : (
          g.icon && <g.icon size={Math.round(box * 0.68)} strokeWidth={2.5} />
        )}
      </span>
    </span>
  );
}

/** The icon on a soft tile of its own colour: the main way a file kind shows in lists. */
export function FileTile({ item, size = 36, className }: { item: IconItem; size?: number; className?: string }) {
  const { icon: Icon, color, filled } = kindOf(item);
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded-[10px]', className)}
      style={{ width: size, height: size, background: `color-mix(in oklch, ${color} 13%, transparent)`, color }}
    >
      <Icon size={Math.round(size * 0.48)} strokeWidth={1.75} fill={filled ? `color-mix(in oklch, ${color} 35%, transparent)` : 'none'} />
    </span>
  );
}

/** A short type label for the paper badge: the file's extension, or its kind. */
function badgeOf(item: IconItem & { name?: string }): string {
  if (item.type === 'doc') return 'DOC';
  if (item.type === 'sheet') return 'SHEET';
  if (item.type === 'link') return 'LINK';
  const ext = item.name?.match(/\.([a-z0-9]{1,5})$/i)?.[1];
  if (ext) return ext.toUpperCase();
  const m = item.mimeType ?? '';
  if (m.startsWith('image/')) return 'IMG';
  if (m.startsWith('video/')) return 'VIDEO';
  if (m.startsWith('audio/')) return 'AUDIO';
  if (m.includes('pdf')) return 'PDF';
  return 'FILE';
}

/**
 * A file drawn as a sheet of paper with a folded corner and a coloured type badge (PDF, DOC, …);
 * a folder as an outlined folder. Images with a thumbnail show it on the page.
 */
export function FileThumb({ item, size = 44 }: { item: IconItem & { name?: string; previewUrl?: string }; size?: number }) {
  if (item.type === 'folder') {
    const Icon = item.vaultId ? FolderLock : Folder;
    return (
      <span className="inline-flex shrink-0 items-center justify-center text-foreground/80" style={{ width: size, height: size }}>
        <Icon size={size * 0.92} strokeWidth={1.25} />
      </span>
    );
  }
  const w = Math.round(size * 0.8);
  const color = kindOf(item).color;
  const label = badgeOf(item);
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <span
        className="relative block overflow-hidden rounded-[5px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.06)] dark:bg-neutral-200"
        style={{ width: w, height: size, clipPath: 'polygon(0 0, 68% 0, 100% 24%, 100% 100%, 0 100%)' }}
      >
        {item.previewUrl ? (
          <img src={item.previewUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <span className="absolute inset-x-[18%] top-[30%] grid gap-[3px]">
            {[100, 80, 100, 60].map((x, i) => (
              <span key={i} className="block h-[2px] rounded-full bg-black/12" style={{ width: `${x}%` }} />
            ))}
          </span>
        )}
        {/* The folded corner. */}
        <span className="absolute top-0 right-0 block bg-black/10" style={{ width: '32%', height: '24%', clipPath: 'polygon(0 0, 100% 100%, 0 100%)' }} />
      </span>
      <span
        className="absolute right-0 bottom-[12%] rounded-[4px] px-[4px] py-[1px] font-semibold tracking-wide text-white shadow-sm"
        style={{ background: color, fontSize: Math.max(8, Math.round(size * 0.2)), lineHeight: 1.25 }}
      >
        {label}
      </span>
    </span>
  );
}

/**
 * A file folder seen from the front: the back panel with its tab in a deeper shade, the front
 * panel in the folder's colour, a vault lock when it is encrypted. Drive's signature icon.
 */
export function ManilaFolder({ color, size = 20, locked }: { color: string; size?: number; locked?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className="shrink-0">
      <path d="M2.5 6.2A1.7 1.7 0 0 1 4.2 4.5h4.9c.45 0 .88.18 1.2.5l1.4 1.5h8.1a1.7 1.7 0 0 1 1.7 1.7v10.1a1.7 1.7 0 0 1-1.7 1.7H4.2a1.7 1.7 0 0 1-1.7-1.7z" fill={`color-mix(in oklch, ${color} 72%, black)`} />
      <path d="M2.5 9.6a1.7 1.7 0 0 1 1.7-1.7h15.6a1.7 1.7 0 0 1 1.7 1.7v8.7a1.7 1.7 0 0 1-1.7 1.7H4.2a1.7 1.7 0 0 1-1.7-1.7z" fill={color} />
      <path d="M4.2 8.4h15.6" stroke="white" strokeOpacity="0.35" strokeWidth="0.8" strokeLinecap="round" />
      {locked && (
        <g fill="white">
          <rect x="9.6" y="12.6" width="4.8" height="3.8" rx="0.8" />
          <path d="M10.6 12.8v-1a1.4 1.4 0 0 1 2.8 0v1" fill="none" stroke="white" strokeWidth="1" />
        </g>
      )}
    </svg>
  );
}
