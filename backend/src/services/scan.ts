import { connect } from 'node:net';
import { eq } from 'drizzle-orm';
import { env } from '../config/env';
import { db } from '../db';
import { nodes } from '../db/schema';
import { poolStorage } from '../storage/pools';
import { audit } from './audit';

/**
 * Virus scan with ClamAV (clamd's INSTREAM command over TCP). Off when CLAMAV_HOST is empty.
 * Files are scanned right after upload, one at a time, in the background. A harmful file keeps
 * its row (so people see what happened) but its bytes are deleted and it cannot be opened.
 */
export const scannerOn = () => env.CLAMAV_HOST !== '';

type Verdict = { status: 'clean' } | { status: 'infected'; signature: string } | { status: 'error'; message: string };

/** Streams bytes to clamd and returns its answer. */
export function scanStream(body: ReadableStream<Uint8Array>): Promise<Verdict> {
  return new Promise((resolve) => {
    const socket = connect({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT });
    let answer = '';
    let settled = false;
    const finish = (v: Verdict) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(v);
    };
    socket.setTimeout(120_000, () => finish({ status: 'error', message: 'The scanner took too long' }));
    socket.on('error', (e) => finish({ status: 'error', message: `Scanner not reachable: ${e.message}` }));
    socket.on('data', (d) => (answer += d.toString()));
    socket.on('end', () => {
      const text = answer.replace(/\0/g, '').trim();
      if (/:\s*OK$/.test(text)) finish({ status: 'clean' });
      else if (/FOUND$/.test(text)) finish({ status: 'infected', signature: text.replace(/^stream:\s*/, '').replace(/\s*FOUND$/, '') });
      else finish({ status: 'error', message: text || 'No answer from the scanner' });
    });
    socket.on('connect', async () => {
      const write = (b: Uint8Array) => new Promise<void>((ok) => (socket.write(b) ? ok() : socket.once('drain', () => ok())));
      try {
        await write(new TextEncoder().encode('zINSTREAM\0'));
        const reader = body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          // clamd takes chunks of at most a few MB, each with a 4-byte length in front.
          for (let i = 0; i < value.length; i += 1 << 20) {
            const part = value.subarray(i, i + (1 << 20));
            const len = new Uint8Array(4);
            new DataView(len.buffer).setUint32(0, part.length);
            await write(len);
            await write(part);
          }
        }
        await write(new Uint8Array(4)); // zero length: end of the file
      } catch (e) {
        finish({ status: 'error', message: (e as Error).message });
      }
    });
  });
}

/** Does clamd answer? (PING → PONG) */
export function scannerPing(): Promise<boolean> {
  if (!scannerOn()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = connect({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT });
    let text = '';
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(3000, () => done(false));
    socket.on('error', () => done(false));
    socket.on('connect', () => socket.write('zPING\0'));
    socket.on('data', (d) => (text += d.toString()));
    socket.on('end', () => done(text.includes('PONG')));
  });
}

const queue: string[] = [];
let running = false;

/** Marks a new file as waiting for the scan and queues it. */
export async function queueScan(nodeId: string, size: number) {
  if (!scannerOn()) return;
  if (size > env.CLAMAV_MAX_MB * 1024 * 1024) {
    await db.update(nodes).set({ scanStatus: 'skipped', scanResult: `Larger than ${env.CLAMAV_MAX_MB} MB` }).where(eq(nodes.id, nodeId));
    return;
  }
  await db.update(nodes).set({ scanStatus: 'pending' }).where(eq(nodes.id, nodeId));
  queue.push(nodeId);
  void work();
}

async function work() {
  if (running) return;
  running = true;
  while (queue.length) {
    const id = queue.shift()!;
    try {
      const [node] = await db.select().from(nodes).where(eq(nodes.id, id));
      if (!node?.storageKey) continue;
      const store = await poolStorage(node.poolId);
      const body = store.get(node.storageKey);
      const verdict = await scanStream(body instanceof Blob ? body.stream() : body);
      if (verdict.status === 'infected') {
        await store.delete(node.storageKey);
        await db.update(nodes).set({ scanStatus: 'infected', scanResult: verdict.signature, storageKey: null }).where(eq(nodes.id, id));
        console.warn(`Virus scanner blocked "${node.name}" (${id}): ${verdict.signature}`);
        await audit(null, 'scan_blocked', id, { signature: verdict.signature }, null);
      } else if (verdict.status === 'clean') {
        await db.update(nodes).set({ scanStatus: 'clean', scanResult: null }).where(eq(nodes.id, id));
      } else {
        await db.update(nodes).set({ scanStatus: 'error', scanResult: verdict.message }).where(eq(nodes.id, id));
      }
    } catch (e) {
      console.error('scan failed', id, e);
    }
  }
  running = false;
}

/** After a restart: files still marked pending are scanned again. */
export async function resumePendingScans() {
  if (!scannerOn()) return;
  const rows = await db.select({ id: nodes.id }).from(nodes).where(eq(nodes.scanStatus, 'pending'));
  for (const r of rows) queue.push(r.id);
  void work();
}
