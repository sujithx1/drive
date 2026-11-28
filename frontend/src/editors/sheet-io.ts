/**
 * Excel (.xlsx) and CSV in and out of the spreadsheet format the editor uses (Univer's workbook
 * JSON). Kept: values, formulas, number formats, bold / italic / underline / strike, font size and
 * name, text and fill colours, alignment, wrap, merged cells, column widths, row heights and
 * frozen rows/columns. Not kept: charts, pivot tables, images, comments, conditional formats.
 */
import type ExcelJS from 'exceljs';
import { randomId } from '@/lib/utils';

export interface Cell {
  v?: string | number | boolean | null;
  f?: string;
  s?: string;
  t?: number;
  p?: { body?: { dataStream?: string } };
}
export interface Sheet {
  id: string;
  name: string;
  rowCount: number;
  columnCount: number;
  cellData: Record<number, Record<number, Cell>>;
  mergeData?: { startRow: number; endRow: number; startColumn: number; endColumn: number }[];
  rowData?: Record<number, { h?: number }>;
  columnData?: Record<number, { w?: number }>;
  freeze?: { xSplit: number; ySplit: number; startRow: number; startColumn: number };
}
export interface Workbook {
  id?: string;
  name?: string;
  sheetOrder: string[];
  sheets: Record<string, Sheet>;
  styles?: Record<string, Style>;
}
interface Style {
  bl?: number;
  it?: number;
  ul?: { s: number };
  st?: { s: number };
  fs?: number;
  ff?: string;
  cl?: { rgb: string };
  bg?: { rgb: string };
  ht?: number;
  vt?: number;
  tb?: number;
  n?: { pattern: string };
}

const loadExcel = async () => (await import('exceljs')).default;
const EPOCH = Date.UTC(1899, 11, 30);
const argbToHex = (argb?: string) => (argb && argb.length >= 6 ? `#${argb.slice(-6)}` : undefined);
const hexToArgb = (hex?: string) => (hex ? `FF${hex.replace('#', '').slice(0, 6).toUpperCase()}` : undefined);
const H_ALIGN: Record<string, number> = { left: 1, center: 2, right: 3, justify: 4 };
const V_ALIGN: Record<string, number> = { top: 1, middle: 2, bottom: 3 };
const invert = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k]));

const decode = (ref: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
  let col = 0;
  for (const ch of m[1]!) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]) - 1, col: col - 1 };
};

/** Excel file → workbook. */
export async function xlsxToWorkbook(data: ArrayBuffer, name: string): Promise<Workbook> {
  const Excel = await loadExcel();
  const wb = new Excel.Workbook();
  await wb.xlsx.load(data);
  const styles: Record<string, Style> = {};
  const styleIds = new Map<string, string>();
  const styleOf = (st: Style) => {
    const key = JSON.stringify(st);
    if (key === '{}') return undefined;
    let id = styleIds.get(key);
    if (!id) {
      id = `st${styleIds.size + 1}`;
      styleIds.set(key, id);
      styles[id] = st;
    }
    return id;
  };
  const out: Workbook = { id: `wb-${randomId().slice(0, 8)}`, name, sheetOrder: [], sheets: {}, styles };
  wb.worksheets.forEach((ws, i) => {
    const id = `sheet-${i + 1}`;
    const sheet: Sheet = { id, name: ws.name, rowCount: Math.max(ws.rowCount + 50, 1000), columnCount: Math.max(ws.columnCount + 5, 26), cellData: {}, rowData: {}, columnData: {}, mergeData: [] };
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      if (row.height) sheet.rowData![r - 1] = { h: Math.round(row.height * 1.333) };
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        const out: Cell = {};
        const v = cell.value as unknown;
        if (v instanceof Date) {
          out.v = (v.getTime() - EPOCH) / 86400000;
          out.t = 2;
        } else if (typeof v === 'number') {
          out.v = v;
          out.t = 2;
        } else if (typeof v === 'string') {
          out.v = v;
          out.t = 1;
        } else if (typeof v === 'boolean') {
          out.v = v;
          out.t = 3;
        } else if (v && typeof v === 'object') {
          const o = v as { formula?: string; sharedFormula?: string; result?: unknown; richText?: { text: string }[]; text?: string; error?: string };
          if (o.formula || o.sharedFormula) {
            out.f = `=${cell.formula || o.formula}`;
            const res = o.result as unknown;
            if (res instanceof Date) out.v = (res.getTime() - EPOCH) / 86400000;
            else if (res !== undefined && res !== null && typeof res !== 'object') out.v = res as string | number | boolean;
          } else if (o.richText) out.v = o.richText.map((t) => t.text).join('');
          else if (o.text !== undefined) out.v = String(o.text);
          else if (o.error) out.v = o.error;
        }
        const st: Style = {};
        const f = cell.font;
        if (f?.bold) st.bl = 1;
        if (f?.italic) st.it = 1;
        if (f?.underline) st.ul = { s: 1 };
        if (f?.strike) st.st = { s: 1 };
        if (f?.size && f.size !== 11) st.fs = f.size;
        if (f?.name && f.name !== 'Calibri') st.ff = f.name;
        const color = argbToHex(f?.color?.argb);
        if (color && color !== '#000000') st.cl = { rgb: color };
        const fill = cell.fill as { type?: string; fgColor?: { argb?: string } } | undefined;
        if (fill?.type === 'pattern' && fill.fgColor?.argb) st.bg = { rgb: argbToHex(fill.fgColor.argb)! };
        if (cell.alignment?.horizontal && H_ALIGN[cell.alignment.horizontal]) st.ht = H_ALIGN[cell.alignment.horizontal];
        if (cell.alignment?.vertical && V_ALIGN[cell.alignment.vertical]) st.vt = V_ALIGN[cell.alignment.vertical];
        if (cell.alignment?.wrapText) st.tb = 3;
        if (cell.numFmt && cell.numFmt !== 'General') st.n = { pattern: cell.numFmt };
        else if (v instanceof Date) st.n = { pattern: 'yyyy-mm-dd' };
        const s = styleOf(st);
        if (s) out.s = s;
        if (out.v !== undefined || out.f || out.s) (sheet.cellData[r - 1] ??= {})[c - 1] = out;
      });
    });
    ws.columns?.forEach((col, ci) => {
      if (col.width) sheet.columnData![ci] = { w: Math.round(col.width * 7 + 5) };
    });
    for (const m of (ws.model as { merges?: string[] }).merges ?? []) {
      const [a, b] = m.split(':');
      if (!a || !b) continue;
      const s = decode(a);
      const e = decode(b);
      sheet.mergeData!.push({ startRow: s.row, startColumn: s.col, endRow: e.row, endColumn: e.col });
    }
    const view = ws.views?.[0] as { state?: string; xSplit?: number; ySplit?: number } | undefined;
    if (view?.state === 'frozen' && (view.xSplit || view.ySplit)) {
      sheet.freeze = { xSplit: view.xSplit ?? 0, ySplit: view.ySplit ?? 0, startRow: view.ySplit ?? 0, startColumn: view.xSplit ?? 0 };
    }
    out.sheetOrder.push(id);
    out.sheets[id] = sheet;
  });
  if (!out.sheetOrder.length) throw new Error('This Excel file has no sheets');
  return out;
}

const textOf = (c: Cell) => (c.v !== undefined && c.v !== null ? c.v : c.p?.body?.dataStream?.replace(/\r?\n$/, '').replace(/\r/g, '') ?? null);

/** Workbook → Excel file. */
export async function workbookToXlsx(book: Workbook): Promise<Blob> {
  const Excel = await loadExcel();
  const wb = new Excel.Workbook();
  wb.creator = 'Drive';
  const H = invert(H_ALIGN);
  const V = invert(V_ALIGN);
  for (const id of book.sheetOrder) {
    const sh = book.sheets[id];
    if (!sh) continue;
    const fz = sh.freeze && (sh.freeze.xSplit || sh.freeze.ySplit) ? [{ state: 'frozen' as const, xSplit: sh.freeze.xSplit, ySplit: sh.freeze.ySplit }] : undefined;
    const ws = wb.addWorksheet(sh.name.slice(0, 31) || 'Sheet', fz ? { views: fz } : undefined);
    for (const [ci, col] of Object.entries(sh.columnData ?? {})) if (col.w) ws.getColumn(Number(ci) + 1).width = Math.max(2, (col.w - 5) / 7);
    for (const [ri, row] of Object.entries(sh.rowData ?? {})) if (row.h) ws.getRow(Number(ri) + 1).height = row.h / 1.333;
    for (const [ri, row] of Object.entries(sh.cellData ?? {})) {
      for (const [ci, c] of Object.entries(row)) {
        const cell = ws.getCell(Number(ri) + 1, Number(ci) + 1);
        const value = textOf(c);
        if (c.f) cell.value = { formula: c.f.replace(/^=/, ''), result: value ?? undefined } as ExcelJS.CellFormulaValue;
        else if (value !== null) cell.value = value as ExcelJS.CellValue;
        const st = c.s ? book.styles?.[c.s] : undefined;
        if (!st) continue;
        cell.font = {
          bold: !!st.bl,
          italic: !!st.it,
          underline: !!st.ul?.s,
          strike: !!st.st?.s,
          ...(st.fs ? { size: st.fs } : {}),
          ...(st.ff ? { name: st.ff } : {}),
          ...(st.cl?.rgb ? { color: { argb: hexToArgb(st.cl.rgb) } } : {}),
        };
        if (st.bg?.rgb) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hexToArgb(st.bg.rgb) } };
        if (st.ht || st.vt || st.tb === 3) cell.alignment = { horizontal: H[st.ht ?? 0] as ExcelJS.Alignment['horizontal'], vertical: V[st.vt ?? 0] as ExcelJS.Alignment['vertical'], wrapText: st.tb === 3 };
        if (st.n?.pattern) cell.numFmt = st.n.pattern;
      }
    }
    for (const m of sh.mergeData ?? []) ws.mergeCells(m.startRow + 1, m.startColumn + 1, m.endRow + 1, m.endColumn + 1);
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** CSV text → workbook (one sheet). Numbers become numbers; everything else stays text. */
export function csvToWorkbook(text: string, name: string, delimiter?: string): Workbook {
  const sep = delimiter ?? (text.split('\n', 1)[0]!.split('\t').length > text.split('\n', 1)[0]!.split(',').length ? '\t' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const cellData: Sheet['cellData'] = {};
  rows.forEach((r, ri) =>
    r.forEach((v, ci) => {
      if (v === '') return;
      const num = /^-?\d+(\.\d+)?$/.test(v.trim()) && !/^0\d/.test(v.trim()) ? Number(v) : null;
      (cellData[ri] ??= {})[ci] = num !== null ? { v: num, t: 2 } : { v, t: 1 };
    }),
  );
  const width = Math.max(26, ...rows.map((r) => r.length + 2));
  return { id: `wb-${randomId().slice(0, 8)}`, name, sheetOrder: ['sheet-1'], sheets: { 'sheet-1': { id: 'sheet-1', name: 'Sheet1', rowCount: Math.max(1000, rows.length + 50), columnCount: width, cellData } } };
}

/** One sheet → CSV text. */
export function sheetToCsv(sheet: Sheet): string {
  const rows = Object.keys(sheet.cellData ?? {}).map(Number);
  if (!rows.length) return '';
  const maxRow = Math.max(...rows);
  const maxCol = Math.max(...rows.flatMap((r) => Object.keys(sheet.cellData[r] ?? {}).map(Number)));
  const lines: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    const cells: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const cell = sheet.cellData[r]?.[c];
      const v = cell ? textOf(cell) : null;
      let s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@]/.test(s) && typeof v === 'string') s = `'${s}`; // never a formula when opened in Excel
      cells.push(/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    }
    lines.push(cells.join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/** An Excel or CSV file → workbook. */
export async function fileToWorkbook(data: ArrayBuffer, fileName: string): Promise<Workbook> {
  const base = fileName.replace(/\.(xlsx|xlsm|csv|tsv|txt)$/i, '');
  if (/\.(xlsx|xlsm)$/i.test(fileName)) return xlsxToWorkbook(data, base);
  if (/\.xls$/i.test(fileName)) throw new Error('Old .xls files cannot be opened. Save it as .xlsx in Excel first.');
  return csvToWorkbook(new TextDecoder().decode(data), base, /\.tsv$/i.test(fileName) ? '\t' : undefined);
}
