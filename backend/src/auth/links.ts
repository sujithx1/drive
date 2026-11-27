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
