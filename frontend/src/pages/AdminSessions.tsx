import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { Button, Input, Spinner, useToast } from '../components/ui';
import { fullDate, when } from '../lib/format';

/** Admins: every active sign-in (last 30 days), with Sign out for a lost phone or shared computer. */
export function AdminSessions() {
  const qc = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ['all-sessions'], queryFn: api.allSessions });
  const [filter, setFilter] = useState('');
  const f = filter.trim().toLowerCase();
  const rows = (list.data ?? []).filter((s) => !f || s.name.toLowerCase().includes(f) || (s.phone ?? '').includes(f) || s.device.toLowerCase().includes(f));
  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h1 className="text-[24px] leading-tight font-semibold">Sessions</h1>
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by person or device" className="ml-auto w-56" />
      </div>
      <p className="mb-4 max-w-2xl text-[13px] text-muted-foreground">
        Where people are signed in. Sign out ends that one sign-in at once; the person’s other devices stay signed in. To keep someone out everywhere, turn their access off on People. API keys are under API &amp; webhooks.
      </p>
      {list.isLoading ? (
        <Spinner />
      ) : !rows.length ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-[13px] text-muted-foreground">No sign-ins.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-[13px]">
            <thead className="border-b border-line text-left text-[12px] text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Person</th>
                <th className="px-4 py-2 font-medium">Device</th>
                <th className="px-4 py-2 font-medium">IP</th>
                <th className="px-4 py-2 font-medium">Signed in</th>
                <th className="px-4 py-2 font-medium">Last active</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2">
                    {s.name}
                    <span className="block text-[12px] text-muted-foreground">{s.phone}</span>
                  </td>
                  <td className="px-4 py-2">
                    {s.device}
                    {s.personal && <span className="ml-1.5 text-[12px] text-muted-foreground">personal</span>}
                    {s.current && <span className="ml-1.5 rounded bg-primary-soft px-1.5 py-0.5 text-[12px] font-medium text-primary">You, here</span>}
                  </td>
                  <td className="px-4 py-2 font-mono text-[12px] text-muted-foreground">{s.ip ?? '—'}</td>
                  <td className="px-4 py-2 text-muted-foreground tabular" title={fullDate(s.createdAt)}>
                    {when(s.createdAt)}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground tabular" title={fullDate(s.lastSeenAt)}>
                    {when(s.lastSeenAt)}
                  </td>
                  <td className="px-4 py-2 text-right">
                    {!s.current && (
                      <Button
                        variant="ghost"
                        className="text-danger"
                        onClick={async () => {
                          try {
                            await api.adminSignOut(s.id);
                            toast(`Signed ${s.name} out on ${s.device}`);
                            void qc.invalidateQueries({ queryKey: ['all-sessions'] });
                          } catch (e) {
                            toast(errText(e), 'error');
                          }
                        }}
                      >
                        Sign out
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
