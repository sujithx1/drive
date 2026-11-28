import { useQueryClient } from '@tanstack/react-query';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  RemoveFormatting,
  SquareCode,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { Watermark } from '../components/security';
import { Button, Dialog, Input, Menu, Spinner, cx, useToast } from '../components/ui';
import { ConflictBar, EditorShell, EditorTopBar, VersionPanel, saveBlob } from './EditorChrome';
import { useContent, usePresence } from './useContent';

/** Documents: like Word or Google Docs, saved as TipTap JSON. */
export function DocEditor({ id }: { id: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const editorRef = useRef<Editor | null>(null);
  const getData = useCallback(() => editorRef.current?.getJSON() ?? null, []);
  const { query, state, savedAt, conflict, changed, canEdit, resetVersion } = useContent<JSONContent>(id, getData);
  const others = usePresence(id, canEdit);
  const [history, setHistory] = useState(false);
  const [preview, setPreview] = useState<{ name: string; data: JSONContent } | null>(null);
  const me = qc.getQueryData<{ name: string; phone: string | null; email: string | null }>(['me']);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
        TableKit.configure({ table: { resizable: true } }),
        Image.configure({ inline: false, allowBase64: true }),
        Placeholder.configure({ placeholder: 'Start writing…' }),
      ],
      content: query.data?.data ?? null,
      editable: false,
      // Only real edits count (not the editor starting up or turning read-only on/off).
      onUpdate: ({ transaction }) => {
        if (transaction.docChanged) changed();
      },
      immediatelyRender: false,
    },
    [query.data],
  );
  editorRef.current = editor;

  useEffect(() => {
    editor?.setEditable(canEdit && state !== 'conflict');
  }, [editor, canEdit, state]);

  if (query.isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (query.error || !query.data) return <p className="p-10 text-center text-[14px]">{(query.error as Error)?.message ?? 'This document could not be opened.'}</p>;
  const d = query.data;

  const exportHtml = (asWord: boolean) => {
    const body = editor?.getHTML() ?? '';
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${d.item.name}</title><style>body{font-family:Calibri,Arial,sans-serif;max-width:800px;margin:40px auto;line-height:1.5}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}img{max-width:100%}</style></head><body>${body}</body></html>`;
    saveBlob(new Blob([html], { type: asWord ? 'application/msword' : 'text/html' }), `${d.item.name}.${asWord ? 'doc' : 'html'}`);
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
        onPrint={() => window.print()}
        exports={[
          { label: 'Download as Word (.doc)', onSelect: () => exportHtml(true) },
          { label: 'Download as web page (.html)', onSelect: () => exportHtml(false) },
        ]}
      />
      {conflict && <ConflictBar text={conflict} />}
      {editor && canEdit && <Toolbar editor={editor} />}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto py-6 print:overflow-visible print:py-0">
          <div className="print-area relative mx-auto min-h-[calc(100%-1rem)] w-full max-w-[850px] bg-popover px-6 py-10 shadow-pop ring-1 ring-line sm:rounded-lg sm:px-16 print:max-w-none print:shadow-none print:ring-0">
            {preview ? (
              <ReadOnlyDoc data={preview.data} />
            ) : (
              <EditorContent editor={editor} className="doc-page" />
            )}
            {!d.caps.download && me && <Watermark wm={{ name: me.name, contact: me.phone ?? me.email ?? '', code: `${id.slice(0, 4)}-DOC`.toUpperCase() }} />}
          </div>
        </div>
        {history && (
          <VersionPanel
            id={id}
            canRestore={canEdit}
            onClose={() => {
              setHistory(false);
              setPreview(null);
            }}
            onPreview={async (vid, name) => {
              const v = await api.versionData<JSONContent>(id, vid);
              setPreview({ name, data: v.data });
            }}
            onRestored={(version) => {
              setPreview(null);
              resetVersion(version);
              void qc.invalidateQueries({ queryKey: ['content', id] });
            }}
          />
        )}
      </div>
      {preview && (
        <div className="flex items-center gap-3 border-t border-line bg-primary-soft px-4 py-2 text-[13px] text-primary print:hidden">
          <span className="flex-1">Looking at “{preview.name}”. This is not the current document.</span>
          <Button variant="outline" className="h-8" onClick={() => setPreview(null)}>
            Back to current
          </Button>
        </div>
      )}
    </EditorShell>
  );
}

function ReadOnlyDoc({ data }: { data: JSONContent }) {
  const editor = useEditor({ extensions: [StarterKit, TableKit, Image], content: data, editable: false, immediatelyRender: false }, [data]);
  return <EditorContent editor={editor} className="doc-page" />;
}

function Toolbar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
      link: e.isActive('link'),
      table: e.isActive('table'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const [linking, setLinking] = useState(false);
  const [tableMenu, setTableMenu] = useState<{ x: number; y: number } | null>(null);
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const c = () => editor.chain().focus();

  return (
    <div className="mx-2 mb-2 flex shrink-0 flex-wrap items-center gap-0.5 rounded-3xl bg-secondary px-3 py-1 sm:mx-4 print:hidden" role="toolbar" aria-label="Formatting">
      <Tb label="Undo (Ctrl Z)" onClick={() => c().undo().run()} disabled={!s.canUndo}>
        <Undo2 size={16} />
      </Tb>
      <Tb label="Redo (Ctrl Y)" onClick={() => c().redo().run()} disabled={!s.canRedo}>
        <Redo2 size={16} />
      </Tb>
      <Sep />
      <select
        aria-label="Text style"
        value={s.h1 ? '1' : s.h2 ? '2' : s.h3 ? '3' : '0'}
        onChange={(e) => {
          const l = Number(e.target.value) as 0 | 1 | 2 | 3;
          if (l === 0) c().setParagraph().run();
          else c().setHeading({ level: l }).run();
        }}
        className="h-8 rounded-lg border border-line bg-card px-1.5 text-[13px]"
      >
        <option value="0">Normal text</option>
        <option value="1">Heading 1</option>
        <option value="2">Heading 2</option>
        <option value="3">Heading 3</option>
      </select>
      <Sep />
      <Tb label="Bold (Ctrl B)" active={s.bold} onClick={() => c().toggleBold().run()}>
        <Bold size={16} />
      </Tb>
      <Tb label="Italic (Ctrl I)" active={s.italic} onClick={() => c().toggleItalic().run()}>
        <Italic size={16} />
      </Tb>
      <Tb label="Underline (Ctrl U)" active={s.underline} onClick={() => c().toggleUnderline().run()}>
        <UnderlineIcon size={16} />
      </Tb>
      <Tb label="Strikethrough" active={s.strike} onClick={() => c().toggleStrike().run()}>
        <Strikethrough size={16} />
      </Tb>
      <Tb label="Code" active={s.code} onClick={() => c().toggleCode().run()}>
        <Code size={16} />
      </Tb>
      <Tb label="Clear formatting" onClick={() => c().unsetAllMarks().clearNodes().run()}>
        <RemoveFormatting size={16} />
      </Tb>
      <Sep />
      <Tb label="Heading 1" active={s.h1} onClick={() => c().toggleHeading({ level: 1 }).run()}>
        <Heading1 size={16} />
      </Tb>
      <Tb label="Heading 2" active={s.h2} onClick={() => c().toggleHeading({ level: 2 }).run()}>
        <Heading2 size={16} />
      </Tb>
      <Tb label="Heading 3" active={s.h3} onClick={() => c().toggleHeading({ level: 3 }).run()}>
        <Heading3 size={16} />
      </Tb>
      <Sep />
      <Tb label="Bulleted list" active={s.bullet} onClick={() => c().toggleBulletList().run()}>
        <List size={16} />
      </Tb>
      <Tb label="Numbered list" active={s.ordered} onClick={() => c().toggleOrderedList().run()}>
        <ListOrdered size={16} />
      </Tb>
      <Tb label="Quote" active={s.quote} onClick={() => c().toggleBlockquote().run()}>
        <Quote size={16} />
      </Tb>
      <Tb label="Code block" active={s.codeBlock} onClick={() => c().toggleCodeBlock().run()}>
        <SquareCode size={16} />
      </Tb>
      <Tb label="Horizontal line" onClick={() => c().setHorizontalRule().run()}>
        <Minus size={16} />
      </Tb>
      <Sep />
      <Tb label="Link (Ctrl K)" active={s.link} onClick={() => setLinking(true)}>
        <Link2 size={16} />
      </Tb>
      <Tb
        label="Table"
        active={s.table}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setTableMenu({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <TableIcon size={16} />
      </Tb>
      <Tb label="Image" onClick={() => file.current?.click()}>
        <ImagePlus size={16} />
      </Tb>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (f.size > 2 * 1024 * 1024) return toast('Images in a document can be at most 2 MB', 'error');
          const src = await new Promise<string>((ok) => {
            const r = new FileReader();
            r.onload = () => ok(String(r.result));
            r.readAsDataURL(f);
          });
          c().setImage({ src, alt: f.name }).run();
        }}
      />
      {linking && <LinkDialog editor={editor} onClose={() => setLinking(false)} />}
      {tableMenu && (
        <Menu
          at={tableMenu}
          onClose={() => setTableMenu(null)}
          items={
            s.table
              ? [
                  { label: 'Row above', onSelect: () => c().addRowBefore().run() },
                  { label: 'Row below', onSelect: () => c().addRowAfter().run() },
                  { label: 'Column left', onSelect: () => c().addColumnBefore().run() },
                  { label: 'Column right', onSelect: () => c().addColumnAfter().run() },
                  'sep',
                  { label: 'Header row on/off', onSelect: () => c().toggleHeaderRow().run() },
                  { label: 'Merge or split cells', onSelect: () => c().mergeOrSplit().run() },
                  'sep',
                  { label: 'Delete row', danger: true, onSelect: () => c().deleteRow().run() },
                  { label: 'Delete column', danger: true, onSelect: () => c().deleteColumn().run() },
                  { label: 'Delete table', danger: true, onSelect: () => c().deleteTable().run() },
                ]
              : [
                  { label: 'Insert table 3 × 3', onSelect: () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
                  { label: 'Insert table 5 × 4', onSelect: () => c().insertTable({ rows: 5, cols: 4, withHeaderRow: true }).run() },
                ]
          }
        />
      )}
    </div>
  );
}

function LinkDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [url, setUrl] = useState<string>(editor.getAttributes('link').href ?? 'https://');
  const apply = () => {
    const u = url.trim();
    if (!u || u === 'https://') editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: /^(https?:|mailto:)/i.test(u) ? u : `https://${u}` }).run();
    onClose();
  };
  return (
    <Dialog
      title="Link"
      onClose={onClose}
      footer={
        <>
          {editor.isActive('link') && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              onClick={() => {
                editor.chain().focus().extendMarkRange('link').unsetLink().run();
                onClose();
              }}
            >
              Remove link
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={apply}>
            Apply
          </Button>
        </>
      }
    >
      <Input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && apply()} />
    </Dialog>
  );
}

function Tb({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cx('inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-ink disabled:opacity-40', active && 'bg-primary-soft text-primary')}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px bg-line" />;
