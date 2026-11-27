import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { S3Client } from 'bun';
import { env } from '../config/env';

/**
 * Where file bytes live.
 * - S3_ENDPOINT set   → SeaweedFS (or any S3 service), using Bun's built-in S3 client.
 * - S3_ENDPOINT empty → a folder on this computer (LOCAL_STORAGE_DIR, default ./data/files).
 * The database only keeps the key; switching storage later means copying the files across.
 */
export interface Storage {
  readonly kind: 'local' | 's3';
  /** Writes the stream and returns how many bytes were stored. */
  put(key: string, body: ReadableStream<Uint8Array>, type: string): Promise<number>;
  /** A body for a Response (streams, never loads the whole file). range: bytes start..end, inclusive. */
  get(key: string, range?: { start: number; end: number }): Blob | ReadableStream<Uint8Array>;
  delete(key: string): Promise<void>;
  /** Quick check for /health. */
  ping(): Promise<boolean>;
}

/**
 * Copies a stream into a writer piece by piece. (Bun.write(path, new Response(stream)) hangs for
 * streams built in JavaScript in Bun 1.3, so writes go through a writer instead.)
 */
async function pipe(body: ReadableStream<Uint8Array>, sink: { write(b: Uint8Array): unknown; flush(): unknown; end(): unknown }) {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value?.length) {
        sink.write(value);
        await sink.flush();
      }
    }
  } finally {
    reader.releaseLock();
  }
  await sink.end();
}

export function localStorage(root: string): Storage {
  const base = resolve(root);
  const pathOf = (key: string) => {
    const p = resolve(join(base, key));
    if (!p.startsWith(base + '/')) throw new Error('Bad storage key');
    return p;
  };
  return {
    kind: 'local',
    async put(key, body) {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      await pipe(body, Bun.file(p).writer());
      return Bun.file(p).size;
    },
    get: (key, range) => (range ? Bun.file(pathOf(key)).slice(range.start, range.end + 1) : Bun.file(pathOf(key))),
    async delete(key) {
      await rm(pathOf(key), { force: true });
    },
    async ping() {
      await mkdir(base, { recursive: true });
      return true;
    },
  };
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  region?: string;
  accessKey?: string;
  secretKey?: string;
}

export function s3Storage(cfg: S3Config = { endpoint: env.S3_ENDPOINT, bucket: env.S3_BUCKET, region: env.S3_REGION, accessKey: env.S3_ACCESS_KEY, secretKey: env.S3_SECRET_KEY }): Storage {
  const client = new S3Client({
    endpoint: cfg.endpoint,
    bucket: cfg.bucket,
    region: cfg.region || 'us-east-1',
    accessKeyId: cfg.accessKey || undefined,
    secretAccessKey: cfg.secretKey || undefined,
  });
  return {
    kind: 's3',
    async put(key, body, type) {
      const file = client.file(key, { type });
      await pipe(body, file.writer({ type, partSize: 8 * 1024 * 1024 }));
      return (await file.stat()).size;
    },
    // Streamed through the API: passing the S3 file itself to a Response makes Bun answer with a
    // redirect to S3, which browsers cannot reach when SeaweedFS is internal.
    get: (key, range) => (range ? client.file(key).slice(range.start, range.end + 1) : client.file(key)).stream(),
    async delete(key) {
      await client.file(key).delete().catch(() => {});
    },
    async ping() {
      await client.list({ maxKeys: 1 });
      return true;
    },
  };
}

/** The main storage, from .env (pool id "main"). */
export const storage: Storage = env.S3_ENDPOINT ? s3Storage() : localStorage(env.LOCAL_STORAGE_DIR);

/** A new key for an uploaded file: yyyy/mm/<uuid>. */
export const newStorageKey = () => {
  const d = new Date();
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}`;
};
