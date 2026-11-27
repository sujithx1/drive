import { Zip, ZipPassThrough } from 'fflate';
import { poolStorage } from '../storage/pools';

/**
 * Streams a zip of files straight from storage. Files are stored, not compressed (most office
 * files, PDFs and photos are compressed already), so it is quick and needs little memory:
 * the next file is read only when the browser has taken what was sent.
 */
export function zipStream(entries: { path: string; key: string; poolId: string | null }[]): ReadableStream<Uint8Array> {
  const queue: Uint8Array[] = [];
  let finished = false;
  let failed: unknown = null;
  const zip = new Zip((err, chunk, final) => {
    if (err) failed = err;
    else {
      queue.push(chunk);
      if (final) finished = true;
    }
  });

  let index = 0;
  let ended = false;
  let reader: { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } | null = null;
  let entry: ZipPassThrough | null = null;

  /** Feeds the zip until it has produced something to send (or everything is done). */
  async function feed() {
    while (queue.length === 0 && !finished && !failed) {
      if (!reader) {
        const next = entries[index++];
        if (!next) {
          if (ended) break;
          ended = true;
          zip.end();
          continue;
        }
        entry = new ZipPassThrough(next.path);
        zip.add(entry);
        const body = (await poolStorage(next.poolId)).get(next.key);
        reader = (body instanceof Blob ? body.stream() : body).getReader() as NonNullable<typeof reader>;
      }
      const { done, value } = await reader!.read();
      if (done || !value) {
        entry!.push(new Uint8Array(0), true);
        reader = null;
      } else entry!.push(value);
    }
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        await feed();
      } catch (err) {
        failed = err;
      }
      if (failed) return controller.error(failed);
      while (queue.length) controller.enqueue(queue.shift()!);
      if (finished && queue.length === 0) controller.close();
    },
    cancel() {
      void reader?.cancel();
    },
  });
}
