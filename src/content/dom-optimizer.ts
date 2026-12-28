const TARGET_SELECTOR = [
  '.mixedSelectionModule',
  '.soundList__item',
  '.trackItem',
  '.stream__item',
  '.activity',
  '.waveform',
].join(', ');

const STYLE_ID = 'ouwave-dom-opt-style';

export class DomOptimizer {
  private enabled = false;
  private intersectionObs: IntersectionObserver | null = null;
  private mutationObs: MutationObserver | null = null;
  private observed = new WeakSet<Element>();
  private styledEls = new Set<HTMLElement>();
  private scanTimer: number | null = null;

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.start();
    } else {
      this.stop();
    }
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .ouwave-offscreen {
        content-visibility: auto !important;
        contain: layout style paint !important;
      }
      .ouwave-offscreen canvas {
        visibility: hidden !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  private start(): void {
    if (typeof IntersectionObserver === 'undefined') return;
    this.ensureStyle();

    this.intersectionObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          if (!el.isConnected) {
            this.intersectionObs?.unobserve(el);
            this.styledEls.delete(el);
            continue;
          }
          if (entry.isIntersecting) {
            el.classList.remove('ouwave-offscreen');
            this.styledEls.delete(el);
          } else {
            const h = Math.round(entry.boundingClientRect.height);
            if (h > 40) {
              el.style.setProperty('contain-intrinsic-size', `auto ${h}px`);
            }
            el.classList.add('ouwave-offscreen');
            this.styledEls.add(el);
          }
        }
      },
      { rootMargin: '600px 0px 600px 0px' },
    );

    this.scan();

    this.mutationObs = new MutationObserver(() => {
      if (this.scanTimer !== null) return;
      this.scanTimer = window.setTimeout(() => {
        this.scanTimer = null;
        this.scan();
      }, 300);
    });
    if (document.body) {
      this.mutationObs.observe(document.body, { childList: true, subtree: true });
    }
  }

  private scan(): void {
    if (!this.intersectionObs) return;
    const nodes = document.querySelectorAll(TARGET_SELECTOR);
    for (const node of nodes) {
      if (this.observed.has(node)) continue;
      if (node.closest('#ouwave-wave-host, #ouwave-eq-host')) continue;
      this.observed.add(node);
      this.intersectionObs.observe(node);
    }
  }

  cleanupDetached(): number {
    let cleaned = 0;
    for (const el of this.styledEls) {
      if (!el.isConnected) {
        this.styledEls.delete(el);
        cleaned += 1;
      }
    }
    return cleaned;
  }

  private stop(): void {
    if (this.scanTimer !== null) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    this.mutationObs?.disconnect();
    this.mutationObs = null;
    this.intersectionObs?.disconnect();
    this.intersectionObs = null;

    for (const el of this.styledEls) {
      el.classList.remove('ouwave-offscreen');
      el.style.removeProperty('contain-intrinsic-size');
    }
    this.styledEls.clear();
    this.observed = new WeakSet<Element>();
    document.getElementById(STYLE_ID)?.remove();
  }
}
