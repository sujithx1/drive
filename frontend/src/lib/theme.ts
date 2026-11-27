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

export function applyTheme(t: Theme = getTheme()) {
  const html = document.documentElement;
  if (t === 'system') html.removeAttribute('data-theme');
  else html.setAttribute('data-theme', t);
  html.style.colorScheme = t === 'system' ? '' : t;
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
