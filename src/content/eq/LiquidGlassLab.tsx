import { useRef, useState } from 'preact/hooks';
import { DEFAULT_LIQUID_GLASS_CONFIG } from '../../shared/storage';
import type { LiquidGlassConfig } from '../../shared/types';
import type { SiteTheme } from '../theme';
import { computeLiquidGlassParams } from '../liquid-glass';

export interface LiquidGlassLabProps {
  theme: SiteTheme;
  oledEnabled: boolean;
  config: LiquidGlassConfig;
  onChange: (next: LiquidGlassConfig) => void;
}

const PRESETS: { id: string; label: string; config: Partial<LiquidGlassConfig> }[] = [
  {
    id: 'soft',
    label: 'Мягкое (без засвета)',
    config: {
      intensity: 75,
      blurPx: 14,
      refraction: 0.45,
      chromAberration: 0.02,
      edgeHighlight: 0,
      topSpecular: 0.08,
      opacity: 0.24,
      saturation: 1.3,
      brightness: 1.02,
      cornerRadius: 14,
      shadowOpacity: 0.2,
    },
  },
  {
    id: 'crystal',
    label: 'Кристалл',
    config: {
      intensity: 90,
      blurPx: 8,
      refraction: 1.05,
      chromAberration: 0.09,
      edgeHighlight: 0.42,
      topSpecular: 0.55,
      opacity: 0.16,
      saturation: 1.55,
      brightness: 1.06,
      cornerRadius: 18,
      shadowOpacity: 0.34,
    },
  },
  {
    id: 'apple',
    label: 'Apple Glass',
    config: {
      intensity: 85,
      blurPx: 18,
      refraction: 0.69,
      chromAberration: 0.05,
      edgeHighlight: 0.24,
      topSpecular: 0.36,
      opacity: 0.26,
      saturation: 1.4,
      brightness: 1.04,
      cornerRadius: 16,
      shadowOpacity: 0.28,
    },
  },
];

interface SliderSpec {
  key: keyof LiquidGlassConfig;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const SLIDERS: SliderSpec[] = [
  {
    key: 'intensity',
    label: 'Сила эффекта',
    hint: '0% полностью отключает стекло',
    min: 0,
    max: 100,
    step: 5,
    format: (v) => (v > 0 ? `${Math.round(v)}%` : 'Выкл'),
  },
  {
    key: 'edgeHighlight',
    label: 'Белый засвет по краям',
    hint: 'Fresnel / рамка — 0 убирает полностью',
    min: 0,
    max: 1,
    step: 0.02,
    format: (v) => (v <= 0 ? 'Выкл' : v.toFixed(2)),
  },
  {
    key: 'topSpecular',
    label: 'Верхний блик',
    hint: 'Светлая полоска сверху — 0 выключает',
    min: 0,
    max: 1,
    step: 0.02,
    format: (v) => (v <= 0 ? 'Выкл' : v.toFixed(2)),
  },
  {
    key: 'blurPx',
    label: 'Размытие (Blur)',
    hint: 'Сила матового фона за стеклом',
    min: 0,
    max: 32,
    step: 0.5,
    format: (v) => `${v.toFixed(1)} px`,
  },
  {
    key: 'refraction',
    label: 'Преломление (Refraction)',
    hint: 'Искажение линзы (ior = 1.5)',
    min: 0,
    max: 1.5,
    step: 0.05,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'chromAberration',
    label: 'Дисперсия RGB',
    hint: 'Хроматическая аберрация по краям',
    min: 0,
    max: 0.15,
    step: 0.005,
    format: (v) => (v <= 0 ? 'Выкл' : v.toFixed(3)),
  },
  {
    key: 'opacity',
    label: 'Плотность фона',
    hint: 'Меньше = прозрачнее стекло',
    min: 0.05,
    max: 0.9,
    step: 0.01,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'saturation',
    label: 'Насыщенность',
    hint: 'Сочность цветов сквозь стекло',
    min: 0.5,
    max: 2.2,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'brightness',
    label: 'Яркость',
    hint: 'Яркость фона сквозь стекло',
    min: 0.6,
    max: 1.4,
    step: 0.02,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'cornerRadius',
    label: 'Скругление',
    hint: 'Радиус углов панелей и меню',
    min: 4,
    max: 40,
    step: 1,
    format: (v) => `${Math.round(v)} px`,
  },
  {
    key: 'shadowOpacity',
    label: 'Глубина тени',
    hint: '0 убирает внешнюю и внутреннюю тень',
    min: 0,
    max: 0.8,
    step: 0.02,
    format: (v) => (v <= 0 ? 'Выкл' : v.toFixed(2)),
  },
];

export function LiquidGlassLab({ theme, oledEnabled, config, onChange }: LiquidGlassLabProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    offsetX: number;
    offsetY: number;
    lastX: number;
    lastY: number;
  }>({ active: false, offsetX: 0, offsetY: 0, lastX: 0, lastY: 0 });

  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 180, y: 42 });
  const [tilt, setTilt] = useState<{ rx: number; ry: number; dragging: boolean }>({
    rx: 0,
    ry: 0,
    dragging: false,
  });

  const p = computeLiquidGlassParams(config);
  const isLight = theme === 'light';
  const bgRgb = isLight ? '255, 255, 255' : oledEnabled ? '0, 0, 0' : '20, 20, 26';
  const bgAlpha = isLight ? Math.min(0.92, p.opacity + 0.14) : oledEnabled ? Math.max(0.05, p.opacity * 0.85) : p.opacity;
  const edge = p.edgeHL;
  const topSpec = p.topSpecular;
  const borderAlpha = isLight ? edge * 0.85 : edge * 0.55;
  const fresAlpha = isLight ? edge * 0.42 : edge * 0.28;
  const topAlpha = isLight ? topSpec * 0.95 : topSpec * 0.72;

  const previewShadows = [
    topAlpha > 0.005 ? `inset 0 1.5px 0 rgba(255, 255, 255, ${topAlpha.toFixed(3)})` : '',
    edge > 0.005 ? `inset 0 -1px 0 rgba(255, 255, 255, ${(borderAlpha * 0.45).toFixed(3)})` : '',
    edge > 0.005 ? `inset 0 0 18px rgba(210, 232, 255, ${fresAlpha.toFixed(3)})` : '',
    p.shadowAlpha > 0.005 ? `inset 0 -2px 6px rgba(0, 0, 0, ${(p.shadowAlpha * 0.7).toFixed(3)})` : '',
    p.shadowAlpha > 0.005 ? `0 12px 28px rgba(0, 0, 0, ${(p.shadowAlpha * 1.2).toFixed(3)})` : '',
  ]
    .filter(Boolean)
    .join(', ');

  const previewBg = isLight
    ? `linear-gradient(180deg, rgba(255,255,255,${Math.min(0.95, bgAlpha + topSpec * 0.3).toFixed(3)}), rgba(245,247,255,${bgAlpha.toFixed(3)}))`
    : `linear-gradient(180deg, rgba(255,255,255,${(topSpec * 0.34).toFixed(3)}), rgba(${bgRgb},${bgAlpha.toFixed(3)}) 58%, rgba(255,255,255,${(edge * 0.14).toFixed(3)}))`;

  const previewBackdrop =
    config.intensity <= 0
      ? 'none'
      : p.refract > 0.005
        ? `url(#ow-lg-filter) blur(${p.blurPx.toFixed(1)}px) saturate(${p.saturate.toFixed(2)}) brightness(${p.brightness.toFixed(2)})`
        : `blur(${p.blurPx.toFixed(1)}px) saturate(${p.saturate.toFixed(2)}) brightness(${p.brightness.toFixed(2)})`;

  const handlePointerDown = (ev: PointerEvent) => {
    const el = ev.currentTarget as HTMLElement;
    const stage = stageRef.current;
    if (!stage) return;
    const elRect = el.getBoundingClientRect();
    dragRef.current = {
      active: true,
      offsetX: ev.clientX - elRect.left,
      offsetY: ev.clientY - elRect.top,
      lastX: ev.clientX,
      lastY: ev.clientY,
    };
    setTilt({ rx: 0, ry: 0, dragging: true });
    el.setPointerCapture?.(ev.pointerId);
    ev.preventDefault();
  };

  const handlePointerMove = (ev: PointerEvent) => {
    if (!dragRef.current.active || !stageRef.current) return;
    const el = ev.currentTarget as HTMLElement;
    const sRect = stageRef.current.getBoundingClientRect();
    const elW = el.offsetWidth || 168;
    const elH = el.offsetHeight || 52;
    const nx = Math.max(8, Math.min(sRect.width - elW - 8, ev.clientX - sRect.left - dragRef.current.offsetX));
    const ny = Math.max(8, Math.min(sRect.height - elH - 8, ev.clientY - sRect.top - dragRef.current.offsetY));
    const dx = ev.clientX - dragRef.current.lastX;
    const dy = ev.clientY - dragRef.current.lastY;
    dragRef.current.lastX = ev.clientX;
    dragRef.current.lastY = ev.clientY;
    setPos({ x: nx, y: ny });
    setTilt({
      rx: Math.max(-14, Math.min(14, -dy * 1.15)),
      ry: Math.max(-14, Math.min(14, dx * 1.15)),
      dragging: true,
    });
  };

  const handlePointerUp = (ev: PointerEvent) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    (ev.currentTarget as HTMLElement).releasePointerCapture?.(ev.pointerId);
    setTilt({ rx: 0, ry: 0, dragging: false });
  };

  const updateField = (key: keyof LiquidGlassConfig, val: number) => {
    onChange({ ...config, [key]: val });
  };

  return (
    <div class="lg-lab">
      <div class="lg-lab-header">
        <div>
          <h3 class="eq-title" style="font-size:15px;">Лаборатория жидкого стекла</h3>
          <span class="eq-sub">
            По мотивам ybouane/liquidglass — крути параметры и перетаскивай кнопку в предпросмотре
          </span>
        </div>

        <label class="eq-switch">
          <span>{config.intensity > 0 ? `${config.intensity}%` : 'Выкл'}</span>
          <input
            type="checkbox"
            checked={config.intensity > 0}
            onChange={(e) => {
              const on = (e.target as HTMLInputElement).checked;
              onChange({ ...config, intensity: on ? (config.intensity > 0 ? config.intensity : 80) : 0 });
            }}
          />
          <span class="eq-switch-track" />
        </label>
      </div>

      <div class="lg-presets">
        {PRESETS.map((pr) => (
          <button
            key={pr.id}
            type="button"
            class="eq-preset-btn"
            onClick={() => onChange({ ...DEFAULT_LIQUID_GLASS_CONFIG, ...pr.config })}
          >
            {pr.label}
          </button>
        ))}
        <button
          type="button"
          class="eq-btn"
          style="margin-left:auto;height:28px;"
          onClick={() => onChange({ ...DEFAULT_LIQUID_GLASS_CONFIG, intensity: config.intensity > 0 ? 75 : 0 })}
        >
          Сбросить
        </button>
      </div>

      <div
        ref={stageRef}
        class={`lg-stage ${isLight ? 'light' : ''}`}
        aria-label="Предпросмотр жидкого стекла"
      >
        <div class="lg-orb lg-orb--a" />
        <div class="lg-orb lg-orb--b" />
        <div class="lg-orb lg-orb--c" />
        <div class="lg-stage-stripes" />
        <div class="lg-stage-copy">
          <span>ouWave • Liquid Glass • SoundCloud</span>
          <small>128 BPM · Bass · Refraction · Fresnel</small>
        </div>

        <div
          class={`lg-drag-pill ${tilt.dragging ? 'dragging' : ''}`}
          style={{
            left: `${Math.round(pos.x)}px`,
            top: `${Math.round(pos.y)}px`,
            borderRadius: `${Math.max(8, Math.min(36, config.cornerRadius))}px`,
            background: previewBg,
            border: borderAlpha > 0.005 ? `1px solid rgba(255, 255, 255, ${borderAlpha.toFixed(3)})` : '1px solid transparent',
            boxShadow: previewShadows || 'none',
            backdropFilter: previewBackdrop,
            WebkitBackdropFilter: previewBackdrop,
            transform: `perspective(420px) rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${tilt.ry.toFixed(1)}deg) scale(${tilt.dragging ? 1.04 : 1})`,
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <span class="lg-pill-dot" />
          <span>Потяни меня</span>
        </div>

        <span class="lg-stage-hint">Удерживай и двигай кнопку мышкой</span>
      </div>

      <div class="lg-sliders-grid">
        {SLIDERS.map((spec) => (
          <div key={spec.key} class="eq-extra-item eq-extra-item--slider">
            <div class="eq-extra-top">
              <div class="eq-extra-text">
                <span class="eq-extra-title">{spec.label}</span>
                <span class="eq-extra-desc">{spec.hint}</span>
              </div>
              <span class="eq-extra-val">{spec.format(config[spec.key])}</span>
            </div>
            <input
              type="range"
              class="eq-hslider"
              min={spec.min}
              max={spec.max}
              step={spec.step}
              value={config[spec.key]}
              aria-label={spec.label}
              onInput={(e) => updateField(spec.key, Number((e.target as HTMLInputElement).value))}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
