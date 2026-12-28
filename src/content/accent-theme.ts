import { DEFAULT_ACCENT_COLOR, sanitizeAccentColor } from '../shared/storage';

const ACCENT_STYLE_ID = 'ouwave-accent-style';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function adjustBrightness(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  const toHex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${toHex(clamp(r))}${toHex(clamp(g))}${toHex(clamp(b))}`;
}

export function getAccentHover(hex: string): string {
  const clean = sanitizeAccentColor(hex);
  const [r, g, b] = hexToRgb(clean);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.72 ? adjustBrightness(clean, 0.85) : adjustBrightness(clean, 1.16);
}

function buildAccentCss(accent: string): string {
  const hover = getAccentHover(accent);
  const [r, g, b] = hexToRgb(accent);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const onAccent = lum > 0.72 ? '#111111' : '#ffffff';

  return `
    :root {
      --ow-accent: ${accent};
      --ow-accent-hover: ${hover};
      --ow-accent-rgb: ${r}, ${g}, ${b};
      --ow-on-accent: ${onAccent};
      --sc-color-orange: ${accent} !important;
      --color-accent: ${accent} !important;
      --theme-accent: ${accent} !important;
      --brand-primary: ${accent} !important;
    }

    /* SoundCloud primary orange buttons & play icons */
    body .sc-button-cta,
    body .sc-button-orange,
    body .playButton,
    body .sc-button-play,
    body .playbackTimeline__progressBar,
    body .playbackTimeline__progressHandle,
    body .volume__sliderProgress,
    body .volume__sliderHandle {
      background-color: ${accent} !important;
      border-color: ${accent} !important;
      color: ${onAccent} !important;
    }

    body .sc-button-cta:hover,
    body .sc-button-orange:hover,
    body .playButton:hover,
    body .sc-button-play:hover {
      background-color: ${hover} !important;
      border-color: ${hover} !important;
    }

    /* Orange text, active links, tabs & selected controls */
    body .sc-orange,
    body .sc-text-primary,
    body .g-tabs-link.active,
    body .ouwave-lib-tab.active .ouwave-tab-link,
    body .ouwave-lib-tab .ouwave-tab-link.active,
    body .sc-button-selected,
    body .sc-button-like.sc-button-selected,
    body .sc-button-repost.sc-button-selected,
    body .sc-button-follow.sc-button-selected,
    body .playbackSoundBadge__like.sc-button-selected,
    body .playbackTimeline__timePassed,
    body .shuffleControl.m-shuffling,
    body .repeatControl.m-one,
    body .repeatControl.m-all,
    body a.sc-link-primary:hover {
      color: ${accent} !important;
    }

    body .g-tabs-link.active,
    body .ouwave-lib-tab.active .ouwave-tab-link,
    body .ouwave-lib-tab .ouwave-tab-link.active {
      border-bottom-color: ${accent} !important;
    }

    body .sc-button-selected svg path,
    body .sc-button-like.sc-button-selected svg path,
    body .playbackSoundBadge__like.sc-button-selected svg path,
    body .shuffleControl.m-shuffling svg path,
    body .repeatControl.m-one svg path,
    body .repeatControl.m-all svg path {
      fill: ${accent} !important;
    }

    body .notificationIcon.hasNotifications::after {
      background-color: ${accent} !important;
    }

    /* Native Liquid Glass orange button overrides */
    body .sc-button-cta,
    body .sc-button-orange {
      background: linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 0.96) 0%, rgba(${r}, ${g}, ${b}, 0.82) 100%) !important;
      box-shadow: inset 0 1.2px 0 rgba(255, 255, 255, 0.45), inset 0 -2px 5px rgba(0, 0, 0, 0.28), 0 6px 18px rgba(${r}, ${g}, ${b}, 0.34) !important;
    }

    /* Native webiIframe track-page waveform & playhead overrides */
    .MuiSlider-track,
    .MuiSlider-thumb,
    [role="slider"][aria-label="waveform"] + div,
    clipPath[id^="waveform-progress-"][id$="-played"] ~ g path,
    clipPath[id^="waveform-progress-"][id$="-played"] ~ g rect {
      fill: ${accent};
      background-color: ${accent};
    }

    /* ouWave bottom bar orange accents */
    .ouwave-timeline-fill,
    .ouwave-timeline-thumb,
    .ouwave-badge-like.liked {
      background-color: ${accent} !important;
      color: ${accent} !important;
    }

    .ouwave-lyrics-btn,
    .ouwave-pip-btn {
      border-color: rgba(${r}, ${g}, ${b}, 0.65) !important;
      color: ${accent} !important;
    }
  `;
}

function getWebiDoc(): Document | null {
  try {
    const iframe = document.querySelector<HTMLIFrameElement>(
      'iframe.webiIframeV2Layout, iframe.webiIframe',
    );
    const doc = iframe?.contentDocument;
    if (!doc || !doc.body) return null;
    if (doc.location?.pathname?.includes('/pages/standby')) return null;
    return doc;
  } catch {
    return null;
  }
}

/**
 * Replaces SoundCloud's signature orange (#ff5500) everywhere — SC shell, track iframes,
 * and every ouWave Shadow DOM widget — with any chosen preset or custom color.
 */
export class AccentThemeController {
  private color = DEFAULT_ACCENT_COLOR;
  private iframeTimer: number | null = null;

  setColor(raw: string): void {
    this.color = sanitizeAccentColor(raw);
    this.apply();
  }

  getColor(): string {
    return this.color;
  }

  applyToShadowHost(host: HTMLElement | null): void {
    if (!host) return;
    const hover = getAccentHover(this.color);
    const [r, g, b] = hexToRgb(this.color);
    host.style.setProperty('--ow-accent', this.color);
    host.style.setProperty('--ow-accent-hover', hover);
    host.style.setProperty('--ow-user-accent', this.color);
    host.style.setProperty('--ow-user-accent-hover', hover);
    host.style.setProperty('--ow-accent-rgb', `${r}, ${g}, ${b}`);
  }

  private inject(doc: Document, css: string): void {
    let style = doc.getElementById(ACCENT_STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = doc.createElement('style');
      style.id = ACCENT_STYLE_ID;
    }
    style.textContent = css;
    (doc.head || doc.documentElement).appendChild(style);
  }

  private remove(doc: Document): void {
    doc.getElementById(ACCENT_STYLE_ID)?.remove();
  }

  private apply(): void {
    const hover = getAccentHover(this.color);
    const [r, g, b] = hexToRgb(this.color);
    document.documentElement.style.setProperty('--ow-accent', this.color);
    document.documentElement.style.setProperty('--ow-accent-hover', hover);
    document.documentElement.style.setProperty('--ow-accent-rgb', `${r}, ${g}, ${b}`);

    if (this.color.toLowerCase() === DEFAULT_ACCENT_COLOR) {
      this.remove(document);
      const webi = getWebiDoc();
      if (webi) this.remove(webi);
      if (this.iframeTimer !== null) {
        clearInterval(this.iframeTimer);
        this.iframeTimer = null;
      }
      return;
    }

    const css = buildAccentCss(this.color);
    this.inject(document, css);
    const webi = getWebiDoc();
    if (webi) this.inject(webi, css);

    if (this.iframeTimer === null) {
      this.iframeTimer = window.setInterval(() => {
        if (this.color.toLowerCase() === DEFAULT_ACCENT_COLOR) return;
        const doc = getWebiDoc();
        if (doc && !doc.getElementById(ACCENT_STYLE_ID)) {
          this.inject(doc, buildAccentCss(this.color));
        }
      }, 1200);
    }
  }
}
