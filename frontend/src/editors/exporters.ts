import { api, downloadVaultFile, type Item } from '../api/drive';
import { saveBlob } from './EditorChrome';

/**
 * Downloads a document (as Word) or spreadsheet (as Excel) from the drive list, without opening
 * the editor. Loaded only when used.
 */
export async function exportItem(item: Item) {
  const c = await api.content(item.id);
  if (!c.caps.download) throw new Error('Not allowed by policy: downloading is turned off for you');
  if (item.type === 'sheet') {
    const { workbookToXlsx } = await import('./sheet-io');
    const book = c.data as Parameters<typeof workbookToXlsx>[0];
    if (!book || !('sheets' in (book as object))) throw new Error('This spreadsheet is empty');
    return saveBlob(await workbookToXlsx(book), `${item.name}.xlsx`);
  }
  const [{ generateHTML }, { default: StarterKit }, { TableKit }, { default: Image }] = await Promise.all([
    import('@tiptap/core'),
    import('@tiptap/starter-kit'),
    import('@tiptap/extension-table'),
    import('@tiptap/extension-image'),
  ]);
  const body = generateHTML(c.data as never, [StarterKit, TableKit, Image]);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${item.name}</title><style>body{font-family:Calibri,Arial,sans-serif;max-width:800px;margin:40px auto;line-height:1.5}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}img{max-width:100%}</style></head><body>${body}</body></html>`;
  saveBlob(new Blob([html], { type: 'application/msword' }), `${item.name}.doc`);
}

/** The uploaded file a spreadsheet was made from, kept in the workbook's custom data (Univer saves it with the sheet). */
type Tagged = { custom?: { sourceFileId?: string } } | null | undefined;
const sourceOf = (data: unknown) => (data as Tagged)?.custom?.sourceFileId;

/**
 * An uploaded Excel or CSV file opens as a spreadsheet in the same folder. The first time makes the
 * spreadsheet; after that the same one opens again, unless the uploaded file changed since, so
 * repeated opens do not pile up copies.
 */
export async function openAsSpreadsheet(item: Item): Promise<string> {
  if (item.vaultId) {
    await downloadVaultFile(item); // vault files stay encrypted on the server: download instead
    throw new Error('Vault files are encrypted: the decrypted file was downloaded; upload it outside the vault to open it as a spreadsheet');
  }
  const existing = await earlierCopy(item);
  if (existing) return existing;

  const link = await api.link(item.id, 'download');
  if (!link.downloadUrl) throw new Error('Not allowed by policy: you may not download this file');
  const res = await fetch(link.downloadUrl).catch(() => null);
  if (!res?.ok) throw new Error(`The file could not be downloaded${res ? ` (${res.status})` : ''}. Try again; if it keeps failing, tell an admin.`);
  const data = await res.arrayBuffer();
  const { fileToWorkbook } = await import('./sheet-io');
  const book = await fileToWorkbook(data, item.name);
  const node = await api.createSheet(book.name ?? item.name, item.parentId, { ...book, custom: { sourceFileId: item.id } });
  return node.id;
}

/** A spreadsheet already made from this file, in the same folder and made after its last change. */
async function earlierCopy(item: Item): Promise<string | null> {
  const base = item.name.replace(/\.(xlsx|xlsm|csv|tsv|txt)$/i, '');
  let siblings: Item[];
  try {
    siblings = (await api.list(item.parentId ? { folder: item.parentId } : { view: 'my' })).items;
  } catch {
    return null; // the folder is not readable for you: make a new copy
  }
  const candidates = siblings
    .filter((s) => s.type === 'sheet' && s.name === base && s.createdAt >= item.updatedAt)
    .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
  let untagged: string | null = null;
  for (const c of candidates) {
    const content = await api.content(c.id).catch(() => null);
    if (!content) continue;
    const src = sourceOf(content.data);
    if (src === item.id) return c.id;
    // Copies made before the tag existed: same name, made after the upload, no tag of their own.
    if (!src && !untagged) untagged = c.id;
  }
  return untagged;
}

export const isSpreadsheetFile = (item: Item) => item.type === 'file' && /\.(xlsx|xlsm|csv|tsv)$/i.test(item.name);
