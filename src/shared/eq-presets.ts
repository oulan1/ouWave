import type { EqualizerPreset, EqualizerSettings } from './types';

export const EQ_FREQUENCIES = [
  32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
] as const;

export const EQ_LABELS = [
  '32 Hz',
  '64 Hz',
  '125 Hz',
  '250 Hz',
  '500 Hz',
  '1 kHz',
  '2 kHz',
  '4 kHz',
  '8 kHz',
  '16 kHz',
] as const;

export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;

export function clampDb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(value * 10) / 10));
}

export function normalizeBands(bands: number[]): number[] {
  return EQ_FREQUENCIES.map((_, idx) => clampDb(bands[idx] ?? 0));
}

export const BUILTIN_EQ_PRESETS: EqualizerPreset[] = [
  {
    id: 'flat',
    name: 'По умолчанию (Flat)',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  },
  {
    id: 'bass-boost',
    name: 'Bass Boost',
    bands: [6, 5.5, 4.5, 2.5, 0.5, 0, 0, 1, 1.5, 2],
    preamp: -2,
  },
  {
    id: 'phonk-hard',
    name: 'Phonk / Hard',
    bands: [7, 6.5, 4, 1, -1.5, 1, 2.5, 3.5, 4, 4.5],
    preamp: -3,
  },
  {
    id: 'electronic',
    name: 'Электроника',
    bands: [4.5, 4, 2, 0, -1.5, 1, 2, 3.5, 4.5, 5],
    preamp: -2,
  },
  {
    id: 'hip-hop',
    name: 'Хип-хоп',
    bands: [5.5, 5, 3, 1, -1, -0.5, 1, 2, 2.5, 3],
    preamp: -2,
  },
  {
    id: 'rock',
    name: 'Рок',
    bands: [4, 3, 1.5, -1, -1.5, 0.5, 2.5, 3.5, 4, 3.5],
    preamp: -1.5,
  },
  {
    id: 'vocal',
    name: 'Вокал',
    bands: [-2, -1.5, -0.5, 1.5, 3.5, 4.5, 3.5, 2, 0.5, -0.5],
    preamp: -1,
  },
  {
    id: 'night',
    name: 'Ночной',
    bands: [-3, -2, 0, 1.5, 2, 1.5, 0, -1.5, -3, -4],
    preamp: -1,
  },
];

export const DEFAULT_EQ_SETTINGS: EqualizerSettings = {
  enabled: false,
  activePresetId: 'flat',
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  preamp: 0,
  customPresets: [],
};

export function applyPresetToSettings(
  current: EqualizerSettings,
  preset: EqualizerPreset,
): EqualizerSettings {
  return {
    ...current,
    activePresetId: preset.id,
    bands: normalizeBands(preset.bands),
    preamp: clampDb(preset.preamp),
  };
}

export function getPresetName(settings: EqualizerSettings): string {
  if (settings.activePresetId === 'custom') return 'Свой';
  const builtin = BUILTIN_EQ_PRESETS.find((p) => p.id === settings.activePresetId);
  if (builtin) return builtin.name;
  const user = settings.customPresets.find((p) => p.id === settings.activePresetId);
  if (user) return user.name;
  return 'По умолчанию (Flat)';
}
