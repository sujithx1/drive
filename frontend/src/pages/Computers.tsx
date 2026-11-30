import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Laptop, MonitorOff } from 'lucide-react';
import { useState } from 'react';
import { API_URL } from '../api/client';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { Button, IconButton, Input, Spinner, cx, useToast } from '../components/ui';
import { when } from '../lib/format';
import { copyText } from '@/lib/utils';

/**
 * Computers: Drive as a network drive (the mapped drive, WebDAV at /dav/). Each computer signs in
 * with your phone number and its own app password, so one can be cut off without touching the rest.
 */
export function Computers() {
  const qc = useQueryClient();
  const toast = useToast();
  const data = useQuery({ queryKey: ['app-passwords'], queryFn: api.appPasswords });
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ name: string; password: string } | null>(null);
  const [os, setOs] = useState<'windows' | 'mac'>(() => (/Mac/i.test(navigator.userAgent) ? 'mac' : 'windows'));
  const address = API_URL.replace(/\/api\/v1$/, '') + '/dav/';
  const copy = (text: string, what: string) => copyText(text).then(() => toast(`${what} copied`), () => toast('Could not copy', 'error'));

  if (data.isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }
  const d = data.data;

  return (
    <div className="px-4 pb-8 sm:px-6">
      <div className="flex min-h-16 items-center pt-2">
        <h1 className="px-2 text-[24px] leading-tight font-semibold">Computers</h1>
      </div>
      <p className="mb-6 max-w-2xl px-2 text-[14px] text-muted-foreground">
        Open Drive as a network drive in File Explorer or Finder. Each computer signs in with its own app password, so you can disconnect one without affecting the others.
      </p>

      {!d?.enabled ? (
        <div className="flex max-w-2xl items-start gap-4 rounded-2xl bg-muted p-5">
          <MonitorOff size={24} className="mt-0.5 shrink-0 text-muted-foreground" />
          <div>
            <p className="text-[15px] font-medium">The mapped drive is off for you</p>
            <p className="mt-1 text-[14px] text-muted-foreground">Ask an admin to turn on Mapped drive for you on the People page. Then you can connect your computers here.</p>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section>
            <h2 className="mb-2 px-2 text-[16px] font-medium">Your computers</h2>
            {d.passwords.length ? (
              <ul className="grid gap-2">
                {d.passwords.map((p) => (
                  <li key={p.id} className="flex items-center gap-4 rounded-2xl bg-muted py-3 pr-2 pl-4">
                    <Laptop size={24} className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{p.name}</span>
                      <span className="text-[12px] text-muted-foreground">
                        {p.lastUsedAt ? `Last connected ${when(p.lastUsedAt)}` : 'Not connected yet'} · added {when(p.createdAt)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      className="text-danger"
                      onClick={async () => {
                        await api.revokeAppPassword(p.id).catch((e) => toast(errText(e), 'error'));
                        void qc.invalidateQueries({ queryKey: ['app-passwords'] });
                        toast(`${p.name} disconnected`);
                      }}
                    >
                      Disconnect
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl border-2 border-dashed px-4 py-10 text-center text-[14px] text-muted-foreground">No computers yet. Connect one with the steps on the right.</p>
            )}
          </section>

          <section className="rounded-2xl border p-5">
            <h2 className="text-[16px] font-medium">Connect a computer</h2>
            <form
              className="mt-4 flex flex-wrap gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const r = await api.createAppPassword(name.trim());
                  setMade({ name: name.trim(), password: r.password });
                  setName('');
                  void qc.invalidateQueries({ queryKey: ['app-passwords'] });
                } catch (err) {
                  toast(errText(err), 'error');
                }
              }}
            >
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Computer name, e.g. Office PC" className="max-w-xs flex-1" />
              <Button variant="primary" disabled={!name.trim()}>
                Make a password
              </Button>
            </form>
            {made && (
              <div className="mt-3 rounded-xl bg-primary-soft p-4 text-primary-soft-foreground">
                <p className="text-[13px]">Password for {made.name}, shown only once. Use it in step 3.</p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="font-mono text-[18px] break-all">{made.password}</code>
                  <IconButton label="Copy password" className="size-8 text-current" onClick={() => void copy(made.password, 'Password')}>
                    <Copy size={16} />
                  </IconButton>
                </div>
              </div>
            )}

            <div className="mt-5 flex w-fit rounded-full border border-faint p-0.5" role="tablist">
              {(['windows', 'mac'] as const).map((o) => (
                <button key={o} role="tab" aria-selected={os === o} onClick={() => setOs(o)} className={cx('h-8 rounded-full px-4 text-[14px] font-medium transition-colors', os === o ? 'bg-primary-soft text-primary-soft-foreground' : 'text-muted-foreground hover:bg-accent')}>
                  {o === 'windows' ? 'Windows' : 'Mac'}
                </button>
              ))}
            </div>
            <ol className="mt-4 grid gap-3 text-[14px]">
              <Step n={1}>{os === 'windows' ? 'Open File Explorer, right-click This PC and choose Map network drive.' : 'In Finder, choose Go › Connect to Server (⌘K).'}</Step>
              <Step n={2}>
                {os === 'windows' ? 'Folder:' : 'Server address:'} <Value text={address} onCopy={() => void copy(address, 'Address')} />
                {os === 'windows' && ' Tick "Connect using different credentials".'}
              </Step>
              <Step n={3}>
                Sign in as <Value text={d.login ?? ''} onCopy={() => void copy(d.login ?? '', 'User name')} /> with the password you made above{os === 'mac' && ' (choose Registered User)'}.
              </Step>
            </ol>
            {address.startsWith('http://') && os === 'windows' && (
              <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground">
                Windows connects to network drives only over https by default. Use the https address of this Drive, or ask IT to allow it.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-medium">{n}</span>
      <span className="pt-0.5 leading-relaxed">{children}</span>
    </li>
  );
}

function Value({ text, onCopy }: { text: string; onCopy: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-2 align-middle">
      <code className="truncate font-mono text-[13px]">{text}</code>
      <button type="button" aria-label={`Copy ${text}`} title="Copy" onClick={onCopy} className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground">
        <Copy size={13} />
      </button>
    </span>
  );
}
