import type { SiteTheme } from './theme';

const CANVAS_ID = 'ouwave-snow-canvas';

interface Snowflake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  drift: number;
  phase: number;
  alpha: number;
  layer: 0 | 1 | 2;
}

/**
 * Lightweight full-viewport ambient snowfall overlay (pointer-events: none).
 * Pauses animation automatically when the tab is hidden.
 */
export class SnowOverlay {
  private enabled = false;
  private theme: SiteTheme = 'dark';
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private flakes: Snowflake[] = [];
  private rafId: number | null = null;
  private width = 0;
  private height = 0;
  private time = 0;

  setTheme(theme: SiteTheme): void {
    this.theme = theme;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.start();
    } else {
      this.stop();
    }
  }

  private onResize = (): void => {
    this.resize();
    this.seedFlakes();
  };

  private onVisibility = (): void => {
    if (!this.enabled) return;
    if (document.hidden) {
      this.cancelRaf();
    } else {
      this.scheduleRaf();
    }
  };

  private resize(): void {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  private createFlake(randomY: boolean): Snowflake {
    const roll = Math.random();
    const layer: 0 | 1 | 2 = roll < 0.55 ? 0 : roll < 0.88 ? 1 : 2;
    const r = layer === 0 ? 1.1 + Math.random() * 1.1 : layer === 1 ? 2.1 + Math.random() * 1.4 : 3.6 + Math.random() * 1.6;
    const speedY = layer === 0 ? 0.35 + Math.random() * 0.35 : layer === 1 ? 0.65 + Math.random() * 0.55 : 0.95 + Math.random() * 0.65;
    const alpha = layer === 0 ? 0.28 + Math.random() * 0.24 : layer === 1 ? 0.45 + Math.random() * 0.28 : 0.3 + Math.random() * 0.22;
    return {
      x: Math.random() * this.width,
      y: randomY ? Math.random() * this.height : -10 - Math.random() * 30,
      r,
      speedY,
      drift: (Math.random() - 0.5) * 0.35,
      phase: Math.random() * Math.PI * 2,
      alpha,
      layer,
    };
  }

  private seedFlakes(): void {
    const target = Math.max(42, Math.min(88, Math.round(this.width / 22)));
    if (this.flakes.length > target) {
      this.flakes.length = target;
      return;
    }
    while (this.flakes.length < target) {
      this.flakes.push(this.createFlake(true));
    }
  }

  private draw = (): void => {
    this.rafId = null;
    if (!this.enabled || !this.ctx || document.hidden) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    this.time += 0.016;

    const isLight = this.theme === 'light';
    for (let i = 0; i < this.flakes.length; i += 1) {
      const f = this.flakes[i];
      const sway = Math.sin(this.time * (0.65 + f.layer * 0.2) + f.phase) * (0.28 + f.layer * 0.2);
      f.x += f.drift + sway;
      f.y += f.speedY;

      if (f.y > this.height + 12) {
        this.flakes[i] = this.createFlake(false);
        continue;
      }
      if (f.x < -12) f.x = this.width + 10;
      else if (f.x > this.width + 12) f.x = -10;

      const twinkle = 0.85 + Math.sin(this.time * 1.4 + f.phase) * 0.15;
      const a = Math.min(0.9, f.alpha * twinkle);

      if (f.layer === 2) {
        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.7);
        if (isLight) {
          grad.addColorStop(0, `rgba(148, 163, 184, ${a * 0.65})`);
          grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
        } else {
          grad.addColorStop(0, `rgba(241, 245, 249, ${a})`);
          grad.addColorStop(1, 'rgba(226, 232, 240, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 1.7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = isLight
          ? `rgba(148, 163, 184, ${a * 0.72})`
          : `rgba(248, 250, 252, ${a})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    this.scheduleRaf();
  };

  private scheduleRaf(): void {
    if (this.rafId === null && this.enabled && !document.hidden) {
      this.rafId = requestAnimationFrame(this.draw);
    }
  }

  private cancelRaf(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private start(): void {
    let canvas = document.getElementById(CANVAS_ID) as HTMLCanvasElement | null;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = CANVAS_ID;
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText =
        'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000;display:block;';
      (document.body || document.documentElement).appendChild(canvas);
    }
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
    this.seedFlakes();
    window.addEventListener('resize', this.onResize, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.scheduleRaf();
  }

  private stop(): void {
    this.cancelRaf();
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
    this.flakes = [];
  }
}
