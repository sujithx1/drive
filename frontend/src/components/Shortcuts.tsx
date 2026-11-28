import { Dialog } from './ui';

const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export const SHORTCUTS: [string, string][] = [
  [`/ or ${mod} K`, 'Search files and commands'],
  ['↑ ↓ (← → in grid)', 'Move between items'],
  ['Enter', 'Open the item'],
  ['Space', 'Select or clear the item'],
  ['Shift + ↑ ↓, Shift + click', 'Select a range'],
  [`${mod} + click`, 'Add one item to the selection'],
  [`${mod} A`, 'Select everything in the list'],
  ['Delete', 'Move the selection to the trash'],
  ['Shift F10, or right-click', 'Item actions'],
  ['Esc', 'Clear the selection, close menus and panels'],
  ['← →  (in the viewer)', 'Previous / next file'],
  ['?', 'Show this list'],
];

export function ShortcutsTable() {
  return (
    <table className="w-full text-[13px]">
      <tbody>
        {SHORTCUTS.map(([k, v]) => (
          <tr key={k} className="border-b border-line last:border-0">
            <td className="py-2 pr-4 whitespace-nowrap">
              <kbd className="rounded border border-line bg-hover px-1.5 py-0.5 font-mono text-[12px]">{k}</kbd>
            </td>
            <td className="py-2 text-muted-foreground">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog wide title="Keyboard shortcuts" onClose={onClose}>
      <ShortcutsTable />
    </Dialog>
  );
}
