import { File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, FolderLock, Link2, Presentation, type LucideIcon } from 'lucide-react';
import type { Item } from '../api/drive';

/** One quiet colour per kind of file, so a list is easy to scan. */
const kinds: { test: RegExp; icon: LucideIcon; color: string }[] = [
  { test: /^image\//, icon: FileImage, color: '#b4536b' },
  { test: /^video\//, icon: FileVideo, color: '#7a5bb5' },
  { test: /^audio\//, icon: FileAudio, color: '#a8641d' },
  { test: /pdf/, icon: FileText, color: '#c2412d' },
  { test: /(spreadsheet|excel|csv)/, icon: FileSpreadsheet, color: '#2f7d4f' },
  { test: /(presentation|powerpoint)/, icon: Presentation, color: '#c26a1b' },
  { test: /(zip|compressed|tar|rar|7z)/, icon: FileArchive, color: '#6d6b66' },
  { test: /(word|document|^text\/)/, icon: FileText, color: '#3567b0' },
];

export function FileIcon({ item, size = 18 }: { item: Pick<Item, 'type' | 'mimeType'> & { vaultId?: string | null }; size?: number }) {
  if (item.type === 'folder' && item.vaultId) return <FolderLock size={size} className="shrink-0" fill="#d9b25a" stroke="#8a6a22" strokeWidth={1.5} />;
  if (item.type === 'folder') return <Folder size={size} className="shrink-0" fill="#d9b25a" stroke="#b08a35" strokeWidth={1.5} />;
  if (item.type === 'doc') return <FileText size={size} className="shrink-0" fill="#dce7f7" style={{ color: '#2f5fa7' }} strokeWidth={1.75} />;
  if (item.type === 'sheet') return <FileSpreadsheet size={size} className="shrink-0" fill="#dcefe2" style={{ color: '#23794a' }} strokeWidth={1.75} />;
  if (item.type === 'link') return <Link2 size={size} className="shrink-0" style={{ color: '#3567b0' }} strokeWidth={1.75} />;
  const k = kinds.find((k) => k.test.test(item.mimeType ?? ''));
  const Icon = k?.icon ?? File;
  return <Icon size={size} className="shrink-0" style={{ color: k?.color ?? 'var(--muted)' }} strokeWidth={1.75} />;
}
