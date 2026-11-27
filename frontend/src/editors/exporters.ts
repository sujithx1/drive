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

/** An uploaded Excel or CSV file becomes a new spreadsheet in the same folder. */
export async function openAsSpreadsheet(item: Item): Promise<string> {
  if (item.vaultId) {
    await downloadVaultFile(item); // vault files stay encrypted on the server: download instead
    throw new Error('Vault files are encrypted: the decrypted file was downloaded; upload it outside the vault to open it as a spreadsheet');
  }
  const link = await api.link(item.id, 'download');
  if (!link.downloadUrl) throw new Error('Not allowed by policy: you may not download this file');
  const data = await (await fetch(link.downloadUrl)).arrayBuffer();
  const { fileToWorkbook } = await import('./sheet-io');
  const book = await fileToWorkbook(data, item.name);
  const node = await api.createSheet(book.name ?? item.name, item.parentId, book);
  return node.id;
}

export const isSpreadsheetFile = (item: Item) => item.type === 'file' && /\.(xlsx|xlsm|csv|tsv)$/i.test(item.name);
