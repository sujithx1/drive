import { useQueryClient } from '@tanstack/react-query';
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import coreEnUS from '@univerjs/preset-sheets-core/locales/en-US';
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import filterEnUS from '@univerjs/preset-sheets-filter/locales/en-US';
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import sortEnUS from '@univerjs/preset-sheets-sort/locales/en-US';
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import cfEnUS from '@univerjs/preset-sheets-conditional-formatting/locales/en-US';
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import dvEnUS from '@univerjs/preset-sheets-data-validation/locales/en-US';
import { UniverSheetsDrawingPreset } from '@univerjs/preset-sheets-drawing';
import drawingEnUS from '@univerjs/preset-sheets-drawing/locales/en-US';
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace';
import findEnUS from '@univerjs/preset-sheets-find-replace/locales/en-US';
import { UniverSheetsHyperLinkPreset } from '@univerjs/preset-sheets-hyper-link';
import linkEnUS from '@univerjs/preset-sheets-hyper-link/locales/en-US';
import { UniverSheetsNotePreset } from '@univerjs/preset-sheets-note';
import noteEnUS from '@univerjs/preset-sheets-note/locales/en-US';
import { UniverSheetsTablePreset } from '@univerjs/preset-sheets-table';
import tableEnUS from '@univerjs/preset-sheets-table/locales/en-US';
import { UniverSheetsThreadCommentPreset } from '@univerjs/preset-sheets-thread-comment';
import commentEnUS from '@univerjs/preset-sheets-thread-comment/locales/en-US';
import { createUniver, LocaleType, mergeLocales, UserManagerService } from '@univerjs/presets';
import '@univerjs/preset-sheets-core/lib/index.css';
import '@univerjs/preset-sheets-filter/lib/index.css';
import '@univerjs/preset-sheets-sort/lib/index.css';
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css';
import '@univerjs/preset-sheets-data-validation/lib/index.css';
import '@univerjs/preset-sheets-drawing/lib/index.css';
import '@univerjs/preset-sheets-find-replace/lib/index.css';
import '@univerjs/preset-sheets-hyper-link/lib/index.css';
import '@univerjs/preset-sheets-note/lib/index.css';
import '@univerjs/preset-sheets-table/lib/index.css';
import '@univerjs/preset-sheets-thread-comment/lib/index.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { Watermark } from '../components/security';
import { Button, Spinner, useToast } from '../components/ui';
import { ConflictBar, EditorShell, EditorTopBar, VersionPanel, saveBlob } from './EditorChrome';
import { sheetToCsv, workbookToXlsx, type Workbook } from './sheet-io';
import { useContent, usePresence } from './useContent';

type Api = ReturnType<typeof createUniver>['univerAPI'];

/**
 * Spreadsheets: Univer's open-source grid (formulas, formatting, several sheets, freeze, sort,
 * filter), saved as Univer workbook JSON. One person edits at a time in practice: a save based on
 * an older version is refused and the editor offers to reload.
 */
export function SheetEditor({ id }: { id: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const host = useRef<HTMLDivElement>(null);
  const apiRef = useRef<Api | null>(null);
  const getData = useCallback(() => (apiRef.current?.getActiveWorkbook()?.save() as unknown as Workbook) ?? null, []);
  const { query, state, savedAt, conflict, changed, canEdit, resetVersion } = useContent<Workbook | Record<string, never>>(id, getData);
  const others = usePresence(id, canEdit);
  const [history, setHistory] = useState(false);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [printRows, setPrintRows] = useState<string[][] | null>(null);
  const me = qc.getQueryData<{ id: string; name: string; phone: string | null; email: string | null }>(['me']);
  const previewDispose = useRef<(() => void) | null>(null);
  const changedRef = useRef(changed);
  changedRef.current = changed;

  // Builds the grid for some workbook data (the current one, or a saved version to look at).
  const mount = useCallback(
    (data: unknown, editable: boolean) => {
      const box = host.current;
      if (!box) return () => {};
      // A fresh element for each grid: Univer leaves its old UI behind when disposed.
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;inset:0';
      box.appendChild(el);
      const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
      const { univer, univerAPI } = createUniver({
        locale: LocaleType.EN_US,
        locales: {
          [LocaleType.EN_US]: mergeLocales(coreEnUS, sortEnUS, filterEnUS, findEnUS, linkEnUS, commentEnUS, noteEnUS, dvEnUS, cfEnUS, drawingEnUS, tableEnUS),
        },
        darkMode: dark,
        presets: [
          UniverSheetsCorePreset({ container: el }),
          UniverSheetsSortPreset(),
          UniverSheetsFilterPreset(),
          UniverSheetsFindReplacePreset(),
          UniverSheetsHyperLinkPreset(),
          UniverSheetsThreadCommentPreset(),
          UniverSheetsNotePreset(),
          UniverSheetsDataValidationPreset(),
          UniverSheetsConditionalFormattingPreset(),
          UniverSheetsDrawingPreset(),
          UniverSheetsTablePreset(),
        ],
      });
      apiRef.current = univerAPI;
      const book = data && typeof data === 'object' && 'sheets' in (data as object) ? (data as Workbook) : { name: query.data?.item.name ?? 'Sheet' };
      const wb = univerAPI.createWorkbook(book as never);
      if (!editable) wb.setEditable(false);
      // Comments and notes are signed with the person's name. Univer's local permission check reads
      // the role from the id's "Owner_" prefix; without it the grid turns read-only. Drive's own
      // access rules (above) still decide who may edit.
      const people = univer.__getInjector().get(UserManagerService);
      if (me) people.setCurrentUser({ userID: `Owner_${me.id}`, name: me.name });
      // Comments keep only the author's id; look up the names of the others so they show.
      const authors = [...new Set(JSON.stringify(book).match(/Owner_[0-9a-f-]{36}/g) ?? [])].map((u) => u.slice(6)).filter((u) => u !== me?.id);
      if (authors.length)
        api
          .userNames(authors)
          .then((list) => list.forEach((u) => people.addUser({ userID: `Owner_${u.id}`, name: u.name })))
          .catch(() => {});
      // Changes worth saving are "mutations"; recalculated formula results are not edits.
      const sub = univerAPI.addEvent(univerAPI.Event.CommandExecuted, (e) => {
        // Changes to the workbook count (cells, comments, links, rules, images, tables). Not: the
        // cell editor's own document, recalculated formula results, selection (not a mutation).
        if (!editable || e.type !== 2 || /^(doc|formula)\./.test(e.id)) return;
        changedRef.current();
      });
      return () => {
        sub.dispose();
        apiRef.current = null;
        univer.dispose();
        el.remove();
      };
    },
    [query.data],
  );

  useEffect(() => {
    if (!query.data || previewing) return;
    previewDispose.current?.();
    previewDispose.current = null;
    // One tick later: React mounts twice in development and Univer does not survive being
    // created and destroyed at once; the cancelled first mount then never builds a grid.
    let dispose: (() => void) | null = null;
    const t = setTimeout(() => {
      dispose = mount(query.data!.data, canEdit && state !== 'conflict');
    }, 0);
    return () => {
      clearTimeout(t);
      dispose?.();
    };
  }, [query.data, previewing, canEdit, state === 'conflict']); // eslint-disable-line react-hooks/exhaustive-deps

  // Print: Univer draws on a canvas, so printing uses a plain table of the sheet's values.
  useEffect(() => {
    if (!printRows) return;
    const t = setTimeout(() => {
      window.print();
      setPrintRows(null);
    }, 50);
    return () => clearTimeout(t);
  }, [printRows]);

  if (query.isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (query.error || !query.data) return <p className="p-10 text-center text-[14px]">{(query.error as Error)?.message ?? 'This spreadsheet could not be opened.'}</p>;
  const d = query.data;

  const activeSheet = () => {
    const book = getData();
    const sid = apiRef.current?.getActiveWorkbook()?.getActiveSheet()?.getSheetId();
    return book ? book.sheets[sid ?? book.sheetOrder[0]!] : undefined;
  };

  return (
    <EditorShell>
      <EditorTopBar
        item={d.item}
        role={d.role}
        caps={d.caps}
        root={d.root}
        path={d.path}
        state={state}
        savedAt={savedAt}
        others={others}
        onSaveVersion={async () => {
          try {
            const v = await api.saveVersion(id);
            toast(`Saved “${v.name}”`);
            void qc.invalidateQueries({ queryKey: ['versions', id] });
          } catch (e) {
            toast(errText(e), 'error');
          }
        }}
        onHistory={() => setHistory(true)}
        onPrint={() => {
          const sh = activeSheet();
          if (!sh) return;
          const rows = Object.keys(sh.cellData ?? {}).map(Number);
          const maxRow = Math.min(rows.length ? Math.max(...rows) : 0, 4999);
          const maxCol = Math.min(Math.max(0, ...rows.flatMap((r) => Object.keys(sh.cellData[r] ?? {}).map(Number))), 59);
          const out: string[][] = [];
          for (let r = 0; r <= maxRow; r++) {
            const line: string[] = [];
            for (let c = 0; c <= maxCol; c++) {
              const cell = sh.cellData[r]?.[c];
              const v = cell?.v ?? cell?.p?.body?.dataStream?.trim() ?? '';
              line.push(v === null ? '' : String(v));
            }
            out.push(line);
          }
          setPrintRows(out);
        }}
        exports={[
          {
            label: 'Download as Excel (.xlsx)',
            onSelect: async () => {
              const book = getData();
              if (!book) return;
              try {
                saveBlob(await workbookToXlsx(book), `${d.item.name}.xlsx`);
              } catch (e) {
                toast(errText(e), 'error');
              }
            },
          },
          {
            label: 'Download this sheet as CSV',
            onSelect: () => {
              const sh = activeSheet();
              if (sh) saveBlob(new Blob([sheetToCsv(sh)], { type: 'text/csv;charset=utf-8' }), `${d.item.name} - ${sh.name}.csv`);
            },
          },
        ]}
      />
      {conflict && <ConflictBar text={conflict} />}
      {previewing && (
        <div className="flex items-center gap-3 border-b border-line bg-primary-soft px-4 py-2 text-[13px] text-primary print:hidden">
          <span className="flex-1">Looking at “{previewing}”. This is not the current spreadsheet; changes here are not saved.</span>
          <Button variant="outline" className="h-8" onClick={() => setPreviewing(null)}>
            Back to current
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1 print:hidden">
          <div ref={host} className="absolute inset-0" />
          {!d.caps.download && me && <Watermark wm={{ name: me.name, contact: me.phone ?? me.email ?? '', code: `${id.slice(0, 4)}-XLS`.toUpperCase() }} />}
        </div>
        {history && (
          <VersionPanel
            id={id}
            canRestore={canEdit}
            onClose={() => {
              setHistory(false);
              setPreviewing(null);
            }}
            onPreview={async (vid, name) => {
              const v = await api.versionData(id, vid);
              setPreviewing(name);
              // Show the old version read-only in the same place.
              requestAnimationFrame(() => {
                previewDispose.current?.();
                previewDispose.current = mount(v.data, false);
              });
            }}
            onRestored={(version) => {
              setPreviewing(null);
              resetVersion(version);
              void qc.invalidateQueries({ queryKey: ['content', id] });
            }}
          />
        )}
      </div>
      {printRows && (
        <div className="print-area hidden print:block">
          <h1 style={{ fontSize: 16, marginBottom: 8 }}>{d.item.name}</h1>
          <table style={{ borderCollapse: 'collapse', fontSize: 11 }}>
            <tbody>
              {printRows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j} style={{ border: '1px solid #bbb', padding: '2px 6px' }}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </EditorShell>
  );
}
