import { ChevronDown, ChevronUp, RotateCw, X } from 'lucide-react';
import { useState } from 'react';
import { bytes } from '../lib/format';
import { cancelUpload, clearFinished, retryUpload, useUploads } from '../lib/uploads';
import { IconButton } from './ui';

export function UploadTray() {
  const uploads = useUploads();
  const [open, setOpen] = useState(true);
  if (uploads.length === 0) return null;
  const done = uploads.filter((u) => u.status === 'done').length;
  const active = uploads.some((u) => u.status === 'waiting' || u.status === 'sending');
  const failed = uploads.filter((u) => u.status === 'failed').length;

  return (
    <div className="fixed right-4 bottom-20 z-40 md:bottom-4 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-line bg-popover shadow-pop">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="flex-1 text-[13px] font-medium">
          {active ? `Uploading · ${done} of ${uploads.length}` : failed ? `${failed} upload${failed > 1 ? 's' : ''} failed` : `${done} uploaded`}
        </span>
        <IconButton label={open ? 'Collapse' : 'Expand'} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </IconButton>
        {!active && (
          <IconButton label="Close" onClick={clearFinished}>
            <X size={16} />
          </IconButton>
        )}
      </div>
      {open && (
        <ul className="max-h-64 overflow-y-auto">
          {uploads.map((u) => {
            const pct = u.size ? Math.round((u.sent / u.size) * 100) : 100;
            return (
              <li key={u.id} className="border-b border-line px-3 py-2 last:border-0">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[13px]">{u.name}</span>
                  <span className={`text-[12px] tabular ${u.status === 'failed' ? 'text-danger' : 'text-muted-foreground'}`}>
                    {u.status === 'sending' ? `${pct}%` : u.status === 'waiting' ? 'Waiting' : u.status === 'done' ? bytes(u.size) : u.status === 'cancelled' ? 'Cancelled' : 'Failed'}
                  </span>
                  {(u.status === 'sending' || u.status === 'waiting') && (
                    <IconButton label="Cancel" className="size-6" onClick={() => cancelUpload(u.id)}>
                      <X size={14} />
                    </IconButton>
                  )}
                  {(u.status === 'failed' || u.status === 'cancelled') && (
                    <IconButton label="Retry" className="size-6" onClick={() => retryUpload(u.id)}>
                      <RotateCw size={13} />
                    </IconButton>
                  )}
                </div>
                {u.status === 'sending' && (
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-hover">
                    <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
                  </div>
                )}
                {u.status === 'failed' && u.error && <p className="mt-0.5 text-[12px] text-danger">{u.error}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
