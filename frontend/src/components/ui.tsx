import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, Eye, Loader2, Lock, Smartphone, Stamp as StampIcon } from 'lucide-react';
import { Button as UiButton } from '@/components/shadcn/button';
import { Dialog as UiDialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/shadcn/dialog';
import { Input as UiInput } from '@/components/shadcn/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/shadcn/tooltip';
import { cn } from '@/lib/utils';

/** Joins class names; later Tailwind classes win over earlier ones. */
const cx = cn;

/**
 * The protection stamp: one look for every "this file is guarded" state (watermarked, view only,
 * encrypted vault, personal device). Outlined and mono, like an office rubber stamp.
 */
type StampKind = 'watermarked' | 'view-only' | 'encrypted' | 'personal';
const stampIcons: Record<StampKind, ReactNode> = {
  watermarked: <StampIcon size={12} strokeWidth={1.75} />,
  'view-only': <Eye size={12} strokeWidth={1.75} />,
  encrypted: <Lock size={12} strokeWidth={1.75} />,
  personal: <Smartphone size={12} strokeWidth={1.75} />,
};
export function Stamp({ kind, children, title, onDark }: { kind: StampKind; children: ReactNode; title?: string; onDark?: boolean }) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium whitespace-nowrap',
        onDark ? 'bg-white/12 text-white/85' : 'bg-muted text-muted-foreground',
      )}
    >
      {stampIcons[kind]}
      {children}
    </span>
  );
}

type Variant = 'primary' | 'outline' | 'ghost' | 'danger';
const shadcnVariant = { primary: 'default', outline: 'outline', ghost: 'ghost', danger: 'destructive' } as const;

/** Material 3 buttons with the variant names the screens already use: filled, outlined (blue text), text, danger. */
const variantClass: Record<Variant, string> = {
  primary: 'hover:shadow-elev1',
  outline: 'border-faint bg-transparent text-primary shadow-none hover:bg-primary/8 hover:text-primary dark:bg-transparent dark:border-faint',
  ghost: '',
  danger: '',
};
export function Button({ variant = 'outline', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <UiButton variant={shadcnVariant[variant]} className={cn('h-10 rounded-full px-6 font-display text-[14px] font-medium has-[>svg]:px-5', variantClass[variant], className)} {...p} />;
}

/** A square icon button with a tooltip naming what it does. */
export function IconButton({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <UiButton variant="ghost" size="icon-sm" aria-label={label} className={cn('rounded-full text-muted-foreground hover:text-foreground', className)} {...p} />
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-4 animate-spin text-muted-foreground', className)} aria-label="Loading" />;
}

export function Input({ className, ...p }: React.ComponentProps<'input'>) {
  return <UiInput className={cn('h-10 rounded-xl text-[13px] md:text-[13px]', className)} {...p} />;
}

// ---------- dialog ----------

/** A modal with a title, body and optional footer of buttons (shadcn/ui Dialog underneath). */
export function Dialog({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean | 'xl' }) {
  return (
    <UiDialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={cn('max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-[28px] border-0 bg-popover p-0 shadow-pop', wide === 'xl' ? 'sm:max-w-3xl' : wide ? 'sm:max-w-lg' : 'sm:max-w-sm')} aria-describedby={undefined}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="font-display text-[24px] leading-tight font-semibold break-words">{title}</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 overflow-y-auto px-6 pb-6">{children}</div>
        {footer && <DialogFooter className="px-6 pt-2 pb-6">{footer}</DialogFooter>}
      </DialogContent>
    </UiDialog>
  );
}

// ---------- menu ----------

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Shown when pointing at a greyed-out item: why it is not available. */
  hint?: string;
}

/** A small popup menu at a point (from a button, or a right-click). */
export function Menu({ at, items, onClose }: { at: { x: number; y: number }; items: (MenuItem | 'sep')[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.min(at.x, window.innerWidth - r.width - 8), y: at.y + r.height > window.innerHeight - 8 ? Math.max(8, at.y - r.height) : at.y });
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [at]);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === 'ArrowDown' ? 1 : btns.length - 1)) % btns.length]?.focus();
      }
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  return createPortal(
    <div ref={ref} role="menu" style={{ left: pos.x, top: pos.y }} className="fixed z-50 min-w-56 animate-in rounded-lg bg-popover py-2 text-popover-foreground shadow-pop fade-in-0 zoom-in-95">
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="my-2 h-px bg-border" />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={it.disabled}
            title={it.disabled ? it.hint : undefined}
            onClick={() => {
              onClose();
              it.onSelect();
            }}
            className={cx(
              'flex h-8 w-full items-center gap-4 px-4 text-left text-[14px] outline-none select-none hover:bg-accent focus:bg-accent disabled:pointer-events-none disabled:opacity-40',
              it.danger ? 'text-destructive hover:bg-destructive/10 focus:bg-destructive/10' : 'text-popover-foreground',
            )}
          >
            <span className={cx('flex w-5 justify-center [&>svg]:size-[18px]', it.danger ? 'text-destructive' : 'text-muted-foreground')}>{it.icon}</span>
            {it.label}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

// ---------- toast ----------

const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'error') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: 'ok' | 'error' }[]>([]);
  const show = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed bottom-24 left-4 z-[60] flex flex-col items-start gap-2 md:bottom-6 md:left-6">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="flex min-h-12 max-w-[min(90vw,36rem)] animate-in items-center gap-3 rounded-lg bg-[#303030] px-4 py-3 text-[14px] text-[#f2f2f2] shadow-pop fade-in-0 slide-in-from-bottom-2 dark:bg-[#e3e3e3] dark:text-[#303030]"
          >
            {t.kind === 'error' && <CircleAlert size={18} className="shrink-0 text-[#f2b8b5] dark:text-[#b3261e]" />}
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export { cx };

/** The Drive mark: a folder on a rounded tile in the accent colour (follows the colour setting). */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden className={cn('shrink-0', className)}>
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path d="M8 11.5A2.5 2.5 0 0 1 10.5 9h4l2 2.5h5A2.5 2.5 0 0 1 24 14v6.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 8 20.5z" fill="var(--primary-foreground)" />
    </svg>
  );
}
