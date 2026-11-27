import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { getSession } from '../api/client';
import { api } from '../api/drive';
import { Button, Spinner } from '../components/ui';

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
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="text-[20px] font-semibold tracking-tight">Drive</span>
        </div>
        <h1 className="text-[22px] font-semibold tracking-tight">Sign in</h1>
        <p className="mt-1 mb-6 text-[14px] text-muted">Use your MDS account. You'll get a one-time code on your phone.</p>
        {config.error ? (
          <p className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{(config.error as Error).message}</p>
        ) : (
          <>
            <label className="mb-4 flex cursor-pointer items-start gap-2.5 rounded-md border border-line bg-panel p-3 text-[13px]">
              <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
              <span>
                This is a personal device
                <span className="block text-[12px] text-muted">Your own phone or computer: view only, no downloads, everything you open is watermarked.</span>
              </span>
            </label>
            <Button variant="primary" className="h-11 w-full text-[14px]" disabled={!config.data || going} onClick={go}>
              {going || config.isLoading ? <Spinner className="border-white/40 border-t-white" /> : 'Sign in with MDS'}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
