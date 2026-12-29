import type { MemoryStats } from '../../shared/types';

export interface SystemSettingsProps {
  localizerEnabled: boolean;
  tasteOnlyMode: boolean;
  adBlockEnabled: boolean;
  hideUnavailableTracks: boolean;
  experimentalModeEnabled: boolean;
  ramOptimizationEnabled: boolean;
  memStats: MemoryStats | null;
  trimStatus: string | null;
  onToggleLocalizer: (enabled: boolean) => void;
  onToggleTasteOnly: (enabled: boolean) => void;
  onToggleAdBlock: (enabled: boolean) => void;
  onToggleHideUnavailable: (enabled: boolean) => void;
  onToggleExperimental: (enabled: boolean) => void;
  onToggleRamOpt: (enabled: boolean) => void;
  onRefreshMemory: () => void;
  onTrimNow: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function SystemSettings({
  localizerEnabled,
  tasteOnlyMode,
  adBlockEnabled,
  hideUnavailableTracks,
  experimentalModeEnabled,
  ramOptimizationEnabled,
  memStats,
  trimStatus,
  onToggleLocalizer,
  onToggleTasteOnly,
  onToggleAdBlock,
  onToggleHideUnavailable,
  onToggleExperimental,
  onToggleRamOpt,
  onRefreshMemory,
  onTrimNow,
}: SystemSettingsProps) {
  return (
    <div class="sys-wrap" aria-label="Системные настройки ouWave">
      <div class="sys-list">
        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">Русификатор интерфейса SoundCloud</span>
            <span class="eq-extra-desc">Переводит UI без затрагивания треков и ников</span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={localizerEnabled}
              onChange={(e) => onToggleLocalizer((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>

        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">Только рекомендации (без лайков SC)</span>
            <span class="eq-extra-desc">
              👍 / 👎, дослушивания и повторы обучают волну локально, без лайков в аккаунте
            </span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={tasteOnlyMode}
              onChange={(e) => onToggleTasteOnly((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>

        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">Блокировка рекламы и промо SC</span>
            <span class="eq-extra-desc">Скрывает баннеры, Pro-промо и рекламные посты</span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={adBlockEnabled}
              onChange={(e) => onToggleAdBlock((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>

        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">Скрывать недоступные треки</span>
            <span class="eq-extra-desc">
              Прячет серые треки с пометкой «Недоступно в регионе» внутри плейлистов
            </span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={hideUnavailableTracks}
              onChange={(e) => onToggleHideUnavailable((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>

        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">Экспериментальный режим</span>
            <span class="eq-extra-desc">
              Добавляет кнопки усиления громкости x2, x3, x4 и x5 справа от микшера
            </span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={experimentalModeEnabled}
              onChange={(e) => onToggleExperimental((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>

        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">Режим оптимизации ОЗУ</span>
            <span class="eq-extra-desc">Триммер буфера и content-visibility ленты</span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={ramOptimizationEnabled}
              onChange={(e) => onToggleRamOpt((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>
      </div>

      <div class="eq-extra-item sys-mem-row">
        <div class="eq-extra-text">
          <span class="eq-extra-title">
            {trimStatus ? (
              <span style="color:var(--eq-accent);">{trimStatus}</span>
            ) : memStats?.available ? (
              <>
                JS-память SC: <strong>{formatMb(memStats.usedJSHeapSize)}</strong>
              </>
            ) : (
              'JS-память SC: Недоступно'
            )}
          </span>
          <span class="eq-extra-desc">
            Очищает отсоединённые узлы DOM и старые фрагменты аудио-буферов MSE
          </span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
          <button type="button" class="eq-btn" onClick={onRefreshMemory} title="Обновить замер">
            Обновить
          </button>
          <button type="button" class="eq-btn primary" onClick={onTrimNow}>
            Почистить сейчас
          </button>
        </div>
      </div>
    </div>
  );
}
