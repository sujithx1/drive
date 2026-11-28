import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { api } from '../api/drive';
import { FileIcon } from '../components/FileIcon';
import { Watermark } from '../components/security';
import { Button, Input, Spinner, Stamp } from '../components/ui';
import { bytes, fullDate, previewKind } from '../lib/format';

const PdfViewer = lazy(() => import('../components/PdfViewer').then((m) => ({ default: m.PdfViewer })));

/** /x/:token — what someone outside the company sees: one file, view only, watermarked. */
export function PublicLink({ token }: { token: string }) {
  const [email, setEmail] = useState('');
  const open = useMutation({ mutationFn: (e?: string) => api.openExternal(token, e) });
  useEffect(() => {
    open.mutate(undefined);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  // Printing is not part of a view link.
  useEffect(() => {
    document.documentElement.classList.add('previewing', 'no-print');
    return () => document.documentElement.classList.remove('previewing', 'no-print');
  }, []);

  const err = open.error as (Error & { code?: string }) | null;
  const d = open.data;
  const kind = d ? previewKind(d.mimeType, d.name) : 'none';

  return (
    <div className="flex h-full flex-col bg-[#111110] text-white">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/10 px-4">
        <img src="/favicon.svg" alt="" className="size-6" />
        {d ? (
          <>
            <FileIcon item={{ type: 'file', mimeType: d.mimeType }} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-medium">{d.name}</div>
              <div className="text-[12px] text-white/50">
                Shared with a link{d.label ? ` · ${d.label}` : ''} · expires {fullDate(d.expiresAt)} · {bytes(d.size)}
              </div>
            </div>
            <Stamp onDark kind="watermarked" title="View only: every page carries a watermark">
              Watermarked
            </Stamp>
          </>
        ) : (
          <span className="text-[14px] font-medium">Drive</span>
        )}
      </header>
      <main className="relative flex min-h-0 flex-1 items-center justify-center p-4">
        {open.isPending ? (
          <Spinner />
        ) : err?.code === 'EMAIL_REQUIRED' || (err && /email/i.test(err.message) && !d) ? (
          <form
            className="w-full max-w-sm rounded-lg bg-white/5 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.includes('@')) open.mutate(email);
            }}
          >
            <p className="mb-1 text-[16px] font-medium">Enter your email address</p>
            <p className="mb-4 text-[13px] text-white/60">{err.message}</p>
            <Input autoFocus type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className="mb-3 border-white/20 bg-white/10 text-white" />
            <Button variant="primary" className="w-full" disabled={!email.includes('@')}>
              Open file
            </Button>
          </form>
        ) : err ? (
          <div className="max-w-sm text-center">
            <p className="text-[16px] font-medium">Link unavailable</p>
            <p className="mt-1 text-[13px] text-white/60">{err.message}</p>
          </div>
        ) : d ? (
          <div className="print-area relative flex h-full w-full items-center justify-center" onContextMenu={(e) => e.preventDefault()}>
            {kind === 'image' ? (
              <img src={d.url} alt={d.name} draggable={false} className="max-h-full max-w-full select-none object-contain" />
            ) : kind === 'pdf' ? (
              <Suspense fallback={<Spinner />}>
                <PdfViewer url={d.url} />
              </Suspense>
            ) : (
              <TextFile url={d.url} />
            )}
            <Watermark wm={{ name: 'Shared by link', contact: email || d.label || 'External viewer', code: d.code }} />
          </div>
        ) : null}
      </main>
    </div>
  );
}

function TextFile({ url }: { url: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    fetch(url)
      .then((r) => r.text())
      .then((t) => setText(t.slice(0, 512 * 1024)));
  }, [url]);
  if (text === null) return <Spinner />;
  return <pre className="h-full w-full max-w-4xl overflow-auto rounded bg-[#1b1b19] p-5 font-mono text-[13px] whitespace-pre-wrap text-white/90">{text}</pre>;
}
