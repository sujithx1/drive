import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { LinkStatus } from '../components/security';
import { Button, Spinner, useToast } from '../components/ui';
import { when } from '../lib/format';

/** Every external view link in the organisation, with Revoke. */
export function AdminLinks() {
  const qc = useQueryClient();
  const toast = useToast();
  const links = useQuery({ queryKey: ['admin-links'], queryFn: api.allExternalLinks });
  return (
    <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6">
      <h1 className="mb-2 text-[24px] leading-tight font-semibold">External links</h1>
      <p className="mb-4 max-w-2xl text-[13px] text-muted-foreground">
        View links people made for someone outside the company. Links are off until you allow External links for a role under Access rules (for everyone, or for one folder).
      </p>
      {links.isLoading ? (
        <Spinner />
      ) : !links.data?.length ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-[13px] text-muted-foreground">No links yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-[13px]">
            <thead className="border-b border-line text-left text-[12px] text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">File</th>
                <th className="px-4 py-2 font-medium">Label</th>
                <th className="px-4 py-2 font-medium">Made by</th>
                <th className="px-4 py-2 font-medium">Opens</th>
                <th className="px-4 py-2 font-medium">Expires</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {links.data.map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="max-w-56 truncate px-4 py-2">{l.fileName}</td>
                  <td className="px-4 py-2 text-muted-foreground">{l.label || '—'}</td>
                  <td className="px-4 py-2">{l.createdByName}</td>
                  <td className="px-4 py-2 tabular">
                    {l.opens}
                    {l.maxOpens ? ` / ${l.maxOpens}` : ''}
                  </td>
                  <td className="px-4 py-2 tabular text-muted-foreground">{when(l.expiresAt)}</td>
                  <td className="px-4 py-2">
                    <LinkStatus status={l.status} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    {l.status === 'active' && (
                      <Button
                        variant="ghost"
                        className="text-danger"
                        onClick={async () => {
                          await api.revokeExternalLink(l.id).catch((e) => toast(errText(e), 'error'));
                          void qc.invalidateQueries({ queryKey: ['admin-links'] });
                        }}
                      >
                        Revoke
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
