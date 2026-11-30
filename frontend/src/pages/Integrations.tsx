import { copyText } from '@/lib/utils';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import { API_URL } from '../api/client';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { Button, Dialog, Input, Spinner, cx, useToast } from '../components/ui';
import { fullDate, when } from '../lib/format';

/** Admins: API keys for other systems, and webhooks Drive calls when things happen. */
export function Integrations() {
  return (
    <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6">
      <h1 className="mb-5 text-[24px] leading-tight font-semibold">API keys &amp; webhooks</h1>
      <ApiKeys />
      <Webhooks />
    </div>
  );
}

function Secret({ label, value, onDone }: { label: string; value: string; onDone: () => void }) {
  const toast = useToast();
  return (
    <div className="mb-4 rounded-md border border-primary/40 bg-primary-soft p-3">
      <p className="mb-2 text-[12px] text-primary">{label} It is shown only once.</p>
      <div className="flex gap-2">
        <Input readOnly value={value} onFocus={(e) => e.currentTarget.select()} className="font-mono" />
        <Button variant="primary" onClick={() => copyText(value).then(() => toast('Copied'), () => toast('Could not copy', 'error'))}>
          <Copy size={14} /> Copy
        </Button>
      </div>
      <button className="mt-2 text-[12px] text-primary hover:underline" onClick={onDone}>
        I saved it
      </button>
    </div>
  );
}

function ApiKeys() {
  const qc = useQueryClient();
  const toast = useToast();
  const keys = useQuery({ queryKey: ['api-keys'], queryFn: api.apiKeys });
  const [name, setName] = useState('');
  const [made, setMade] = useState<string | null>(null);
  return (
    <section className="mb-8 rounded-xl border bg-card p-4">
      <h2 className="mb-1 text-[14px] font-medium">API keys</h2>
      <p className="mb-3 max-w-2xl text-[13px] text-muted-foreground">
        Another system can use the Drive API with a key, as the person who made it (same access, same rules). Send it as <code className="rounded bg-hover px-1">Authorization: Bearer drv_…</code> to{' '}
        <code className="rounded bg-hover px-1">{API_URL}</code>.
      </p>
      {made && <Secret label="Copy the key now." value={made} onDone={() => setMade(null)} />}
      <form
        className="mb-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api.createApiKey(name);
            setMade(r.token);
            setName('');
            void qc.invalidateQueries({ queryKey: ['api-keys'] });
          } catch (err) {
            toast(errText(err), 'error');
          }
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="What it is for, e.g. Tally export" className="max-w-sm" />
        <Button variant="primary">
          <Plus size={14} /> Make key
        </Button>
      </form>
      {keys.isLoading ? (
        <Spinner />
      ) : (
        <table className="w-full text-[13px]">
          <tbody>
            {keys.data?.map((k) => (
              <tr key={k.id} className={cx('border-t border-line', k.revokedAt && 'text-faint')}>
                <td className="py-2 pr-3">{k.name}</td>
                <td className="py-2 pr-3 font-mono text-[12px]">{k.prefix}</td>
                <td className="py-2 pr-3 text-muted-foreground">as {k.owner}</td>
                <td className="py-2 pr-3 text-muted-foreground">{k.lastUsedAt ? `used ${when(k.lastUsedAt)}` : 'never used'}</td>
                <td className="py-2 text-right">
                  {k.revokedAt ? (
                    'Revoked'
                  ) : (
                    <Button
                      variant="ghost"
                      className="text-danger"
                      onClick={async () => {
                        await api.revokeApiKey(k.id).catch((e) => toast(errText(e), 'error'));
                        void qc.invalidateQueries({ queryKey: ['api-keys'] });
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Webhooks() {
  const qc = useQueryClient();
  const toast = useToast();
  const hooks = useQuery({ queryKey: ['webhooks'], queryFn: api.webhooks });
  const [url, setUrl] = useState('https://');
  const [events, setEvents] = useState<Set<string>>(new Set(['file.uploaded']));
  const [made, setMade] = useState<string | null>(null);
  const [log, setLog] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['webhooks'] });
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="mb-1 text-[14px] font-medium">Webhooks</h2>
      <p className="mb-3 max-w-2xl text-[13px] text-muted-foreground">
        Drive sends a POST with JSON to your address when something happens. Check it came from Drive: <code className="rounded bg-hover px-1">X-Drive-Signature</code> is{' '}
        <code className="rounded bg-hover px-1">sha256=</code> + the HMAC-SHA256 of <code className="rounded bg-hover px-1">timestamp.body</code> with the secret (timestamp in{' '}
        <code className="rounded bg-hover px-1">X-Drive-Timestamp</code>). Failed calls are tried again after 1, 5, 30, 120 and 360 minutes.
      </p>
      {made && <Secret label="Copy the signing secret now." value={made} onDone={() => setMade(null)} />}
      <div className="mb-4 rounded-md border border-line p-3">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/drive-events" className="mb-2" />
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
          {hooks.data?.events.map((ev) => (
            <label key={ev} className="flex items-center gap-1.5 text-[13px]">
              <input
                type="checkbox"
                className="accent-[var(--primary)]"
                checked={events.has(ev)}
                onChange={() =>
                  setEvents((s) => {
                    const n = new Set(s);
                    if (n.has(ev)) n.delete(ev);
                    else n.add(ev);
                    return n;
                  })
                }
              />
              <code>{ev}</code>
            </label>
          ))}
        </div>
        <Button
          variant="primary"
          disabled={url.length < 12 || !events.size}
          onClick={async () => {
            try {
              const r = await api.createWebhook(url, [...events]);
              setMade(r.secret);
              setUrl('https://');
              refresh();
            } catch (e) {
              toast(errText(e), 'error');
            }
          }}
        >
          <Plus size={14} /> Add webhook
        </Button>
      </div>
      {hooks.isLoading ? (
        <Spinner />
      ) : (
        <ul className="divide-y divide-line">
          {hooks.data?.webhooks.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-2 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[13px]">{h.url}</span>
                <span className="block text-[12px] text-muted-foreground">
                  {h.events.join(', ')}
                  {h.failed ? <span className="text-danger"> · {h.failed} failed</span> : ''}
                  {h.pending ? ` · ${h.pending} waiting` : ''}
                </span>
              </span>
              <label className="flex items-center gap-1.5 text-[12px]">
                <input type="checkbox" className="accent-[var(--primary)]" checked={h.active} onChange={async (e) => (await api.setWebhookActive(h.id, e.target.checked), refresh())} />
                On
              </label>
              <Button variant="ghost" onClick={async () => (await api.testWebhook(h.id), toast('Test sent'), setTimeout(refresh, 1500))}>
                Send test
              </Button>
              <Button variant="ghost" onClick={() => setLog(h.id)}>
                Deliveries
              </Button>
              <Button variant="ghost" className="text-danger" onClick={async () => (await api.deleteWebhook(h.id), refresh())}>
                Delete
              </Button>
            </li>
          ))}
          {hooks.data?.webhooks.length === 0 && <li className="py-2 text-[13px] text-muted-foreground">No webhooks yet.</li>}
        </ul>
      )}
      {log && <DeliveryLog id={log} onClose={() => setLog(null)} />}
    </section>
  );
}

function DeliveryLog({ id, onClose }: { id: string; onClose: () => void }) {
  const rows = useQuery({ queryKey: ['deliveries', id], queryFn: () => api.webhookDeliveries(id), refetchInterval: 5000 });
  return (
    <Dialog wide="xl" title="Deliveries" onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Close</Button>}>
      {rows.isLoading ? (
        <Spinner />
      ) : !rows.data?.length ? (
        <p className="text-[13px] text-muted-foreground">Nothing sent yet.</p>
      ) : (
        <table className="w-full text-[13px]">
          <tbody>
            {rows.data.map((d) => (
              <tr key={d.id} className="border-b border-line last:border-0">
                <td className="py-1.5 pr-2 text-muted-foreground tabular" title={fullDate(d.createdAt)}>
                  {when(d.createdAt)}
                </td>
                <td className="py-1.5 pr-2 font-mono">{d.event}</td>
                <td className={cx('py-1.5 pr-2', d.status === 'delivered' ? 'text-primary' : d.status === 'failed' ? 'text-danger' : 'text-muted-foreground')}>
                  {d.status === 'delivered' ? `Delivered (${d.responseCode})` : d.status === 'failed' ? 'Gave up' : `Waiting · try ${d.attempts + 1}`}
                </td>
                <td className="max-w-56 truncate py-1.5 text-muted-foreground">{d.error}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Dialog>
  );
}
