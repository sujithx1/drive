import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { api } from '../api/drive';
import { Preview } from '../components/Preview';
import { Spinner } from '../components/ui';

/** /file/:id — a copied link to a file: opens it in the viewer, closing goes to its folder. */
export function FilePage({ fileId }: { fileId: string }) {
  const navigate = useNavigate();
  const details = useQuery({ queryKey: ['details', fileId], queryFn: () => api.details(fileId), retry: false });
  if (details.isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }
  const d = details.data;
  if (d?.item.type === 'doc' || d?.item.type === 'sheet') {
    void navigate(d.item.type === 'doc' ? { to: '/doc/$docId', params: { docId: d.item.id } } : { to: '/sheet/$sheetId', params: { sheetId: d.item.id } });
    return null;
  }
  if (!d || d.item.type !== 'file') {
    return (
      <div className="py-20 text-center">
        <p className="text-[14px]">{d?.item.type === 'link' ? 'This is a saved web link.' : 'This file is gone, or it is not shared with you.'}</p>
        {d?.item.url && (
          <a href={d.item.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[13px] text-primary hover:underline">
            Open {d.item.url}
          </a>
        )}
        <p>
          <Link to="/" className="mt-2 inline-block text-[13px] text-primary hover:underline">
            Go to Home
          </Link>
        </p>
      </div>
    );
  }
  const parent = d.path.length > 1 ? d.path[d.path.length - 2]! : null;
  const back = () => (parent ? navigate({ to: '/folder/$folderId', params: { folderId: parent.id } }) : navigate({ to: d.root === 'my' ? '/my' : '/shared' }));
  return <Preview files={[d.item]} index={0} onIndex={() => {}} onClose={() => void back()} />;
}
