import { eq } from 'drizzle-orm';
import { unzipSync, strFromU8 } from 'fflate';
import { db } from '../db';
import { contents, type User } from '../db/schema';
import { poolStorage } from '../storage/pools';
import { requireNode } from './drive';

/**
 * Small content previews for grid cards: the top-left corner of a spreadsheet, the first lines of
 * a document. Reading a preview is not recorded as opening the file (no audit entry, no Recent).
 * Works for Drive spreadsheets and documents and for uploaded .xlsx/.xlsm/.csv/.tsv files.
 */
export type Preview = { kind: 'sheet'; rows: string[][] } | { kind: 'doc'; blocks: { t: 'h' | 'p' | 'li'; text: string }[] } | null;

const ROWS = 14;
const COLS = 8;
const MAX_XLSX = 10 * 1024 * 1024;
const MAX_CSV_READ = 64 * 1024;

// Recent previews, keyed by item and its last change, so a grid repaint costs nothing.
const cache = new Map<string, Preview>();
const remember = (key: string, p: Preview) => {
  cache.set(key, p);
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return p;
};

export async function preview(nodeId: string, user: User): Promise<Preview> {
  const { node } = await requireNode(nodeId, user);
  const key = `${node.id}:${node.updatedAt.getTime()}`;
  if (cache.has(key)) return cache.get(key)!;

  if (node.type === 'sheet' || node.type === 'doc') {
    const [row] = await db.select({ data: contents.data }).from(contents).where(eq(contents.nodeId, node.id));
    return remember(key, node.type === 'sheet' ? sheetPreview(row?.data) : docPreview(row?.data));
  }
  if (node.type !== 'file' || node.vaultId || node.scanStatus === 'infected' || !node.storageKey) return null;

  try {
    if (/\.(xlsx|xlsm)$/i.test(node.name) && node.size <= MAX_XLSX) {
      const bytes = new Uint8Array(await new Response((await poolStorage(node.poolId)).get(node.storageKey)).arrayBuffer());
      return remember(key, xlsxPreview(bytes));
    }
    if (/\.(csv|tsv)$/i.test(node.name)) {
      const end = Math.min(node.size, MAX_CSV_READ) - 1;
      if (end < 0) return remember(key, { kind: 'sheet', rows: [] });
      const text = await new Response((await poolStorage(node.poolId)).get(node.storageKey, { start: 0, end })).text();
      return remember(key, csvPreview(text, /\.tsv$/i.test(node.name) ? '\t' : ','));
    }
  } catch {
    return remember(key, null); // unreadable or odd file: the card shows its icon instead
  }
  return null;
}

// ---------- Drive spreadsheets and documents ----------

type Cell = { v?: unknown; m?: string };
function sheetPreview(data: unknown): Preview {
  const book = data as { sheetOrder?: string[]; sheets?: Record<string, { cellData?: Record<string, Record<string, Cell>> }> } | undefined;
  const first = book?.sheetOrder?.[0] ?? Object.keys(book?.sheets ?? {})[0];
  const cells = (first && book?.sheets?.[first]?.cellData) || {};
  const rows: string[][] = [];
  for (let r = 0; r < ROWS; r++) {
    const line = cells[r] ?? {};
    rows.push(Array.from({ length: COLS }, (_, c) => text(line[c]?.m ?? line[c]?.v)));
  }
  return { kind: 'sheet', rows: trim(rows) };
}

type DocNode = { type?: string; text?: string; content?: DocNode[] };
function docPreview(data: unknown): Preview {
  const blocks: { t: 'h' | 'p' | 'li'; text: string }[] = [];
  const textOf = (n: DocNode): string => (n.text ?? '') + (n.content ?? []).map(textOf).join(n.type === 'tableRow' ? ' · ' : '');
  const walk = (nodes: DocNode[] | undefined, inList = false) => {
    for (const n of nodes ?? []) {
      if (blocks.length >= 12) return;
      if (n.type === 'heading') blocks.push({ t: 'h', text: textOf(n).slice(0, 120) });
      else if (n.type === 'paragraph') {
        const t = textOf(n).trim();
        if (t) blocks.push({ t: inList ? 'li' : 'p', text: t.slice(0, 220) });
      } else if (n.type === 'table') {
        for (const row of n.content ?? []) if (blocks.length < 12) blocks.push({ t: 'p', text: (row.content ?? []).map(textOf).join(' · ').slice(0, 220) });
      } else walk(n.content, inList || n.type === 'bulletList' || n.type === 'orderedList');
    }
  };
  walk((data as DocNode | undefined)?.content);
  return { kind: 'doc', blocks };
}

// ---------- uploaded files ----------

export function xlsxPreview(bytes: Uint8Array): Preview {
  const wanted = (name: string) => name === 'xl/workbook.xml' || name === 'xl/_rels/workbook.xml.rels' || name === 'xl/sharedStrings.xml' || name.startsWith('xl/worksheets/sheet');
  const files = unzipSync(bytes, { filter: (f) => wanted(f.name) });
  const read = (name: string) => (files[name] ? strFromU8(files[name]) : '');

  // The first sheet in the workbook's own order (not always sheet1.xml).
  const firstId = read('xl/workbook.xml').match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  const target = firstId ? read('xl/_rels/workbook.xml.rels').match(new RegExp(`Id="${firstId}"[^>]*Target="([^"]+)"`))?.[1] ?? read('xl/_rels/workbook.xml.rels').match(new RegExp(`Target="([^"]+)"[^>]*Id="${firstId}"`))?.[1] : undefined;
  const sheetName = target ? `xl/${target.replace(/^\/?xl\//, '')}` : 'xl/worksheets/sheet1.xml';
  const sheet = read(sheetName) || read('xl/worksheets/sheet1.xml');

  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xml([...m[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));

  const rows: string[][] = Array.from({ length: ROWS }, () => Array<string>(COLS).fill(''));
  for (const c of sheet.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = c[1]!;
    const ref = attrs.match(/\br="([A-Z]+)(\d+)"/);
    if (!ref) continue;
    const col = colIndex(ref[1]!);
    const row = Number(ref[2]) - 1;
    if (row >= ROWS) break; // cells come in row order
    if (col >= COLS) continue;
    const type = attrs.match(/\bt="([^"]+)"/)?.[1];
    const body = c[2] ?? '';
    const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
    let value = '';
    if (type === 's' && v !== undefined) value = shared[Number(v)] ?? '';
    else if (type === 'inlineStr') value = xml([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
    else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
    else if (v !== undefined) value = xml(v);
    rows[row]![col] = value.slice(0, 60);
  }
  return { kind: 'sheet', rows: trim(rows) };
}

export function csvPreview(text: string, sep: string): Preview {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/).slice(0, ROWS)) {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') (cur += '"'), i++;
        else quoted = !quoted;
      } else if (ch === sep && !quoted) (out.push(cur), (cur = ''));
      else cur += ch;
    }
    out.push(cur);
    rows.push(Array.from({ length: COLS }, (_, c) => (out[c] ?? '').slice(0, 60)));
  }
  return { kind: 'sheet', rows: trim(rows) };
}

// ---------- helpers ----------

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).slice(0, 60));
const colIndex = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const xml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, '&');

/** Drops empty rows at the bottom and empty columns at the right, keeping the grid rectangular. */
function trim(rows: string[][]): string[][] {
  let lastRow = rows.length - 1;
  while (lastRow >= 0 && rows[lastRow]!.every((c) => !c)) lastRow--;
  const kept = rows.slice(0, lastRow + 1);
  let lastCol = -1;
  for (const r of kept) r.forEach((c, i) => c && i > lastCol && (lastCol = i));
  return kept.map((r) => r.slice(0, Math.max(lastCol + 1, 0)));
}
