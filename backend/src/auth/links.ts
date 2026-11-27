import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived file links, so the browser can open or download a file with a plain URL
 * (an <img>, a PDF frame, a download) without sending the sign-in header.
 * The key is made fresh when the server starts: nothing to configure, and links simply
 * stop working after a restart or after LINK_SECONDS.
 */
const key = randomBytes(32);
const LINK_SECONDS = 10 * 60;

const sign = (nodeId: string, exp: number) => createHmac('sha256', key).update(`${nodeId}.${exp}`).digest('base64url');

export function fileToken(nodeId: string): string {
  const exp = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  return `${exp}.${sign(nodeId, exp)}`;
}

export function checkFileToken(nodeId: string, token: string | undefined): boolean {
  if (!token) return false;
  const [expRaw, sig] = token.split('.');
  const exp = Number(expRaw);
  if (!sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const want = Buffer.from(sign(nodeId, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Zip downloads: the chosen items are kept here for a short while under a random token. */
const zips = new Map<string, { ids: string[]; userId: string; exp: number }>();

export function zipToken(ids: string[], userId: string): string {
  const token = randomBytes(18).toString('base64url');
  zips.set(token, { ids, userId, exp: Date.now() + LINK_SECONDS * 1000 });
  for (const [k, v] of zips) if (v.exp < Date.now()) zips.delete(k);
  return token;
}

export function zipFor(token: string) {
  const z = zips.get(token);
  return z && z.exp > Date.now() ? z : null;
}
