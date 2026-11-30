import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { API_URL } from '../api/client';
import { api, type User } from '../api/drive';
import { Avatar, errText } from '../components/dialogs';
import { Button, Input, Spinner, cx, useToast } from '../components/ui';
import { when } from '../lib/format';
import { getTheme, setTheme, type Theme } from '../lib/theme';

/** Profile & security: your name, theme, and every device where you are signed in. */
export function Account() {
  const qc = useQueryClient();
  const toast = useToast();
  const me = qc.getQueryData<User>(['me'])!;
  const [name, setName] = useState(me.name);
  const [theme, setThemeState] = useState<Theme>(getTheme());
  const sessions = useQuery({ queryKey: ['my-sessions'], queryFn: api.mySessions });

  const saveName = async () => {
    try {
      const r = await api.updateMe(name.trim());
      qc.setQueryData<User>(['me'], { ...me, name: r.name });
      toast('Name saved');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-3 py-5 sm:px-6">
      <h1 className="mb-5 text-[24px] leading-tight font-semibold">Profile &amp; security</h1>

      <section className="mb-6 rounded-xl border bg-card p-4">
        <div className="mb-4 flex items-center gap-3">
          <Avatar name={me.name} size={40} />
          <div className="text-[13px] text-muted-foreground">
            {[me.phone, me.email].filter(Boolean).join(' · ')}
            <span className="block">{me.role === 'admin' ? 'Admin' : 'User'} · signs in with MDS</span>
          </div>
        </div>
        <label className="text-[12px] text-muted-foreground">
          Name (how colleagues see you)
          <span className="mt-1 flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveName()} maxLength={60} />
            <Button variant="primary" disabled={!name.trim() || name.trim() === me.name} onClick={saveName}>
              Save
            </Button>
          </span>
        </label>
      </section>

      <section className="mb-6 rounded-xl border bg-card p-4">
        <h2 className="mb-2 text-[14px] font-medium">Theme</h2>
        <div className="flex gap-2" role="radiogroup" aria-label="Theme">
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <button
              key={t}
              role="radio"
              aria-checked={theme === t}
              onClick={() => {
                setTheme(t);
                setThemeState(t);
              }}
              className={cx('rounded-md border px-4 py-2 text-[13px]', theme === t ? 'border-primary bg-primary-soft text-primary' : 'border-line hover:bg-hover')}
            >
              {t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-muted-foreground">Remembered in this browser only.</p>
      </section>

      <MappedDrive />

      <section className="rounded-xl border bg-card p-4">
        <div className="mb-2 flex items-center gap-3">
          <h2 className="text-[14px] font-medium">Where you are signed in</h2>
          {(sessions.data?.length ?? 0) > 1 && (
            <Button
              className="ml-auto"
              onClick={async () => {
                try {
                  const r = await api.signOutOthers();
                  toast(`Signed out on ${r.signedOut} other device${r.signedOut === 1 ? '' : 's'}`);
                  void qc.invalidateQueries({ queryKey: ['my-sessions'] });
                } catch (e) {
                  toast(errText(e), 'error');
                }
              }}
            >
              Sign out everywhere else
            </Button>
          )}
        </div>
        {sessions.isLoading ? (
          <Spinner />
        ) : (
          <ul className="divide-y divide-line">
            {sessions.data?.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5 text-[13px]">
                <span className="flex-1">
                  {s.device}
                  {s.current && <span className="ml-2 rounded bg-primary-soft px-1.5 py-0.5 text-[12px] font-medium text-primary">This device</span>}
                  {s.personal && <span className="ml-2 text-[12px] text-muted-foreground">Personal device</span>}
                  <span className="block text-[12px] text-muted-foreground">
                    Signed in {when(s.createdAt)} · last active {when(s.lastSeenAt)}
                    {s.ip ? ` · ${s.ip}` : ''}
                  </span>
                </span>
                {!s.current && (
                  <Button
                    variant="ghost"
                    className="text-danger"
                    onClick={async () => {
                      try {
                        await api.signOutSession(s.id);
                        void qc.invalidateQueries({ queryKey: ['my-sessions'] });
                      } catch (e) {
                        toast(errText(e), 'error');
                      }
                    }}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[12px] text-muted-foreground">To sign out here, use Sign out in the account menu. That also ends your MDS sign-in in other MDS apps.</p>
      </section>
    </div>
  );
}

/** Mapped drive (WebDAV): the address and app passwords, when an admin turned it on. */
function MappedDrive() {
  const qc = useQueryClient();
  const toast = useToast();
  const data = useQuery({ queryKey: ['app-passwords'], queryFn: api.appPasswords });
  const [name, setName] = useState('');
  const [made, setMade] = useState<string | null>(null);
  if (!data.data?.enabled) return null;
  const address = API_URL.replace(/\/api\/v1$/, '') + '/dav/';
  return (
    <section className="mb-6 rounded-xl border bg-card p-4">
      <h2 className="mb-1 text-[14px] font-medium">Mapped drive</h2>
      <p className="mb-3 text-[13px] text-muted-foreground">
        Open Drive as a network drive. Windows: File Explorer › This PC › Map network drive. Mac: Finder › Go › Connect to Server. Address: <code className="rounded bg-hover px-1">{address}</code>, user name:{' '}
        <code className="rounded bg-hover px-1">{data.data.login}</code>, password: an app password below (one per device). Files open there without a watermark.
      </p>
      {made && (
        <div className="mb-3 rounded-md border border-primary/40 bg-primary-soft p-3 text-[13px]">
          <p className="mb-1 text-[12px] text-primary">The app password is shown only once.</p>
          <code className="font-mono text-[16px]">{made}</code>
          <button className="ml-3 text-[12px] text-primary hover:underline" onClick={() => setMade(null)}>
            Done
          </button>
        </div>
      )}
      <form
        className="mb-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api.createAppPassword(name.trim());
            setMade(r.password);
            setName('');
            void qc.invalidateQueries({ queryKey: ['app-passwords'] });
          } catch (err) {
            toast(errText(err), 'error');
          }
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Device name, e.g. Office PC" className="max-w-xs" />
        <Button variant="primary" disabled={!name.trim()}>
          Make app password
        </Button>
      </form>
      <ul className="divide-y divide-line">
        {data.data.passwords.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2 text-[13px]">
            <span className="flex-1">
              {p.name}
              <span className="block text-[12px] text-muted-foreground">Made {when(p.createdAt)} · {p.lastUsedAt ? `used ${when(p.lastUsedAt)}` : 'not used yet'}</span>
            </span>
            <Button
              variant="ghost"
              className="text-danger"
              onClick={async () => {
                await api.revokeAppPassword(p.id).catch((e) => toast(errText(e), 'error'));
                void qc.invalidateQueries({ queryKey: ['app-passwords'] });
              }}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
