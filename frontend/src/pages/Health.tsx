import { useQuery } from '@tanstack/react-query';
import { api } from '../api/drive';
import { Spinner, cx } from '../components/ui';
import { bytes, fullDate, when } from '../lib/format';

/** Admins: is everything running, and what failed lately. */
export function Health() {
  const h = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 30_000 });
  if (h.isLoading || !h.data) return <div className="p-6"><Spinner /></div>;
  const { counts, services, scans, failures } = h.data;
  const up = h.data.uptimeSeconds;
  const stats: [string, string][] = [
    ['People with access', String(counts.users)],
    ['Signed in this week', String(counts.active7)],
    ['Files', String(counts.files)],
    ['Folders', String(counts.folders)],
    ['Storage used', bytes(counts.bytes)],
    ['In trash', bytes(counts.trash)],
    ['Active sign-ins (24 h)', String(counts.sessions)],
    ['Active external links', String(counts.links)],
  ];
  return (
    <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6">
      <h1 className="mb-4 text-[24px] leading-tight font-semibold">Health</h1>
      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-xl border bg-card px-4 py-3">
            <div className="text-[12px] text-muted-foreground">{k}</div>
            <div className="mt-0.5 text-[20px] font-medium tabular">{v}</div>
          </div>
        ))}
      </div>

      <h2 className="mb-2 text-[14px] font-medium">Services</h2>
      <ul className="mb-6 divide-y divide-line rounded-xl border bg-card text-[13px]">
        <Service ok={services.database} name="Database" detail="Postgres" />
        <Service ok={services.storage.ok} name="File storage" detail={`${services.storage.kind === 's3' ? 'SeaweedFS / S3' : 'This computer'} · ${services.storage.where}`} />
        <Service ok={services.scanner.on ? !!services.scanner.ok : null} name="Virus scanner" detail={services.scanner.on ? `ClamAV at ${services.scanner.where}` : 'Off (CLAMAV_HOST is empty)'} neutral={!services.scanner.on} />
        <Service ok={null} name="Sign-in" detail={`MDS auth at ${services.mds}`} neutral />
        <Service ok={null} name="API running for" detail={up > 86400 ? `${Math.floor(up / 86400)} days` : up > 3600 ? `${Math.floor(up / 3600)} hours` : `${Math.floor(up / 60)} minutes`} neutral />
      </ul>

      <h2 className="mb-2 text-[14px] font-medium">Virus scan problems</h2>
      {scans.length === 0 ? (
        <p className="mb-6 text-[13px] text-muted-foreground">None.</p>
      ) : (
        <ul className="mb-6 divide-y divide-line rounded-xl border bg-card text-[13px]">
          {scans.map((s) => (
            <li key={s.id} className="flex gap-3 px-4 py-2">
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className={cx(s.status === 'infected' ? 'text-danger' : 'text-muted-foreground')}>{s.status === 'infected' ? `Blocked: ${s.result}` : s.status === 'pending' ? 'Waiting' : `Could not scan: ${s.result ?? ''}`}</span>
              <span className="text-muted-foreground tabular">{when(s.updatedAt)}</span>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-2 text-[14px] font-medium">Recent failures</h2>
      {failures.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No server errors since the API started.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border bg-card text-[13px]">
          {failures.map((f, i) => (
            <li key={i} className="px-4 py-2">
              <span className="text-muted-foreground tabular" title={fullDate(f.at)}>
                {when(f.at)}
              </span>{' '}
              <span className="font-mono text-[12px]">{f.path}</span>
              <p className="text-danger">{f.message}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Service({ ok, name, detail, neutral }: { ok: boolean | null; name: string; detail: string; neutral?: boolean }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span className={cx('size-2 rounded-full', neutral || ok === null ? 'bg-faint' : ok ? 'bg-primary' : 'bg-danger')} />
      <span className="w-36 font-medium">{name}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{detail}</span>
      {!neutral && ok !== null && <span className={ok ? 'text-primary' : 'text-danger'}>{ok ? 'Working' : 'Down'}</span>}
    </li>
  );
}
