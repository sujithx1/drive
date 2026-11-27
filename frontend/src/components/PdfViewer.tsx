import { ChevronDown, ChevronUp, Minus, Plus, Search, X } from 'lucide-react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Spinner } from './ui';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Doc = pdfjs.PDFDocumentProxy;

/**
 * PDF pages drawn in the browser: zoom, fit to width, page number, previous/next and Find.
 * Pages are drawn only when they scroll into view, so long PDFs open quickly.
 */
export function PdfViewer({ url, printing, onPrinted }: { url: string; printing?: boolean; onPrinted?: () => void }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  const [scale, setScale] = useState<number | 'fit'>('fit');
  const [baseWidth, setBaseWidth] = useState(612);
  const [page, setPage] = useState(1);
  const [findOpen, setFindOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [hits, setHits] = useState<number[]>([]); // page numbers with a match, one entry per match
  const [hit, setHit] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const texts = useRef(new Map<number, string>());

  useEffect(() => {
    let cancelled = false;
    const task = pdfjs.getDocument({ url, disableRange: true });
    task.promise.then(
      async (d) => {
        if (cancelled) return;
        const first = await d.getPage(1);
        setBaseWidth(first.getViewport({ scale: 1 }).width);
        setDoc(d);
      },
      (e: Error) => !cancelled && setError(e.message || 'This PDF could not be opened'),
    );
    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  // Printing draws every page first (they are drawn lazily otherwise), then opens the print dialog.
  const drawn = useRef(new Set<number>());
  const onDrawn = useCallback(
    (n: number) => {
      drawn.current.add(n);
      if (printing && doc && drawn.current.size >= doc.numPages) {
        setTimeout(() => {
          window.print();
          onPrinted?.();
        }, 100);
      }
    },
    [printing, doc, onPrinted],
  );
  useEffect(() => {
    if (printing && doc && drawn.current.size >= doc.numPages) onDrawn(1);
  }, [printing]); // eslint-disable-line react-hooks/exhaustive-deps

  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const actual = scale === 'fit' ? Math.max(0.3, Math.min(3, (width - 48) / baseWidth)) : scale;
  const zoom = (f: number) => setScale(Math.max(0.3, Math.min(4, actual * f)));

  const goTo = useCallback((n: number) => {
    box.current?.querySelector(`[data-page="${n}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []);

  // Keys: + − 0, Ctrl F, F3 / Enter for the next match.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if ((e.target as HTMLElement | null)?.closest?.('input')) return;
      if (e.key === '+' || e.key === '=') zoom(1.2);
      if (e.key === '-') zoom(1 / 1.2);
      if (e.key === '0') setScale('fit');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const textOf = async (n: number) => {
    if (!doc) return '';
    if (!texts.current.has(n)) {
      const content = await (await doc.getPage(n)).getTextContent();
      texts.current.set(n, content.items.map((i) => ('str' in i ? i.str : '')).join(' ').toLowerCase());
    }
    return texts.current.get(n)!;
  };

  const find = async (q: string) => {
    setTerm(q);
    const t = q.trim().toLowerCase();
    if (!doc || t.length < 2) return setHits([]);
    const found: number[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const text = await textOf(n);
      for (let i = text.indexOf(t); i >= 0; i = text.indexOf(t, i + t.length)) found.push(n);
    }
    setHits(found);
    setHit(0);
    if (found[0]) goTo(found[0]);
  };
  const step = (d: number) => {
    if (!hits.length) return;
    const next = (hit + d + hits.length) % hits.length;
    setHit(next);
    goTo(hits[next]!);
  };

  if (error) return <p className="text-white/70">{error}</p>;

  return (
    <div className="flex h-full w-full flex-col">
      <div className="mx-auto mb-2 flex shrink-0 items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[13px] text-white">
        <ToolButton label="Zoom out" onClick={() => zoom(1 / 1.2)}>
          <Minus size={15} />
        </ToolButton>
        <span className="w-12 text-center tabular">{Math.round(actual * 100)}%</span>
        <ToolButton label="Zoom in" onClick={() => zoom(1.2)}>
          <Plus size={15} />
        </ToolButton>
        <button onClick={() => setScale('fit')} className="rounded px-2 py-1 hover:bg-white/10">
          Fit
        </button>
        <span className="mx-2 h-4 w-px bg-white/20" />
        <ToolButton label="Previous page" onClick={() => goTo(Math.max(1, page - 1))}>
          <ChevronUp size={15} />
        </ToolButton>
        <span className="tabular">
          {page} / {doc?.numPages ?? '…'}
        </span>
        <ToolButton label="Next page" onClick={() => goTo(Math.min(doc?.numPages ?? 1, page + 1))}>
          <ChevronDown size={15} />
        </ToolButton>
        <span className="mx-2 h-4 w-px bg-white/20" />
        {findOpen ? (
          <span className="flex items-center gap-1">
            <input
              autoFocus
              value={term}
              onChange={(e) => void find(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setFindOpen(false);
                  void find('');
                }
              }}
              placeholder="Find in PDF"
              aria-label="Find in PDF"
              className="h-7 w-36 rounded bg-white/10 px-2 text-white placeholder:text-white/40 focus:outline-none"
            />
            <span className="w-14 text-center text-[12px] text-white/60 tabular">{term.trim().length >= 2 ? (hits.length ? `${hit + 1} of ${hits.length}` : 'none') : ''}</span>
            <ToolButton label="Previous match" onClick={() => step(-1)}>
              <ChevronUp size={15} />
            </ToolButton>
            <ToolButton label="Next match" onClick={() => step(1)}>
              <ChevronDown size={15} />
            </ToolButton>
            <ToolButton
              label="Close find"
              onClick={() => {
                setFindOpen(false);
                void find('');
              }}
            >
              <X size={15} />
            </ToolButton>
          </span>
        ) : (
          <ToolButton label="Find (Ctrl F)" onClick={() => setFindOpen(true)}>
            <Search size={15} />
          </ToolButton>
        )}
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-auto">
        {!doc ? (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 pb-6">
            {Array.from({ length: doc.numPages }, (_, i) => (
              <PdfPage key={i} doc={doc} n={i + 1} scale={actual} term={term.trim().length >= 2 ? term.trim().toLowerCase() : ''} onVisible={setPage} root={box} forceDraw={!!printing} onDrawn={onDrawn} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PdfPage({ doc, n, scale, term, onVisible, root, forceDraw, onDrawn }: { doc: Doc; n: number; scale: number; term: string; onVisible: (n: number) => void; root: React.RefObject<HTMLDivElement | null>; forceDraw: boolean; onDrawn: (n: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textBox = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [seen, setSeen] = useState(n <= 2);
  useEffect(() => {
    if (forceDraw) setSeen(true);
  }, [forceDraw]);

  useEffect(() => {
    void doc.getPage(n).then((p) => {
      const v = p.getViewport({ scale });
      setSize({ w: v.width, h: v.height });
    });
  }, [doc, n, scale]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          if (e.intersectionRatio > 0.4) onVisible(n);
        }
      },
      { root: root.current, threshold: [0, 0.4], rootMargin: '400px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [n, onVisible, root]);

  useEffect(() => {
    if (!seen || !size) return;
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;
    void (async () => {
      const p = await doc.getPage(n);
      if (cancelled || !canvas.current || !textBox.current) return;
      const v = p.getViewport({ scale });
      const ratio = window.devicePixelRatio || 1;
      const c = canvas.current;
      c.width = Math.floor(v.width * ratio);
      c.height = Math.floor(v.height * ratio);
      c.style.width = `${v.width}px`;
      c.style.height = `${v.height}px`;
      const ctx = c.getContext('2d')!;
      task = p.render({ canvasContext: ctx, viewport: v, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      await task.promise.catch(() => {});
      if (cancelled) return;
      // Text layer: makes text selectable and lets Find mark matches.
      const tb = textBox.current;
      tb.replaceChildren();
      tb.style.setProperty('--scale-factor', String(scale));
      const layer = new pdfjs.TextLayer({ textContentSource: await p.getTextContent(), container: tb, viewport: v });
      await layer.render().catch(() => {});
      tb.dataset.ready = '1';
      tb.dispatchEvent(new Event('ready'));
      onDrawn(n);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, n, scale, seen, size]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mark spans that contain the search term.
  useEffect(() => {
    const tb = textBox.current;
    if (!tb) return;
    const mark = () => tb.querySelectorAll('span').forEach((s) => s.classList.toggle('hit', !!term && (s.textContent ?? '').toLowerCase().includes(term)));
    mark();
    tb.addEventListener('ready', mark);
    return () => tb.removeEventListener('ready', mark);
  }, [term]);

  return (
    <div ref={wrap} data-page={n} className="relative bg-white shadow-lg" style={size ? { width: size.w, height: size.h } : { width: 600, height: 800 }}>
      <canvas ref={canvas} className="block" />
      <div ref={textBox} className="pdf-text" />
    </div>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="rounded p-1.5 text-white/80 hover:bg-white/10 hover:text-white">
      {children}
    </button>
  );
}
