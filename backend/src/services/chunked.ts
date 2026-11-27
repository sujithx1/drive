import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { env } from '../config/env';
import type { User } from '../db/schema';
import { AppError, badRequest, forbidden, notFound } from '../utils/response';
import { quotaLeft } from './quota';
import { cleanName, uploadFile, ROLE, requireNode } from './drive';

/**
 * Big files go up in pieces (8 MB each). Each piece is its own request, so a dropped
 * connection costs one piece, not the whole file, and an upload can carry on where it stopped.
 * Pieces wait in UPLOAD_TEMP_DIR/<id>/ until the last one arrives; then they are joined and
 * stored like a normal upload. Unfinished uploads are removed after a day.
 */
export const CHUNK_SIZE = 8 * 1024 * 1024;

interface Session {
  id: string;
  userId: string;
  name: string;
  size: number;
  type: string;
  parentId: string | null;
  vault?: boolean;
  chunks: number;
  createdAt: number;
}

const root = () => resolve(env.UPLOAD_TEMP_DIR);
const dirOf = (id: string) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound('Upload');
  return join(root(), id);
};

async function load(id: string, user: User): Promise<Session> {
  const f = Bun.file(join(dirOf(id), 'upload.json'));
  if (!(await f.exists())) throw notFound('Upload');
  const s = (await f.json()) as Session;
  if (s.userId !== user.id) throw forbidden();
  return s;
}

export async function startChunked(input: { name: string; size: number; type: string; parentId: string | null; vault?: boolean }, user: User) {
  if (input.size > env.MAX_UPLOAD_MB * 1024 * 1024) throw badRequest(`Files larger than ${env.MAX_UPLOAD_MB} MB cannot be uploaded`);
  if (input.parentId) await requireNode(input.parentId, user, ROLE.editor);
  if (input.size > (await quotaLeft(user))) throw new AppError(413, 'STORAGE_FULL', 'Your storage is full. Delete files (and empty the trash) or ask an admin for more space.');
  const s: Session = {
    id: crypto.randomUUID(),
    userId: user.id,
    name: cleanName(input.name),
    size: input.size,
    type: input.type || 'application/octet-stream',
    parentId: input.parentId,
    vault: input.vault === true,
    chunks: Math.max(1, Math.ceil(input.size / CHUNK_SIZE)),
    createdAt: Date.now(),
  };
  await mkdir(dirOf(s.id), { recursive: true });
  await Bun.write(join(dirOf(s.id), 'upload.json'), JSON.stringify(s));
  return { uploadId: s.id, chunkSize: CHUNK_SIZE, chunks: s.chunks };
}

export async function putChunk(id: string, index: number, body: ReadableStream<Uint8Array>, user: User) {
  const s = await load(id, user);
  if (!Number.isInteger(index) || index < 0 || index >= s.chunks) throw badRequest('Bad piece number');
  const path = join(dirOf(id), `${index}.part`);
  const sink = Bun.file(path).writer();
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    sink.write(value);
  }
  await sink.end();
  const want = index === s.chunks - 1 ? s.size - CHUNK_SIZE * (s.chunks - 1) : CHUNK_SIZE;
  const got = Bun.file(path).size;
  if (got !== want) {
    await rm(path, { force: true });
    throw badRequest(`Piece ${index + 1} arrived incomplete. It will be sent again.`);
  }
  return { received: index };
}

/** Which pieces have arrived (to carry on after a break). */
export async function chunkStatus(id: string, user: User) {
  const s = await load(id, user);
  const files = await readdir(dirOf(id));
  const received = files.filter((f) => f.endsWith('.part')).map((f) => Number(f.slice(0, -5))).sort((a, b) => a - b);
  return { uploadId: id, chunks: s.chunks, chunkSize: CHUNK_SIZE, received };
}

/** Joins the pieces into one stream, read one piece at a time. */
function joined(paths: string[]): ReadableStream<Uint8Array> {
  let i = 0;
  type Reader = { read(): Promise<{ done: boolean; value?: Uint8Array }> };
  let reader: Reader | null = null;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        if (!reader) {
          const p = paths[i++];
          if (!p) return controller.close();
          reader = Bun.file(p).stream().getReader() as unknown as Reader;
        }
        const { done, value } = await reader!.read();
        if (done || !value) {
          reader = null;
          continue;
        }
        controller.enqueue(value);
        return;
      }
    },
  });
}

export async function completeChunked(id: string, user: User) {
  const s = await load(id, user);
  const { received } = await chunkStatus(id, user);
  if (received.length !== s.chunks) throw badRequest(`${s.chunks - received.length} piece(s) are still missing`);
  const paths = Array.from({ length: s.chunks }, (_, n) => join(dirOf(id), `${n}.part`));
  try {
    return await uploadFile({ name: s.name, parentId: s.parentId, type: s.type, body: joined(paths), size: s.size, vaultEncrypted: s.vault }, user);
  } finally {
    await rm(dirOf(id), { recursive: true, force: true });
  }
}

export async function cancelChunked(id: string, user: User) {
  await load(id, user);
  await rm(dirOf(id), { recursive: true, force: true });
}

/** Removes uploads nobody finished within a day. */
export async function sweepChunked() {
  const dirs = await readdir(root()).catch(() => [] as string[]);
  for (const d of dirs) {
    const p = join(root(), d);
    const st = await stat(p).catch(() => null);
    if (st && Date.now() - st.mtimeMs > 24 * 3600_000) await rm(p, { recursive: true, force: true });
  }
}
