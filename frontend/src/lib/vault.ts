import { useSyncExternalStore } from 'react';

/**
 * Vault folders: files are encrypted and decrypted in this browser tab. The server keeps only
 * scrambled bytes and a "wrapped" vault key it cannot open.
 *
 *   passphrase ──PBKDF2 (310 000 rounds, SHA-256, random salt)──▶ wrapping key (AES-256-GCM)
 *   vault key (random AES-256-GCM) ── encrypted with the wrapping key ──▶ stored on the server
 *   each file: "DRV1" + 12-byte random IV + AES-GCM(vault key, file)
 *
 * The opened vault key stays in this tab's memory only: gone on reload, sign-out, or after
 * 15 minutes without use. A lost passphrase means the files cannot be opened by anyone.
 */
const ITERATIONS = 310_000;
const MAGIC = new TextEncoder().encode('DRV1');
const IDLE_MS = 15 * 60_000;

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b))));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function wrappingKey(passphrase: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** New vault: returns what the server keeps, and the opened key for this tab. */
export async function createVaultKey(passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const wrap = await wrappingKey(passphrase, salt, ITERATIONS);
  const vaultKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const raw = await crypto.subtle.exportKey('raw', vaultKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrap, raw));
  const both = new Uint8Array(iv.length + sealed.length);
  both.set(iv);
  both.set(sealed, iv.length);
  const usable = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { stored: { salt: b64(salt), iterations: ITERATIONS, wrappedKey: b64(both) }, key: usable };
}

/** Opens a vault key with the passphrase. Throws "Wrong passphrase" when it does not fit. */
export async function openVaultKey(passphrase: string, info: { salt: string; iterations: number; wrappedKey: string }) {
  const wrap = await wrappingKey(passphrase, unb64(info.salt), info.iterations);
  const both = unb64(info.wrappedKey);
  try {
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: both.slice(0, 12) }, wrap, both.slice(12));
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } catch {
    throw new Error('Wrong passphrase');
  }
}

/** The largest file a vault takes (it is encrypted in one piece in memory). */
export const VAULT_FILE_LIMIT = 500 * 1024 * 1024;

export async function encryptFile(file: Blob, key: CryptoKey): Promise<Blob> {
  if (file.size > VAULT_FILE_LIMIT) throw new Error('Files in a vault can be at most 500 MB');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await file.arrayBuffer());
  return new Blob([MAGIC, iv, sealed], { type: 'application/octet-stream' });
}

export async function decryptBytes(data: ArrayBuffer, key: CryptoKey): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(data);
  if (bytes.length < 16 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error('This file is not a vault file, or it is damaged');
  try {
    return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(4, 16) }, key, bytes.slice(16));
  } catch {
    throw new Error('This file could not be decrypted with this vault’s key');
  }
}

export function passphraseStrength(p: string): { score: 0 | 1 | 2 | 3; label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong' } {
  if (p.length < 12) return { score: 0, label: 'Too short' };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  const words = p.trim().split(/\s+/).length;
  const points = (p.length >= 20 ? 2 : p.length >= 16 ? 1 : 0) + (kinds >= 3 ? 1 : 0) + (words >= 4 ? 2 : words >= 3 ? 1 : 0);
  if (/^(.)\1+$/.test(p) || /^(password|passphrase|123456)/i.test(p)) return { score: 0, label: 'Weak' };
  return points >= 4 ? { score: 3, label: 'Strong' } : points >= 2 ? { score: 2, label: 'Good' } : points >= 1 ? { score: 1, label: 'Fair' } : { score: 0, label: 'Weak' };
}

// ---------- opened vaults in this tab ----------

const open = new Map<string, { key: CryptoKey; used: number }>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};

export const rememberKey = (vaultId: string, key: CryptoKey) => {
  open.set(vaultId, { key, used: Date.now() });
  changed();
};

export const lockVault = (vaultId: string) => {
  open.delete(vaultId);
  changed();
};

export const lockAll = () => {
  open.clear();
  changed();
};

/** The opened key, or null when locked. Using it keeps the vault open longer. */
export function keyFor(vaultId: string): CryptoKey | null {
  const e = open.get(vaultId);
  if (!e) return null;
  if (Date.now() - e.used > IDLE_MS) {
    lockVault(vaultId);
    return null;
  }
  e.used = Date.now();
  return e.key;
}

setInterval(() => {
  for (const [id, e] of open) if (Date.now() - e.used > IDLE_MS) lockVault(id);
}, 30_000);

/** Re-renders when a vault opens or locks. */
export const useVaultState = (vaultId: string | null | undefined) =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (vaultId ? `${version}:${open.has(vaultId)}` : 'none'),
  ).endsWith('true');
