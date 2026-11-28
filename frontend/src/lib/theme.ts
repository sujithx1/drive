/** Light, dark or the system's choice, remembered in this browser. */
export type Theme = 'system' | 'light' | 'dark';

export const getTheme = (): Theme => {
  try {
    const t = localStorage.getItem('drive:theme');
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
};

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export function applyTheme(t: Theme = getTheme()) {
  const html = document.documentElement;
  if (t === 'system') html.removeAttribute('data-theme');
  else html.setAttribute('data-theme', t);
  // The .dark class drives the colours (shadcn/ui convention); "system" follows the OS live.
  html.classList.toggle('dark', t === 'dark' || (t === 'system' && systemDark()));
  html.style.colorScheme = t === 'system' ? '' : t;
}

if (typeof window !== 'undefined') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => getTheme() === 'system' && applyTheme('system'));
}

export function setTheme(t: Theme) {
  try {
    if (t === 'system') localStorage.removeItem('drive:theme');
    else localStorage.setItem('drive:theme', t);
  } catch {
    /* ignore */
  }
  applyTheme(t);
}

/** The accent palette (index.css has one block per name), remembered in this browser. */
export const ACCENTS = [
  { id: 'ocean', label: 'Blue', swatch: '#0b57d0' },
  { id: 'emerald', label: 'Green', swatch: 'oklch(0.5 0.12 155)' },
  { id: 'violet', label: 'Purple', swatch: 'oklch(0.5 0.18 290)' },
  { id: 'rose', label: 'Red', swatch: 'oklch(0.52 0.18 15)' },
  { id: 'amber', label: 'Amber', swatch: 'oklch(0.52 0.12 60)' },
  { id: 'ink', label: 'Ink', swatch: '#1f1f1f' },
] as const;
export type Accent = (typeof ACCENTS)[number]['id'];

export const getAccent = (): Accent => {
  try {
    const a = localStorage.getItem('drive:accent');
    return ACCENTS.some((x) => x.id === a) ? (a as Accent) : 'ocean';
  } catch {
    return 'ocean';
  }
};

export function applyAccent(a: Accent = getAccent()) {
  const html = document.documentElement;
  if (a === 'ocean') html.removeAttribute('data-accent');
  else html.setAttribute('data-accent', a);
}

export function setAccent(a: Accent) {
  try {
    localStorage.setItem('drive:accent', a);
  } catch {
    /* ignore */
  }
  applyAccent(a);
}

/** The optional glass effect (see index.css), remembered in this browser. Off unless turned on. */
export const getGlass = (): boolean => {
  try {
    return localStorage.getItem('drive:glass') === 'on';
  } catch {
    return false;
  }
};

export function applyGlass(on: boolean = getGlass()) {
  document.documentElement.toggleAttribute('data-glass', on);
}

export function setGlass(on: boolean) {
  try {
    if (on) localStorage.setItem('drive:glass', 'on');
    else localStorage.removeItem('drive:glass');
  } catch {
    /* ignore */
  }
  applyGlass(on);
}
