import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, Share2, X } from 'lucide-react';
import { api, type User } from '../api/drive';
import { useActions } from '../lib/actions';
import { bytes, fullDate } from '../lib/format';
import { AccessList } from './dialogs';
import { FileIcon } from './FileIcon';
import { Button, IconButton, Spinner } from './ui';
import { useQueryClient } from '@tanstack/react-query';

const scanText: Record<string, string> = {
  pending: 'Running…',
  clean: 'No threats found',
  infected: 'Blocked: harmful file',
  skipped: 'Not scanned (too large)',
  error: 'Could not be scanned',
};

const typeName = (type: string, mime: string | null) =>
  type === 'folder' ? 'Folder' : type === 'link' ? 'Web link' : type === 'doc' ? 'Document' : type === 'sheet' ? 'Spreadsheet' : mime ? mime.replace(/^application\//, '').replace(/^(\w+)\/(.+)$/, (_, a: string, b: string) => `${b.toUpperCase()} ${a}`) : 'File';

/** The "i" panel: everything about one item. */
export function DetailsPanel({ id }: { id: string }) {
  const actions = useActions();
  const qc = useQueryClient();
  const me = qc.getQueryData<User>(['me']);
  const details = useQuery({ queryKey: ['details', id], queryFn: () => api.details(id), retry: false });
  const shares = useQuery({ queryKey: ['shares', id], queryFn: () => api.shares(id), enabled: details.isSuccess });
  const d = details.data;
  const item = d?.item;
  const location = d ? [d.root === 'my' ? 'My drive' : 'Shared with me', ...d.path.slice(0, -1).map((p) => p.name)].join(' › ') : '';

  return (
    <aside className="flex h-full w-full flex-col sm:w-80" aria-label="Details">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
        <span className="flex-1 text-[14px] font-medium">Details</span>
        <IconButton label="Close details" onClick={() => actions.showDetails(null)}>
          <X size={16} />
        </IconButton>
      </div>
      {details.isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : details.error || !item || !d ? (
        <p className="p-4 text-[13px] text-muted-foreground">This item is gone or no longer shared with you.</p>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <div className="flex items-center justify-center border-b border-line bg-hover p-4">
            {item.previewUrl ? <img src={item.previewUrl} alt="" className="max-h-44 rounded object-contain" /> : <FileIcon item={item} size={44} />}
          </div>
          <div className="p-4">
            <h3 className="mb-3 text-[14px] font-medium break-words">{item.name}</h3>
            <div className="mb-4 flex flex-wrap gap-2">
              {!item.trashedAt && (
                <Button onClick={() => actions.open(item)}>
                  <ExternalLink size={14} /> Open
                </Button>
              )}
              {item.type !== 'link' && (
                <Button onClick={() => actions.download([item])}>
                  <Download size={14} /> Download
                </Button>
              )}
              {(d.role === 'owner' || item.ownerId === me?.id) && (
                <Button onClick={() => actions.ask({ kind: 'share', items: [item] })}>
                  <Share2 size={14} /> Share
                </Button>
              )}
            </div>
            <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-2 text-[13px]">
              <Row k="Type" v={typeName(item.type, item.mimeType)} />
              {item.type === 'link' && <Row k="Address" v={<span className="break-all">{item.url}</span>} />}
              <Row k="Owner" v={item.ownerId === me?.id ? 'me' : item.ownerName} />
              <Row k="Your access" v={d.role === 'owner' ? 'Owner' : d.role === 'editor' ? 'Can edit' : 'Can view'} />
              <Row k="Location" v={location} />
              {item.type === 'file' && <Row k="Size" v={bytes(item.size)} />}
              {item.type === 'file' && item.scanStatus && <Row k="Virus scan" v={scanText[item.scanStatus]} />}
              <Row k="Modified" v={fullDate(item.updatedAt)} />
              <Row k="Created" v={fullDate(item.createdAt)} />
            </dl>
            <h4 className="mt-5 mb-1 text-[12px] font-medium text-muted-foreground">Who has access</h4>
            {shares.isLoading ? <Spinner /> : <AccessList shares={shares.data} />}
          </div>
        </div>
      )}
    </aside>
  );
}

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <>
    <dt className="text-muted-foreground">{k}</dt>
    <dd className="min-w-0">{v}</dd>
  </>
);
