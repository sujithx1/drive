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
        <h1 className="text-[18px] font-semibold tracking-tight">Sessions</h1>
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by person or device" className="ml-auto w-56" />
      </div>
      <p className="mb-4 max-w-2xl text-[13px] text-muted">
        Where people are signed in. Sign out ends that one sign-in at once; the person’s other devices stay signed in. To keep someone out everywhere, turn their access off on People. API keys are under API &amp; webhooks.
      </p>
      {list.isLoading ? (
        <Spinner />
      ) : !rows.length ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-[13px] text-muted">No sign-ins.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-panel">
          <table className="w-full text-[13px]">
            <thead className="border-b border-line text-left text-[12px] text-muted">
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
                    <span className="block text-[12px] text-muted">{s.phone}</span>
                  </td>
                  <td className="px-4 py-2">
                    {s.device}
                    {s.personal && <span className="ml-1.5 text-[11px] text-muted">personal</span>}
                    {s.current && <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">You, here</span>}
                  </td>
                  <td className="px-4 py-2 font-mono text-[12px] text-muted">{s.ip ?? '—'}</td>
                  <td className="px-4 py-2 text-muted tabular" title={fullDate(s.createdAt)}>
                    {when(s.createdAt)}
                  </td>
                  <td className="px-4 py-2 text-muted tabular" title={fullDate(s.lastSeenAt)}>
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
