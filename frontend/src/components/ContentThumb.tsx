import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Item } from '../api/drive';

/** Items whose contents can be previewed on a card: Drive sheets and docs, uploaded Excel and CSV. */
export const hasContentPreview = (item: Item) =>
  item.type === 'sheet' || item.type === 'doc' || (item.type === 'file' && !item.vaultId && item.scanStatus !== 'infected' && /\.(xlsx|xlsm|csv|tsv)$/i.test(item.name));

/**
 * The top-left of a spreadsheet or the first lines of a document, drawn small like a page seen
 * from afar. Fetched only once the card scrolls into view; falls back to the icon while loading,
 * when empty, or when the file cannot be read.
 */
export function ContentThumb({ item, fallback }: { item: Item; fallback: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);

  const q = useQuery({ queryKey: ['preview', item.id, item.updatedAt], queryFn: () => api.preview(item.id), enabled: seen, staleTime: Infinity, retry: false });
  const p = q.data;
  const empty = !p || (p.kind === 'sheet' ? p.rows.length === 0 : p.blocks.length === 0);

  return (
    <div ref={box} className="h-full w-full">
      {empty ? (
        <div className="flex h-full w-full items-center justify-center">{fallback}</div>
      ) : p.kind === 'sheet' ? (
        <div className="h-full w-full overflow-hidden bg-white" aria-hidden>
          <table className="border-collapse text-[8px] leading-[14px] text-[#3c4043]">
            <tbody>
              {p.rows.map((row, r) => (
                <tr key={r} className={r === 0 ? 'font-semibold' : ''}>
                  {row.map((cell, c) => (
                    <td key={c} className="h-[15px] max-w-[64px] min-w-[44px] truncate border border-[#e3e3e3] px-1 whitespace-nowrap">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-full w-full overflow-hidden bg-white px-4 py-3 text-[#3c4043]" aria-hidden>
          {p.blocks.map((b, i) =>
            b.t === 'h' ? (
              <p key={i} className="mb-1 truncate text-[10px] leading-snug font-semibold text-[#1f1f1f]">
                {b.text}
              </p>
            ) : (
              <p key={i} className="mb-1 line-clamp-3 text-[7px] leading-[10px]">
                {b.t === 'li' && '• '}
                {b.text}
              </p>
            ),
          )}
        </div>
      )}
    </div>
  );
}
