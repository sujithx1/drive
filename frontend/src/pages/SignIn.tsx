import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { getSession } from '../api/client';
import { api } from '../api/drive';
import { FileIcon } from '../components/FileIcon';
import { Checkbox } from '../components/shadcn/checkbox';
import { Label } from '../components/shadcn/label';
import { Button, Spinner, Stamp } from '../components/ui';

export const CALLBACK_PATH = '/auth/callback';

/** "Sign in with MDS": phone + OTP on the MDS page, then back to /auth/callback. */
export function SignIn() {
  const { r } = useSearch({ from: '/sign-in' });
  const config = useQuery({ queryKey: ['auth-config'], queryFn: api.config, retry: 1 });
  const [going, setGoing] = useState(false);
  const [personal, setPersonal] = useState(false);

  useEffect(() => {
    if (getSession()) window.location.replace(r || '/');
  }, [r]);

  const go = () => {
    if (!config.data) return;
    setGoing(true);
    try {
      if (personal) sessionStorage.setItem('drive:personal', '1');
      else sessionStorage.removeItem('drive:personal');
    } catch {
      /* ignore */
    }
    const back = new URL(CALLBACK_PATH, window.location.origin);
    if (r) back.searchParams.set('r', r);
    const u = new URL(config.data.mdsLoginUrl);
    u.searchParams.set('client_id', config.data.clientId);
    u.searchParams.set('redirect_uri', back.toString());
    u.searchParams.set('state', 'drive');
    window.location.assign(u.toString());
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col p-6 sm:p-10">
        <div className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-9" />
          <div className="grid leading-tight">
            <span className="text-[16px] font-semibold">Drive</span>
            <span className="text-[12px] text-muted-foreground">MDS company files</span>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-[36px] leading-tight font-normal">Sign in</h1>
          <p className="mt-2 mb-8 text-[14px] text-muted-foreground">Use your MDS account. We'll send a one-time code to your phone.</p>
          {config.error ? (
            <p className="rounded-lg border border-destructive/30 bg-danger-soft px-3 py-2.5 text-[13px] text-danger">{(config.error as Error).message}</p>
          ) : (
            <div className="flex flex-col gap-4">
              <Label
                htmlFor="personal"
                className="flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-4 font-normal transition-colors hover:bg-accent has-[[data-state=checked]]:border-transparent has-[[data-state=checked]]:bg-primary-soft"
              >
                <Checkbox id="personal" checked={personal} onCheckedChange={(v) => setPersonal(v === true)} className="mt-0.5" />
                <span className="grid gap-1">
                  <span className="text-[13px] font-medium">This is a personal device</span>
                  <span className="text-[12px] leading-relaxed text-muted-foreground">Your own phone or computer: view only, no downloads, everything you open is watermarked.</span>
                </span>
              </Label>
              <Button variant="primary" className="h-10 w-full" disabled={!config.data || going} onClick={go}>
                {going || config.isLoading ? <Spinner className="text-primary-foreground" /> : 'Sign in with MDS'}
              </Button>
            </div>
          )}
        </div>

        <p className="text-[12px] text-muted-foreground">Only active MDS staff accounts can sign in.</p>
      </div>

      <SignInPreview />
    </div>
  );
}

/** The right half on large screens: a calm preview of Drive itself, with its protection stamps. */
function SignInPreview() {
  const rows: { name: string; meta: string; item: { type: 'file' | 'folder' | 'sheet' | 'doc'; mimeType?: string; vaultId?: string }; stamp?: { kind: 'watermarked' | 'view-only' | 'encrypted'; text: string } }[] = [
    { name: 'GST returns FY 2025-26', meta: 'Sheet · edited 2 h ago', item: { type: 'sheet' }, stamp: { kind: 'view-only', text: 'View only' } },
    { name: 'Vendor contract — Q3.pdf', meta: 'PDF · 1.2 MB', item: { type: 'file', mimeType: 'application/pdf' }, stamp: { kind: 'watermarked', text: 'Watermarked' } },
    { name: 'Payroll', meta: 'Folder · 48 files', item: { type: 'folder', vaultId: 'v' }, stamp: { kind: 'encrypted', text: 'Encrypted vault' } },
    { name: 'Site photos — November', meta: 'Folder · 312 files', item: { type: 'folder' } },
    { name: 'Monthly review notes', meta: 'Document · edited yesterday', item: { type: 'doc' } },
  ];
  return (
    <div className="relative m-4 hidden overflow-hidden rounded-2xl bg-card lg:flex lg:flex-col lg:justify-center lg:p-12 xl:p-16">
      <div className="max-w-xl">
        <h2 className="text-[32px] leading-tight font-normal">Company files, kept in order</h2>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted-foreground">
          Share with the right people, watermark what leaves, and keep every open on the record.
        </p>
      </div>
      <div className="mt-10 w-full max-w-xl">
        <div className="mb-2 flex h-9 items-center gap-2 px-4 text-[13px] text-muted-foreground">
          <span className="font-medium text-foreground">My drive</span>
          <span>/</span>
          <span>Accounts</span>
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.name} className="flex h-14 items-center gap-4 border-b px-4 first:rounded-t-lg first:bg-primary-soft first:text-primary-soft-foreground">
              <FileIcon item={{ mimeType: r.item.mimeType ?? null, ...r.item }} size={22} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-medium">{r.name}</div>
                <div className="text-[13px] text-muted-foreground">{r.meta}</div>
              </div>
              {r.stamp && (
                <Stamp kind={r.stamp.kind}>{r.stamp.text}</Stamp>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
