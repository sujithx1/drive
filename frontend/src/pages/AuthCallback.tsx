import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { clearSession, setSession } from '../api/client';
import { api } from '../api/drive';
import { Spinner } from '../components/ui';

/** MDS sends the person back here with ?app_session_id. Keep it, let the API check it, go on. */
export function AuthCallback() {
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const params = new URLSearchParams(window.location.search);
    const id = params.get('app_session_id') ?? params.get('session_id');
    const back = params.get('r');
    const safeBack = back && back.startsWith('/') && !back.startsWith('//') ? back : '/';
    if (!id) {
      setError(params.get('error') ?? 'MDS did not send a sign-in session. Try again.');
      return;
    }
    setSession(id);
    let personal = false;
    try {
      personal = sessionStorage.getItem('drive:personal') === '1';
      sessionStorage.removeItem('drive:personal');
    } catch {
      /* ignore */
    }
    api
      .startSession(personal)
      .then((user) => {
        qc.setQueryData(['me'], user);
        window.location.replace(safeBack);
      })
      .catch((e: Error) => {
        clearSession();
        setError(e.message);
      });
  }, [qc]);

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      {error ? (
        <div className="max-w-sm text-center">
          <p className="text-[16px] font-medium">Could not sign you in</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{error}</p>
          <Link to="/sign-in" search={{ r: undefined }} className="mt-4 inline-block text-[13px] text-primary hover:underline">
            Try again
          </Link>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-[14px] text-muted-foreground">
          <Spinner /> Signing you in…
        </div>
      )}
    </div>
  );
}
