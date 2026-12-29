const BOOST_STYLE_ID = 'ouwave-boost-bar-style';
const BAR_ID = 'ouwave-boost-bar';
const MULTIPLIERS = [2, 3, 4, 5] as const;

const BOOST_CSS = `
  #${BAR_ID} {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin: 0 6px 0 4px;
    flex-shrink: 0;
    align-self: center;
    user-select: none;
    -webkit-user-select: none;
  }
  #${BAR_ID} .ow-boost-btn {
    height: 24px;
    min-width: 28px;
    padding: 0 6px;
    border-radius: 9999px;
    border: 1px solid rgba(255, 255, 255, 0.22);
    background: rgba(255, 255, 255, 0.08);
    color: #e5e7eb;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    cursor: pointer;
    box-sizing: border-box;
    transition: transform 0.12s ease, background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
  }
  body.theme-light #${BAR_ID} .ow-boost-btn:not(.active) {
    border-color: rgba(0, 0, 0, 0.18);
    background: rgba(0, 0, 0, 0.06);
    color: #1f2937;
  }
  #${BAR_ID} .ow-boost-btn:hover {
    transform: translateY(-1px);
    border-color: var(--ow-accent, #ff5500);
    color: #ffffff;
  }
  body.theme-light #${BAR_ID} .ow-boost-btn:not(.active):hover {
    color: #111111;
  }
  #${BAR_ID} .ow-boost-btn:active {
    transform: scale(0.94);
  }
  #${BAR_ID} .ow-boost-btn.active {
    background: var(--ow-accent, #ff5500) !important;
    border-color: rgba(255, 225, 200, 0.6) !important;
    color: var(--ow-on-accent, #ffffff) !important;
    box-shadow: 0 0 10px rgba(var(--ow-accent-rgb, 255, 85, 0), 0.45);
  }
`;

/**
 * Renders experimental x2 / x3 / x4 / x5 volume boost buttons immediately right of the SC volume mixer.
 * Completely hidden and reset to 1x when Experimental Mode is disabled.
 */
export class VolumeBoostBar {
  private enabled = false;
  private multiplier = 1;
  private onChange: (nextMultiplier: number) => void;
  private barEl: HTMLDivElement | null = null;
  private observer: MutationObserver | null = null;

  constructor(onChange: (nextMultiplier: number) => void) {
    this.onChange = onChange;
  }

  setState(enabled: boolean, multiplier: number): void {
    this.enabled = enabled;
    this.multiplier = enabled ? Math.max(1, Math.min(5, Math.round(multiplier || 1))) : 1;
    this.sync();
  }

  sync(): void {
    if (!this.enabled) {
      this.barEl?.remove();
      this.barEl = null;
      document.getElementById(BOOST_STYLE_ID)?.remove();
      this.observer?.disconnect();
      this.observer = null;
      return;
    }

    if (!document.getElementById(BOOST_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = BOOST_STYLE_ID;
      style.textContent = BOOST_CSS;
      (document.head || document.documentElement).appendChild(style);
    }

    const volSlot = document.querySelector<HTMLElement>('.playControls .playControls__volume');
    if (!volSlot || !volSlot.parentElement) {
      this.watchForPlaybar();
      return;
    }

    if (!this.barEl) {
      const bar = document.createElement('div');
      bar.id = BAR_ID;
      bar.className = 'ow-boost-bar';
      bar.setAttribute('aria-label', 'Экспериментальное усиление громкости');
      for (const n of MULTIPLIERS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ow-boost-btn';
        btn.dataset.boost = String(n);
        btn.textContent = `x${n}`;
        btn.title = `Усиление громкости x${n} (нажмите ещё раз, чтобы вернуть x1)`;
        btn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const next = this.multiplier === n ? 1 : n;
          this.onChange(next);
        });
        bar.appendChild(btn);
      }
      this.barEl = bar;
    }

    if (this.barEl.previousElementSibling !== volSlot) {
      volSlot.after(this.barEl);
    }

    this.barEl.querySelectorAll<HTMLButtonElement>('.ow-boost-btn').forEach((btn) => {
      const val = Number(btn.dataset.boost);
      const isActive = this.multiplier === val;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  private watchForPlaybar(): void {
    if (this.observer || !document.body) return;
    this.observer = new MutationObserver(() => {
      if (!this.enabled) return;
      if (document.querySelector('.playControls .playControls__volume')) {
        this.sync();
      }
    });
    this.observer.observe(document.body, { childList: true, subtree: true });
  }
}
