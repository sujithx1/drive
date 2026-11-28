import { useQueryClient } from '@tanstack/react-query';
import { Lock, LockOpen } from 'lucide-react';
import { useState } from 'react';
import { api, type Item } from '../api/drive';
import { createVaultKey, keyFor, lockVault, openVaultKey, passphraseStrength, rememberKey, useVaultState } from '../lib/vault';
import { errText } from './dialogs';
import { Button, Dialog, Input, cx, useToast } from './ui';

/** Make an empty folder a vault (owner only). */
export function MakeVaultDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const strength = passphraseStrength(pass);
  const ok = strength.score >= 1 && pass === again && sure;

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      const { stored, key } = await createVaultKey(pass);
      await api.makeVault(item.id, stored);
      rememberKey(item.id, key);
      void qc.invalidateQueries({ queryKey: ['list'] });
      toast('Vault made. It is unlocked in this tab.');
      onClose();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      wide
      title={`Make “${item.name}” a vault`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!ok || busy} onClick={make}>
            {busy ? 'Making vault…' : 'Make vault'}
          </Button>
        </>
      }
    >
      <ul className="mb-4 list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
        <li>Files are locked and unlocked in your browser. The server keeps only scrambled data.</li>
        <li>
          <strong className="font-medium text-danger">A lost passphrase means lost files.</strong> Nobody, not even an admin, can open them without it.
        </li>
        <li>Everyone who uses the vault types the same passphrase. Give it to them yourself, not in the same message as the share.</li>
        <li>Vaults hold uploaded files only (up to 500 MB each): no folders or links, no moving in or out, no preview on the server, no virus scan, no external links, no mapped drive.</li>
      </ul>
      <label className="mb-3 block text-[12px] text-muted-foreground">
        Passphrase (at least 12 characters; four or five random words work well)
        <Input autoFocus type="password" value={pass} onChange={(e) => setPass(e.target.value)} className="mt-1" autoComplete="new-password" />
      </label>
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-1.5 flex-1 gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className={cx('flex-1 rounded-full', strength.score > i ? (strength.score === 1 ? 'bg-[#c99a2e]' : 'bg-primary') : 'bg-hover')} />
          ))}
        </div>
        <span className="w-20 text-right text-[12px] text-muted-foreground">{pass ? strength.label : ''}</span>
      </div>
      <label className="mb-3 block text-[12px] text-muted-foreground">
        Confirm passphrase
        <Input type="password" value={again} onChange={(e) => setAgain(e.target.value)} className="mt-1" autoComplete="new-password" />
        {again && again !== pass && <span className="mt-1 block text-danger">The two passphrases are not the same</span>}
      </label>
      <label className="flex cursor-pointer items-start gap-2 text-[13px]">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5 accent-[var(--primary)]" />I understand that if the passphrase is lost, the files in this vault cannot be recovered.
      </label>
      {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}

export function UnlockDialog({ vaultId, name, onClose }: { vaultId: string; name: string; onClose: () => void }) {
  const toast = useToast();
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const unlock = async () => {
    setBusy(true);
    setError('');
    try {
      const info = await api.vaultInfo(vaultId);
      rememberKey(vaultId, await openVaultKey(pass, info));
      toast('Vault unlocked in this tab');
      onClose();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Unlock “${name}”`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!pass || busy} onClick={unlock}>
            {busy ? 'Checking…' : 'Unlock'}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted-foreground">Type the vault passphrase. It is checked on this device and never sent to the server. The vault locks again when you reload, sign out or leave it for 15 minutes.</p>
      <Input autoFocus type="password" value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pass && unlock()} placeholder="Passphrase" />
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}

/** The strip at the top of a vault folder: locked or unlocked, with the button for it. */
export function VaultBanner({ vaultId, name }: { vaultId: string; name: string }) {
  const unlocked = useVaultState(vaultId);
  const [asking, setAsking] = useState(false);
  return (
    <div className={cx('mb-3 flex items-center gap-2 rounded-md px-3 py-2 text-[13px]', unlocked ? 'bg-primary-soft text-primary' : 'bg-hover text-muted-foreground')}>
      {unlocked ? <LockOpen size={15} /> : <Lock size={15} />}
      <span className="flex-1">{unlocked ? 'Vault · unlocked in this tab' : 'Vault · locked. Unlock it to upload, open or download files.'}</span>
      {unlocked ? (
        <Button variant="ghost" className="h-8" onClick={() => lockVault(vaultId)}>
          Lock now
        </Button>
      ) : (
        <Button variant="primary" className="h-8" onClick={() => setAsking(true)}>
          Unlock
        </Button>
      )}
      {asking && <UnlockDialog vaultId={vaultId} name={name} onClose={() => setAsking(false)} />}
    </div>
  );
}

/** Picks a new file and uploads it encrypted as the new contents of a vault file. */
export async function replaceVaultFile(item: Item, file: File) {
  const { encryptFile } = await import('../lib/vault');
  const key = keyFor(item.vaultId!);
  if (!key) throw new Error('Unlock the vault first');
  const body = await encryptFile(file, key);
  const { API_URL, SESSION_HEADER, getSession } = await import('../api/client');
  const res = await fetch(`${API_URL}/drive/nodes/${item.id}/content`, {
    method: 'PUT',
    headers: { [SESSION_HEADER]: getSession() ?? '', 'Content-Type': file.type || 'application/octet-stream', 'X-Vault-Encrypted': '1' },
    body,
  });
  const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message: string } } | null;
  if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? `Upload failed (${res.status})`);
}
