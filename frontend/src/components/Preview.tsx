import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Download, KeyRound, Lock, Minus, Plus, Printer, Sheet, ShieldAlert, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api, download, type Item } from '../api/drive';
import { bytes, fullDate, previewKind } from '../lib/format';
import { FileIcon } from './FileIcon';
import { Button, IconButton, Spinner, Stamp, useToast } from './ui';
import { RequestAccessDialog, Watermark } from './security';
import { UnlockDialog } from './vault';
import { decryptBytes, keyFor, useVaultState } from '../lib/vault';
import type { Watermark as WM } from '../api/drive';

// pdf.js is large: loaded only when someone opens a PDF.
const PdfViewer = lazy(() => import('./PdfViewer').then((m) => ({ default: m.PdfViewer })));

/** Opens a file in the browser. ← → step through the files in the list, Esc closes. */
export function Preview({ files, index, onIndex, onClose }: { files: Item[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const item = files[index]!;
  const blocked = item.scanStatus === 'infected';
  const link = useQuery({ queryKey: ['link', item.id], queryFn: () => api.link(item.id), staleTime: 5 * 60_000, retry: false, enabled: !blocked });
  const kind = previewKind(item.mimeType, item.name);
  const toast = useToast();
  const caps = link.data?.caps;
  const canPrint = !!caps?.print && (kind === 'image' || kind === 'pdf' || kind === 'text');
  const [printing, setPrinting] = useState(false);
  const [asking, setAsking] = useState(false);

  // Printing: allowed → only the file prints (with its watermark); not allowed → the page prints
  // a notice instead, and Ctrl P is stopped and recorded.
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('previewing');
    html.classList.toggle('no-print', !canPrint);
    return () => html.classList.remove('previewing', 'no-print');
  }, [canPrint]);
  const blockedPrint = () => {
    toast('Printing is not allowed by policy for this file', 'error');
    void api.printBlocked(item.id).catch(() => {});
  };
  const print = () => {
    if (!canPrint) return blockedPrint();
    void api.printed(item.id).catch(() => {});
    if (kind === 'pdf') setPrinting(true); // the PDF viewer draws every page, then prints
    else window.print();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        print();
        return;
      }
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea')) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      if (e.key === 'ArrowRight' && index < files.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0c0e]/92 text-white backdrop-blur-2xl">
      <header className="flex h-16 shrink-0 items-center gap-3 bg-gradient-to-b from-black/60 to-transparent px-3 sm:px-4">
        <IconButton label="Close" onClick={onClose} className="text-white/70 hover:bg-white/10 hover:text-white">
          <X size={18} />
        </IconButton>
        <FileIcon item={item} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium">{item.name}</div>
          <div className="text-[12px] text-white/50 tabular">
            {bytes(item.size)} · {fullDate(item.updatedAt)}
            {item.scanStatus === 'pending' && ' · Virus scan running'}
          </div>
        </div>
        {item.vaultId && (
          <Stamp onDark kind="encrypted" title="Decrypted on your device">
            Vault
          </Stamp>
        )}
        {link.data && !item.vaultId && (
          <span className="hidden items-center gap-1.5 md:flex">
            <Chip>{link.data.role === 'owner' ? 'Owner' : link.data.role === 'editor' ? 'Editor' : 'Viewer'}</Chip>
            {!link.data.downloadUrl && (
              <Stamp
                onDark
                kind={link.data.personal ? 'personal' : 'view-only'}
                title={link.data.personal ? 'You signed in on a personal device: view only, watermarked.' : 'Your organisation does not allow you to download this file.'}
              >
                View only
              </Stamp>
            )}
          </span>
        )}
        {link.data?.role === 'viewer' && (
          <Button variant="ghost" className="text-white hover:bg-white/10" onClick={() => setAsking(true)} title="Request edit access">
            <KeyRound size={16} />
          </Button>
        )}
        {canPrint && (
          <Button variant="ghost" className="text-white hover:bg-white/10" onClick={print} title="Print (Ctrl P)">
            <Printer size={16} />
            <span className="hidden lg:inline">Print</span>
          </Button>
        )}
        {!blocked && (link.data?.downloadUrl || item.vaultId) && (
          <Button variant="ghost" className="text-white hover:bg-white/10" onClick={() => download(item).catch((e: Error) => toast(e.message, 'error'))}>
            <Download size={16} />
            <span className="hidden sm:inline">Download</span>
          </Button>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4 sm:px-14">
        {index > 0 && (
          <NavButton side="left" onClick={() => onIndex(index - 1)}>
            <ChevronLeft size={22} />
          </NavButton>
        )}
        {blocked ? (
          <div className="flex max-w-sm flex-col items-center gap-3 text-center">
            <ShieldAlert size={40} className="text-[#f0786b]" />
            <p className="text-[16px] font-medium">The virus scanner blocked this file</p>
            <p className="text-[13px] text-white/60">It cannot be opened or downloaded. Ask the owner to delete it, and tell IT where it came from.</p>
          </div>
        ) : link.isLoading ? (
          <Spinner />
        ) : link.error ? (
          <p className="text-white/70">{(link.error as Error).message}</p>
        ) : item.vaultId ? (
          <VaultBody item={item} url={link.data!.url} kind={kind} />
        ) : (
          <div className="print-area relative flex h-full w-full items-center justify-center">
            <Body key={item.id} kind={kind} url={link.data!.url} item={item} canDownload={!!link.data!.downloadUrl} printing={printing} onPrinted={() => setPrinting(false)} onClose={onClose} />
            {link.data!.watermark && <Watermark wm={link.data!.watermark as WM} />}
          </div>
        )}
        {index < files.length - 1 && (
          <NavButton side="right" onClick={() => onIndex(index + 1)}>
            <ChevronRight size={22} />
          </NavButton>
        )}
      </div>
      {asking && <RequestAccessDialog item={item} onClose={() => setAsking(false)} />}
    </div>
  );
}

const Chip = ({ children, title }: { children: React.ReactNode; title?: string }) => (
  <span title={title} className="rounded-full bg-white/10 px-2.5 py-0.5 text-[12px] whitespace-nowrap text-white/75">
    {children}
  </span>
);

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

function Body({ kind, url, item, canDownload, printing, onPrinted, onClose }: { kind: ReturnType<typeof previewKind>; url: string; item: Item; canDownload: boolean; printing: boolean; onPrinted: () => void; onClose?: () => void }) {
  switch (kind) {
    case 'image':
      return <ImageViewer url={url} name={item.name} />;
    case 'pdf':
      return (
        <Suspense fallback={<Spinner />}>
          <PdfViewer url={url} printing={printing} onPrinted={onPrinted} />
        </Suspense>
      );
    case 'video':
      return canDownload ? <video src={url} controls className="max-h-full max-w-full" /> : <NoMedia />;
    case 'audio':
      return canDownload ? <audio src={url} controls /> : <NoMedia />;
    case 'text':
      return <TextBody url={url} />;
    default:
      return <CannotShow item={item} canDownload={canDownload} onClose={onClose} />;
  }
}

/**
 * A file the browser cannot show. Excel and CSV files can open as a Drive spreadsheet (a copy
 * is made, like "Open as spreadsheet" in the file menu); anything else offers a download.
 */
function CannotShow({ item, canDownload, onClose }: { item: Item; canDownload: boolean; onClose?: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  const sheet = canDownload && !item.vaultId && /\.(xlsx|xlsm|csv|tsv)$/i.test(item.name);
  const openAsSheet = () => {
    setOpening(true);
    void import('../editors/exporters')
      .then((m) => m.openAsSpreadsheet(item))
      .then((sid) => {
        void qc.invalidateQueries({ queryKey: ['list'] });
        onClose?.();
        void navigate({ to: '/sheet/$sheetId', params: { sheetId: sid } });
      })
      .catch((e: Error) => {
        setOpening(false);
        toast(e.message, 'error');
      });
  };
  return (
    <div className="flex max-w-sm flex-col items-center gap-4 rounded-3xl bg-white/[0.06] px-8 py-10 text-center ring-1 ring-white/10">
      <FileIcon item={item} size={56} />
      <div>
        <p className="text-[16px] font-medium">{sheet ? 'Open this file as a spreadsheet' : 'No preview available'}</p>
        <p className="mt-1 text-[13px] text-white/60">
          {sheet ? 'A copy opens in the Drive spreadsheet editor. The original file stays as it is.' : 'This file type cannot be shown in the browser.'}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {sheet && (
          <Button variant="primary" onClick={openAsSheet} disabled={opening}>
            {opening ? <Spinner className="text-current" /> : <Sheet size={16} />} Open as spreadsheet
          </Button>
        )}
        {canDownload && (
          <Button variant={sheet ? 'outline' : 'primary'} className={sheet ? 'border-white/30 text-white hover:bg-white/10 hover:text-white' : ''} onClick={() => download(item).catch(() => {})}>
            <Download size={16} /> Download
          </Button>
        )}
      </div>
    </div>
  );
}

/** Vault files: fetched scrambled, decrypted in this tab, then shown like any other file. */
function VaultBody({ item, url, kind }: { item: Item; url: string; kind: ReturnType<typeof previewKind> }) {
  const unlocked = useVaultState(item.vaultId);
  const [asking, setAsking] = useState(false);
  const plain = useQuery({
    queryKey: ['vault-plain', item.id, item.updatedAt, unlocked],
    enabled: unlocked,
    staleTime: Infinity,
    gcTime: 60_000,
    queryFn: async () => {
      const key = keyFor(item.vaultId!);
      if (!key) throw new Error('The vault is locked');
      const data = await decryptBytes(await (await fetch(url)).arrayBuffer(), key);
      return URL.createObjectURL(new Blob([data], { type: item.mimeType ?? 'application/octet-stream' }));
    },
  });
  if (!unlocked) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <Lock size={36} className="text-white/60" />
        <p className="text-[14px] text-white/80">This vault is locked.</p>
        <Button variant="primary" onClick={() => setAsking(true)}>
          Unlock
        </Button>
        {asking && <UnlockDialog vaultId={item.vaultId!} name="the vault" onClose={() => setAsking(false)} />}
      </div>
    );
  }
  if (plain.isLoading) return <Spinner />;
  if (plain.error) return <p className="text-white/70">{(plain.error as Error).message}</p>;
  return <Body kind={kind} url={plain.data!} item={item} canDownload printing={false} onPrinted={() => {}} />;
}

/** Video and audio play only for people who may download them (playing is downloading). */
const NoMedia = () => <p className="max-w-sm text-center text-[14px] text-white/70">Video and audio play only if you are allowed to download the file.</p>;

/** Zoom with + − 0 or the buttons; drag to move around a zoomed image. */
function ImageViewer({ url, name }: { url: string; name: string }) {
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const fitScale = () => {
    const el = box.current;
    if (!el || !natural) return 1;
    return Math.min(1, el.clientWidth / natural.w, el.clientHeight / natural.h);
  };
  const scale = zoom === 'fit' ? fitScale() : zoom;
  const change = (f: number) => setZoom(Math.max(0.1, Math.min(8, scale * f)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input')) return;
      if (e.key === '+' || e.key === '=') change(1.25);
      if (e.key === '-') change(0.8);
      if (e.key === '0') setZoom('fit');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="flex h-full w-full flex-col">
      <div className="mx-auto mb-2 flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.08] px-2 py-1 text-[13px]">
        <button aria-label="Zoom out" title="Zoom out (−)" className="rounded-full p-1.5 text-white/80 hover:bg-white/10" onClick={() => change(0.8)}>
          <Minus size={15} />
        </button>
        <span className="w-12 text-center tabular">{Math.round(scale * 100)}%</span>
        <button aria-label="Zoom in" title="Zoom in (+)" className="rounded-full p-1.5 text-white/80 hover:bg-white/10" onClick={() => change(1.25)}>
          <Plus size={15} />
        </button>
        <button className="rounded-full px-2.5 py-1 hover:bg-white/10" onClick={() => setZoom('fit')} title="Fit (0)">
          Fit
        </button>
        <button className="rounded-full px-2.5 py-1 hover:bg-white/10" onClick={() => setZoom(1)}>
          100%
        </button>
      </div>
      <div
        ref={box}
        className={`flex min-h-0 flex-1 overflow-auto ${zoom !== 'fit' && scale > fitScale() ? 'cursor-grab active:cursor-grabbing' : ''}`}
        onWheel={(e) => {
          if (!e.ctrlKey) return;
          e.preventDefault();
          change(e.deltaY < 0 ? 1.1 : 0.9);
        }}
        onPointerDown={(e) => {
          const el = box.current!;
          drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !box.current) return;
          box.current.scrollLeft = d.left - (e.clientX - d.x);
          box.current.scrollTop = d.top - (e.clientY - d.y);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
      >
        <img
          src={url}
          alt={name}
          draggable={false}
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={natural ? { width: natural.w * scale, height: natural.h * scale, maxWidth: 'none' } : { maxWidth: '100%', maxHeight: '100%' }}
          className="m-auto shrink-0 select-none"
        />
      </div>
    </div>
  );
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
    <pre className="h-full w-full max-w-4xl overflow-auto rounded-2xl bg-white/[0.06] p-5 font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-white/90">
      {text.data?.text}
      {text.data?.cut && '\n\n… (only the first 512 KB is shown; download for the rest)'}
    </pre>
  );
}
