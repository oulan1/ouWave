export type SiteTheme = 'dark' | 'light';

function parseRgbLuminance(color: string): number | null {
  const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return null;
  const r = Number(m[1]) / 255;
  const g = Number(m[2]) / 255;
  const b = Number(m[3]) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function detectSiteTheme(): SiteTheme {
  const body = document.body;
  const html = document.documentElement;
  if (body?.classList.contains('theme-dark') || html?.classList.contains('theme-dark')) {
    return 'dark';
  }
  if (body?.classList.contains('theme-light') || html?.classList.contains('theme-light')) {
    return 'light';
  }
  const attr = html?.getAttribute('data-theme') || body?.getAttribute('data-theme');
  if (attr === 'dark' || attr === 'light') return attr;

  if (body) {
    const lum = parseRgbLuminance(getComputedStyle(body).backgroundColor);
    if (lum !== null) return lum < 0.45 ? 'dark' : 'light';
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function observeSiteTheme(onChange: (theme: SiteTheme) => void): () => void {
  let current = detectSiteTheme();
  onChange(current);

  const check = () => {
    const next = detectSiteTheme();
    if (next !== current) {
      current = next;
      onChange(next);
    }
  };

  const obs = new MutationObserver(check);
  if (document.body) {
    obs.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
  }
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });

  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  mq?.addEventListener?.('change', check);

  return () => {
    obs.disconnect();
    mq?.removeEventListener?.('change', check);
  };
}
