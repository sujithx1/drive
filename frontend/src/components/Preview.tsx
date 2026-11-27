import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { useEffect } from 'react';
import { api, download, type Item } from '../api/drive';
import { bytes, fullDate, previewKind } from '../lib/format';
import { FileIcon } from './FileIcon';
import { Button, IconButton, Spinner } from './ui';

/** Opens a file in the browser. ← → step through the files in the list, Esc closes. */
export function Preview({ files, index, onIndex, onClose }: { files: Item[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const item = files[index]!;
  const link = useQuery({ queryKey: ['link', item.id], queryFn: () => api.link(item.id), staleTime: 5 * 60_000 });
  const kind = previewKind(item.mimeType, item.name);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      if (e.key === 'ArrowRight' && index < files.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, files.length, onClose, onIndex]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#111110]/95 text-white">
      <header className="flex h-14 shrink-0 items-center gap-3 px-3 sm:px-4">
        <IconButton label="Close" onClick={onClose} className="text-white/70 hover:bg-white/10 hover:text-white">
          <X size={18} />
        </IconButton>
        <FileIcon item={item} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium">{item.name}</div>
          <div className="text-[12px] text-white/50 tabular">
            {bytes(item.size)} · {fullDate(item.updatedAt)}
          </div>
        </div>
        <Button variant="ghost" className="text-white hover:bg-white/10" onClick={() => download(item).catch(() => {})}>
          <Download size={16} />
          <span className="hidden sm:inline">Download</span>
        </Button>
      </header>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4 sm:px-14">
        {index > 0 && (
          <NavButton side="left" onClick={() => onIndex(index - 1)}>
            <ChevronLeft size={22} />
          </NavButton>
        )}
        {link.isLoading ? (
          <Spinner />
        ) : link.error ? (
          <p className="text-white/70">{(link.error as Error).message}</p>
        ) : (
          <Body kind={kind} url={link.data!.url} item={item} />
        )}
        {index < files.length - 1 && (
          <NavButton side="right" onClick={() => onIndex(index + 1)}>
            <ChevronRight size={22} />
          </NavButton>
        )}
      </div>
    </div>
  );
}

function NavButton({ side, onClick, children }: { side: 'left' | 'right'; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={side === 'left' ? 'Previous file' : 'Next file'}
      className={`absolute top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-white/10 p-2 text-white/80 hover:bg-white/20 sm:block ${side === 'left' ? 'left-3' : 'right-3'}`}
    >
      {children}
    </button>
  );
}

function Body({ kind, url, item }: { kind: ReturnType<typeof previewKind>; url: string; item: Item }) {
  switch (kind) {
    case 'image':
      return <img src={url} alt={item.name} className="max-h-full max-w-full object-contain" />;
    case 'pdf':
      return <iframe src={url} title={item.name} className="h-full w-full max-w-5xl rounded bg-white" />;
    case 'video':
      return <video src={url} controls className="max-h-full max-w-full" />;
    case 'audio':
      return <audio src={url} controls />;
    case 'text':
      return <TextBody url={url} />;
    default:
      return (
        <div className="flex flex-col items-center gap-3 text-center">
          <FileIcon item={item} size={44} />
          <p className="text-[14px] text-white/80">This file type cannot be shown in the browser.</p>
          <Button variant="primary" onClick={() => download(item).catch(() => {})}>
            <Download size={16} /> Download
          </Button>
        </div>
      );
  }
}

const TEXT_LIMIT = 512 * 1024;
function TextBody({ url }: { url: string }) {
  const text = useQuery({
    queryKey: ['text', url],
    queryFn: async () => {
      const res = await fetch(url);
      const blob = await res.blob();
      const cut = blob.size > TEXT_LIMIT;
      return { text: await blob.slice(0, TEXT_LIMIT).text(), cut };
    },
  });
  if (text.isLoading) return <Spinner />;
  return (
    <pre className="h-full w-full max-w-4xl overflow-auto rounded bg-[#1b1b19] p-5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-white/90">
      {text.data?.text}
      {text.data?.cut && '\n\n… (only the first 512 KB is shown; download for the rest)'}
    </pre>
  );
}
