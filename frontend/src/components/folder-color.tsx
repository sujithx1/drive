import { Check } from 'lucide-react';
import { useState } from 'react';
import { api, type Item } from '../api/drive';
import { DEFAULT_FOLDER, FOLDER_COLORS } from './FileIcon';
import { Dialog, cx, useToast } from './ui';

/** Pick a folder's colour: one click applies it. */
export function FolderColorDialog({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const pick = async (color: string | null) => {
    setBusy(true);
    try {
      await api.setColor(item.id, color);
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  const swatch = (id: string | null, label: string, hex: string) => {
    const on = (item.color ?? null) === id;
    return (
      <button
        key={id ?? 'default'}
        disabled={busy}
        onClick={() => void pick(id)}
        aria-label={label}
        aria-pressed={on}
        title={label}
        className={cx('flex size-10 items-center justify-center rounded-full ring-offset-2 ring-offset-popover transition-shadow', on ? 'ring-2 ring-foreground/70' : 'hover:ring-2 hover:ring-border')}
        style={{ background: hex }}
      >
        {on && <Check size={18} className="text-white" strokeWidth={3} />}
      </button>
    );
  };
  return (
    <Dialog title="Folder colour" onClose={onClose}>
      <p className="mb-4 truncate text-[14px] text-muted-foreground">{item.name}</p>
      <div className="flex flex-wrap gap-3">
        {swatch(null, 'Default', DEFAULT_FOLDER)}
        {FOLDER_COLORS.map((c) => swatch(c.id, c.label, c.hex))}
      </div>
    </Dialog>
  );
}
