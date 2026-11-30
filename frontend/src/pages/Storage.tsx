import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { Button, Dialog, Input, Spinner, cx, useToast } from '../components/ui';
import { bytes } from '../lib/format';

/** Admins: places that hold file bytes, which one new uploads use, and moving files between them. */
export function Storage() {
  const qc = useQueryClient();
  const toast = useToast();
  const data = useQuery({ queryKey: ['pools'], queryFn: api.pools, refetchInterval: (q) => (q.state.data?.move.running ? 1500 : false) });
  const [adding, setAdding] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['pools'] });
  const call = async (work: Promise<unknown>, done?: string) => {
    try {
      await work;
      if (done) toast(done);
      refresh();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  if (data.isLoading || !data.data) return <div className="p-6"><Spinner /></div>;
  const { pools, move } = data.data;

  return (
    <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6">
      <div className="mb-2 flex items-center gap-3">
        <h1 className="text-[24px] leading-tight font-semibold">Storage</h1>
        <Button className="ml-auto" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add pool
        </Button>
      </div>
      <p className="mb-4 max-w-2xl text-[13px] text-muted-foreground">
        Pools are places for file bytes: the main storage from .env, plus other disks or SeaweedFS/S3 services you add. New uploads go to the default pool, unless a folder is pinned to another (••• › Storage pool… on the folder).
      </p>
      <div className="mb-6 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-[13px]">
          <thead className="border-b border-line text-left text-[12px] text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">Pool</th>
              <th className="px-4 py-2 font-medium">Where</th>
              <th className="px-4 py-2 font-medium">Files</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {pools.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-0">
                <td className="px-4 py-2">
                  {p.name}
                  {p.isDefault && <span className="ml-2 rounded bg-primary-soft px-1.5 py-0.5 text-[12px] font-medium text-primary">Default</span>}
                  <span className="block text-[12px] text-muted-foreground">{p.kind === 's3' ? 'SeaweedFS / S3' : 'Folder on this computer'}</span>
                </td>
                <td className="max-w-64 truncate px-4 py-2 font-mono text-[12px] text-muted-foreground">{p.where}</td>
                <td className="px-4 py-2 tabular">
                  {p.files} · {bytes(p.bytes)}
                </td>
                <td className={cx('px-4 py-2', p.ok ? 'text-primary' : 'text-danger')}>{p.ok ? 'Working' : 'Not reachable'}</td>
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  {!p.isDefault && (
                    <Button variant="ghost" onClick={() => call(api.setDefaultPool(p.id), `New uploads now go to ${p.name}`)}>
                      Make default
                    </Button>
                  )}
                  {!p.builtIn && p.files === 0 && (
                    <Button variant="ghost" className="text-danger" onClick={() => call(api.removePool(p.id), 'Pool removed')}>
                      Remove
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mb-2 text-[14px] font-medium">Move files between pools</h2>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
        Move every file from
        <select value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-xl border border-line bg-card px-2.5">
          <option value="">choose…</option>
          {pools.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.files})
            </option>
          ))}
        </select>
        to
        <select value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-xl border border-line bg-card px-2.5">
          <option value="">choose…</option>
          {pools.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <Button variant="primary" disabled={!from || !to || from === to || move.running} onClick={() => call(api.movePool(from, to), 'Moving started')}>
          Start
        </Button>
      </div>
      <p className="mb-2 text-[12px] text-muted-foreground">Files are copied one by one; each old copy is deleted once the new one is in place. Drive keeps working meanwhile.</p>
      {(move.running || move.total > 0) && (
        <div className="max-w-xl rounded-xl border border-line bg-card p-3 text-[13px]">
          <div className="mb-1.5 flex justify-between">
            <span>{move.running ? 'Moving…' : 'Last move finished'}</span>
            <span className="tabular">
              {move.done} of {move.total} · {bytes(move.bytes)}
              {move.failed ? <span className="text-danger"> · {move.failed} failed</span> : ''}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-hover">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${move.total ? ((move.done + move.failed) / move.total) * 100 : 0}%` }} />
          </div>
          {move.lastError && <p className="mt-1.5 text-[12px] text-danger">{move.lastError}</p>}
        </div>
      )}
      {adding && <AddPool onClose={() => setAdding(false)} onAdded={refresh} />}
    </div>
  );
}

function AddPool({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<'local' | 's3'>('local');
  const [f, setF] = useState({ name: '', dir: '', endpoint: '', bucket: '', region: 'us-east-1', accessKey: '', secretKey: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (k: keyof typeof f, label: string, type = 'text') => (
    <label className="text-[12px] text-muted-foreground">
      {label}
      <Input type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="mt-1" />
    </label>
  );
  return (
    <Dialog
      wide
      title="Add a storage pool"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy || !f.name}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await api.addPool({ kind, ...f });
                toast('Pool added');
                onAdded();
                onClose();
              } catch (e) {
                setError(errText(e));
                setBusy(false);
              }
            }}
          >
            {busy ? 'Checking…' : 'Add pool'}
          </Button>
        </>
      }
    >
      <div className="mb-3 flex gap-2">
        {(['local', 's3'] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={cx('rounded-md border px-3 py-1.5 text-[13px]', kind === k ? 'border-primary bg-primary-soft text-primary' : 'border-line')}>
            {k === 'local' ? 'Folder on this computer' : 'SeaweedFS / S3'}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">{field('name', 'Name')}</div>
        {kind === 'local' ? (
          <div className="sm:col-span-2">{field('dir', 'Folder (on the server, e.g. /mnt/archive/drive)')}</div>
        ) : (
          <>
            {field('endpoint', 'Address (e.g. http://10.0.0.5:8333)')}
            {field('bucket', 'Bucket')}
            {field('accessKey', 'Access key')}
            {field('secretKey', 'Secret key', 'password')}
            {field('region', 'Region')}
          </>
        )}
      </div>
      <p className="mt-3 text-[12px] text-muted-foreground">Drive writes, reads back and deletes a small test file before saving the pool.</p>
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}
