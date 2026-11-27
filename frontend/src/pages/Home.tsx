import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FileSpreadsheet, FileText, FolderPlus, Link2, Upload } from 'lucide-react';
import { useEffect } from 'react';
import { api, type User } from '../api/drive';
import { useTarget } from '../components/AppShell';
import { FileList } from '../components/FileList';
import { Spinner } from '../components/ui';
import { useActions } from '../lib/actions';
import { LayoutSwitch, useLayout } from './DriveView';

/** The first page after sign-in: quick create, what you opened lately, your starred items. */
export function Home() {
  const qc = useQueryClient();
  const me = qc.getQueryData<User>(['me']);
  const actions = useActions();
  const { setTarget, openUpload } = useTarget();
  const recent = useQuery({ queryKey: ['list', 'recent'], queryFn: () => api.list({ view: 'recent' }) });
  const starred = useQuery({ queryKey: ['list', 'starred'], queryFn: () => api.list({ view: 'starred' }) });
  const [layout, setLayout] = useLayout();

  useEffect(() => setTarget({ folderId: null, canAdd: true, label: 'My drive', root: 'my' }), [setTarget]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const quick = [
    { label: 'New document', icon: <FileText size={18} />, run: () => actions.ask({ kind: 'doc', parentId: null, label: 'My drive' }) },
    { label: 'New spreadsheet', icon: <FileSpreadsheet size={18} />, run: () => actions.ask({ kind: 'sheet', parentId: null, label: 'My drive' }) },
    { label: 'Upload files', icon: <Upload size={18} />, run: openUpload },
    { label: 'New folder', icon: <FolderPlus size={18} />, run: () => actions.ask({ kind: 'folder', parentId: null, label: 'My drive' }) },
    { label: 'Link to a web page', icon: <Link2 size={18} />, run: () => actions.ask({ kind: 'link', parentId: null, label: 'My drive' }) },
  ];

  return (
    <div className="mx-auto max-w-6xl px-3 py-6 sm:px-6">
      <h1 className="text-[20px] font-semibold tracking-tight">
        {greeting}, {me?.name.split(' ')[0]}
      </h1>
      <div className={`mt-4 mb-8 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-5 ${me?.personal ? 'hidden' : ''}`}>
        {quick.map((q) => (
          <button key={q.label} onClick={q.run} className="flex items-center gap-3 rounded-lg border border-line bg-panel px-4 py-3 text-left text-[13.5px] hover:border-faint hover:bg-hover">
            <span className="text-accent">{q.icon}</span>
            {q.label}
          </button>
        ))}
      </div>

      <Section title="Recent" more="/recent" action={<LayoutSwitch layout={layout} onChange={setLayout} />}>
        {recent.isLoading ? (
          <Spinner />
        ) : recent.data?.items.length ? (
          <FileList items={recent.data.items.slice(0, layout === 'grid' ? 10 : 8)} layout={layout} fixedOrder showOwner showOpened />
        ) : (
          <Empty text="Files you open, and your own files that change, show up here." />
        )}
      </Section>

      <Section title="Starred" more="/starred">
        {starred.isLoading ? (
          <Spinner />
        ) : starred.data?.items.length ? (
          <FileList items={starred.data.items.slice(0, 8)} layout="list" showOwner />
        ) : (
          <Empty text="Star the files and folders you use most to find them here." />
        )}
      </Section>
    </div>
  );
}

function Section({ title, more, action, children }: { title: string; more: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center gap-3">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <Link to={more} className="text-[13px] text-accent hover:underline">
          See all
        </Link>
        <span className="ml-auto">{action}</span>
      </div>
      {children}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">{text}</p>;
