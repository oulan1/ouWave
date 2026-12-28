import { useEffect, useState } from 'preact/hooks';
import { getPresetName } from '../shared/eq-presets';
import {
  getStorageValues,
  setAdBlockEnabled,
  setDefaultPlaylist,
  setLocalizerEnabled,
  setRamOptimizationEnabled,
  setTasteOnlyMode,
} from '../shared/storage';
import type {
  EqualizerSettings,
  ListeningStatsSummary,
  MemoryStats,
  OwnedPlaylistSummary,
  UpdateCache,
  WaveDashboardData,
  WeightRecord,
} from '../shared/types';

type TabId = 'genres' | 'artists' | 'tags' | 'stats' | 'mute';

function fmtDurationRu(sec: number): string {
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} ч ${rem} мин` : `${h} ч`;
}

const REPO_URL = 'https://github.com/oulan1/ouWave';
const WIN_UPDATE_CMD =
  'powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; iex (irm \'https://raw.githubusercontent.com/oulan1/ouWave/main/scripts/update.ps1\')"';

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function ScoreSection({
  title,
  items,
  kind,
}: {
  title: string;
  items: WeightRecord[];
  kind: 'pos' | 'neg';
}) {
  if (items.length === 0) return null;
  const maxAbs = Math.max(...items.map((i) => Math.abs(i.weight)), 1);

  return (
    <div style="display:flex;flex-direction:column;gap:6px;">
      <h4 class="pp-list-heading">{title}</h4>
      {items.map((item) => {
        const pct = Math.max(6, Math.round((Math.abs(item.weight) / maxAbs) * 100));
        return (
          <div key={item.key} class="pp-score-item">
            <div class="pp-score-meta">
              <span class="pp-score-name" title={item.label || item.key}>
                {item.label || item.key}
              </span>
              <span class={`pp-score-num ${kind}`}>
                {item.weight > 0 ? `+${item.weight.toFixed(1)}` : item.weight.toFixed(1)}
              </span>
            </div>
            <div class="pp-bar-bg">
              <div class={`pp-bar-fill ${kind}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function App() {
  const version =
    typeof chrome !== 'undefined' && chrome.runtime?.getManifest
      ? chrome.runtime.getManifest().version
      : '1.0.0';

  const [localizerOn, setLocalizerOn] = useState(true);
  const [ramOptOn, setRamOptOn] = useState(true);
  const [adBlockOn, setAdBlockOn] = useState(true);
  const [tasteOnlyOn, setTasteOnlyOn] = useState(true);
  const [ownedPlaylists, setOwnedPlaylists] = useState<OwnedPlaylistSummary[]>([]);
  const [defaultPlaylistId, setDefaultPlaylistId] = useState<number | null>(null);
  const [eqSettings, setEqSettings] = useState<EqualizerSettings | null>(null);
  const [updateCache, setUpdateCache] = useState<UpdateCache | null>(null);
  const [memStats, setMemStats] = useState<MemoryStats | null>(null);
  const [stats, setStats] = useState<ListeningStatsSummary | null>(null);
  const [statsRange, setStatsRange] = useState<'week' | 'month'>('week');
  const [trimStatus, setTrimStatus] = useState<string | null>(null);
  const [resetStatus, setResetStatus] = useState<string | null>(null);
  const [showTopGuide, setShowTopGuide] = useState(false);
  const [showBottomGuide, setShowBottomGuide] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [scOpen, setScOpen] = useState<boolean | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('genres');
  const [dashboard, setDashboard] = useState<WaveDashboardData>({
    genresTop: [],
    genresBottom: [],
    artistsTop: [],
    artistsBottom: [],
    tagsTop: [],
    tagsBottom: [],
    mutedArtists: [],
    bannedTracks: [],
  });

  const refreshDashboard = async () => {
    try {
      const [res, st] = await Promise.all([
        chrome.runtime.sendMessage({ type: 'GET_WAVE_DASHBOARD' }) as Promise<WaveDashboardData | null>,
        chrome.runtime.sendMessage({ type: 'GET_LISTENING_STATS' }) as Promise<ListeningStatsSummary | null>,
      ]);
      if (res) setDashboard(res);
      if (st) setStats(st);
    } catch {
      // Active SC tab may not be open
    }
  };

  const refreshMemory = async () => {
    try {
      const stats = (await chrome.runtime.sendMessage({
        type: 'GET_SC_STATS',
      })) as MemoryStats | null;
      if (stats) setMemStats(stats);
    } catch {
      setMemStats(null);
    }
  };

  useEffect(() => {
    void (async () => {
      const vals = await getStorageValues();
      setLocalizerOn(vals.localizerEnabled);
      setRamOptOn(vals.ramOptimizationEnabled);
      setAdBlockOn(vals.adBlockEnabled);
      setTasteOnlyOn(vals.tasteOnlyMode);
      setDefaultPlaylistId(vals.defaultPlaylistId);
      setEqSettings(vals.equalizer);
      setUpdateCache(vals.updateCache);

      // Background update check (respects 6h cache)
      try {
        const upd = (await chrome.runtime.sendMessage({
          type: 'CHECK_UPDATE',
        })) as { ok?: boolean; cache?: UpdateCache } | null;
        if (upd?.cache) setUpdateCache(upd.cache);
      } catch {
        // Ignore
      }

      // Check whether any SoundCloud tab is currently open
      try {
        const tabs = await chrome.tabs.query({ url: 'https://soundcloud.com/*' });
        setScOpen(tabs.length > 0);
      } catch {
        setScOpen(false);
      }

      await Promise.all([refreshMemory(), refreshDashboard()]);
      try {
        const pls = (await chrome.runtime.sendMessage({
          type: 'GET_OWNED_PLAYLISTS',
        })) as OwnedPlaylistSummary[] | null;
        if (Array.isArray(pls)) setOwnedPlaylists(pls);
      } catch {
        // Not logged in or SC tab loading
      }
    })();
  }, []);

  const handleOpenSoundCloud = () => {
    chrome.tabs.create({ url: 'https://soundcloud.com/discover' }).catch(() => {});
    window.close();
  };

  const handleToggleLocalizer = async (next: boolean) => {
    setLocalizerOn(next);
    await setLocalizerEnabled(next);
  };

  const handleToggleRamOpt = async (next: boolean) => {
    setRamOptOn(next);
    await setRamOptimizationEnabled(next);
  };

  const handleToggleAdBlock = async (next: boolean) => {
    setAdBlockOn(next);
    await setAdBlockEnabled(next);
  };

  const handleToggleTasteOnly = async (next: boolean) => {
    setTasteOnlyOn(next);
    await setTasteOnlyMode(next);
  };

  const handleSelectDefaultPlaylist = async (rawId: string) => {
    const id = rawId ? Number(rawId) : null;
    const found = ownedPlaylists.find((p) => p.id === id);
    const title = found?.title ?? '';
    setDefaultPlaylistId(id);
    await setDefaultPlaylist(id, title);
  };

  const handleTrimNow = async () => {
    setTrimStatus('Чищу…');
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'TRIM_SC_NOW',
      })) as { ok?: boolean; trimmedBuffers?: number } | null;
      await refreshMemory();
      setTrimStatus(
        res?.trimmedBuffers && res.trimmedBuffers > 0
          ? `Очищено буферов: ${res.trimmedBuffers}`
          : 'Память проверена',
      );
    } catch {
      setTrimStatus('Откройте SoundCloud');
    }
    window.setTimeout(() => setTrimStatus(null), 2600);
  };

  const handleOpenSettings = () => {
    chrome.runtime.sendMessage({ type: 'OPEN_SC_SETTINGS' }).catch(() => {});
    window.close();
  };

  const openExtNow = async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'OPEN_EXTENSIONS_TAB' });
    } catch {
      try {
        await chrome.tabs.create({ url: 'chrome://extensions', active: true });
      } catch {
        // Ignore
      }
    }
  };

  const handlePerformUpdate = async () => {
    setShowTopGuide(true);
    await handleQuickUpdate();
  };

  const handleQuickUpdate = async () => {
    // Download 1-click ouWave-Updater.exe (fallback .zip), copy cmd as backup, and open chrome://extensions immediately
    await handleCopyUpdateCmd();
    try {
      await chrome.runtime.sendMessage({ type: 'PERFORM_UPDATE' });
    } catch {
      await openExtNow();
    }
  };

  const handleDownloadZip = () => {
    chrome.runtime.sendMessage({ type: 'PERFORM_UPDATE' }).catch(() => {});
  };

  const copyTextToClipboard = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  };

  const handleCopyUpdateCmd = async (): Promise<boolean> => {
    const ok = await copyTextToClipboard(WIN_UPDATE_CMD);
    if (ok) {
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2600);
    }
    return ok;
  };

  const handleUnmute = async (artistId: number) => {
    await chrome.runtime.sendMessage({ type: 'UNMUTE_ARTIST', artistId });
    await refreshDashboard();
  };

  const handleUnban = async (trackId: number) => {
    await chrome.runtime.sendMessage({ type: 'UNBAN_TRACK', trackId });
    await refreshDashboard();
  };

  const handleResetWave = async () => {
    setResetStatus('Сбрасываю…');
    await chrome.runtime.sendMessage({ type: 'RESET_WAVE' });
    await refreshDashboard();
    setResetStatus('Волна сброшена — вкусы сохранены');
    window.setTimeout(() => setResetStatus(null), 4000);
  };

  const showUpdateButton = Boolean(updateCache?.hasUpdate && updateCache.latestVersion);

  // Minimal view when SoundCloud is not open: logo + "Открыть SoundCloud" + "Обновить"
  if (scOpen === false) {
    return (
      <div class="pp-root" style="min-height:auto;padding:22px 18px;gap:12px;">
        <header class="pp-header" style="justify-content:center;margin-bottom:4px;">
          <div class="pp-brand">
            <img class="pp-logo" src="icons/icon-48.png" alt="ouWave" />
            <div>
              <h1 class="pp-title">ouWave</h1>
              <div class="pp-sub">Моя волна для SoundCloud</div>
            </div>
          </div>
        </header>
        <button type="button" class="pp-open-sc-btn" onClick={handleOpenSoundCloud}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
          <span>Открыть SoundCloud</span>
        </button>
        {showUpdateButton ? (
          <button
            type="button"
            class="pp-update-btn"
            onClick={() => void handleQuickUpdate()}
            title="Скачать ouWave-Updater.exe и открыть chrome://extensions"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
              <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            <span>
              {copiedCmd
                ? 'Открываю chrome://extensions…'
                : `Обновить до v${updateCache!.latestVersion} (.exe)`}
            </span>
          </button>
        ) : (
          <button
            type="button"
            class="pp-small-btn"
            style="width:100%;height:36px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;"
            onClick={() => void openExtNow()}
            title="Открыть chrome://extensions"
          >
            <span>Открыть расширения</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div class="pp-root">
      {/* Accent Update Button at very top (only shown when newer release exists) */}
      {showUpdateButton && (
        <button type="button" class="pp-update-btn" onClick={() => void handlePerformUpdate()}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
            <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          </svg>
          <span>
            {copiedCmd
              ? 'Скопировано! Вставьте в cmd'
              : `Обновить до v${updateCache!.latestVersion}`}
          </span>
        </button>
      )}

      {showTopGuide && (
        <section class="pp-card pp-update-card">
          <div class="pp-row" style="gap:6px;">
            <span class="pp-label" style="font-size:12px;">Обновление одной командой</span>
            <button
              type="button"
              class="pp-small-btn"
              style="height:22px;font-size:10.5px;"
              onClick={() => setShowTopGuide(false)}
            >
              Скрыть
            </button>
          </div>
          <div class="pp-cmd-box">
            <input
              type="text"
              class="pp-cmd-input"
              readOnly
              value={WIN_UPDATE_CMD}
              onFocus={(e) => (e.target as HTMLInputElement).select()}
            />
            <button type="button" class="pp-small-btn pp-copy-btn" onClick={() => void handleCopyUpdateCmd()}>
              {copiedCmd ? 'Скопировано!' : 'Копировать'}
            </button>
          </div>
          <ol class="pp-steps">
            <li>Нажмите <b>«Копировать»</b> выше</li>
            <li>Откройте консоль (<b>Win+R → cmd</b>), вставьте и Enter</li>
            <li>В <code>chrome://extensions</code> нажмите <b>↻</b> на <b>ouWave</b></li>
          </ol>
          <button type="button" class="pp-small-btn" onClick={handleDownloadZip}>
            Скачать ouWave-Updater.exe (.exe / .zip)
          </button>
        </section>
      )}

      {/* Header with purple logo */}
      <header class="pp-header">
        <div class="pp-brand">
          <img class="pp-logo" src="icons/icon-48.png" alt="ouWave" />
          <div>
            <h1 class="pp-title">ouWave</h1>
            <div class="pp-sub">Моя волна для SoundCloud</div>
          </div>
        </div>
      </header>

      {/* Quick toggles */}
      <section class="pp-card">
        <div class="pp-row">
          <div class="pp-row-text">
            <span class="pp-label">Русификатор интерфейса SoundCloud</span>
            <span class="pp-hint">Переводит UI без затрагивания треков и ников</span>
          </div>
          <label class="pp-switch">
            <input
              type="checkbox"
              checked={localizerOn}
              onChange={(e) => void handleToggleLocalizer((e.target as HTMLInputElement).checked)}
            />
            <span class="pp-switch-track" />
          </label>
        </div>

        <div class="pp-row" style="padding-top:6px;border-top:1px solid var(--border);">
          <div class="pp-row-text">
            <span class="pp-label">Только рекомендации (без лайков SC)</span>
            <span class="pp-hint">👍 / 👎, дослушивания и повторы обучают волну локально, без лайков в аккаунте</span>
          </div>
          <label class="pp-switch">
            <input
              type="checkbox"
              checked={tasteOnlyOn}
              onChange={(e) => void handleToggleTasteOnly((e.target as HTMLInputElement).checked)}
            />
            <span class="pp-switch-track" />
          </label>
        </div>

        <div class="pp-row" style="padding-top:6px;border-top:1px solid var(--border);">
          <div class="pp-row-text">
            <span class="pp-label">Блокировка рекламы и промо SC</span>
            <span class="pp-hint">Скрывает баннеры, Pro-промо и рекламные посты</span>
          </div>
          <label class="pp-switch">
            <input
              type="checkbox"
              checked={adBlockOn}
              onChange={(e) => void handleToggleAdBlock((e.target as HTMLInputElement).checked)}
            />
            <span class="pp-switch-track" />
          </label>
        </div>

        <div class="pp-row" style="padding-top:6px;border-top:1px solid var(--border);">
          <div class="pp-row-text">
            <span class="pp-label">Режим оптимизации ОЗУ</span>
            <span class="pp-hint">Триммер буфера и content-visibility ленты</span>
          </div>
          <label class="pp-switch">
            <input
              type="checkbox"
              checked={ramOptOn}
              onChange={(e) => void handleToggleRamOpt((e.target as HTMLInputElement).checked)}
            />
            <span class="pp-switch-track" />
          </label>
        </div>

        <div class="pp-mem-row">
          <span class="pp-mem-val">
            {trimStatus ? (
              <strong style="color:var(--purple-1)">{trimStatus}</strong>
            ) : memStats?.available ? (
              <>
                JS-память SC: <strong>{formatMb(memStats.usedJSHeapSize)}</strong>
              </>
            ) : (
              'JS-память SC: Недоступно'
            )}
          </span>
          <button type="button" class="pp-small-btn" onClick={() => void handleTrimNow()}>
            Почистить сейчас
          </button>
        </div>
      </section>

      {/* Equalizer status card */}
      <section class="pp-card">
        <div class="pp-row">
          <div class="pp-row-text">
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="pp-label">Эквалайзер</span>
              <span class={`pp-badge-eq ${eqSettings?.enabled ? 'on' : ''}`}>
                {eqSettings?.enabled ? 'Вкл' : 'Выкл'}
              </span>
            </div>
            <span class="pp-hint">
              Пресет: {eqSettings ? getPresetName(eqSettings) : 'По умолчанию (Flat)'}
            </span>
          </div>
          <button type="button" class="pp-small-btn sc" onClick={handleOpenSettings}>
            Открыть в настройках SC
          </button>
        </div>
      </section>

      {/* Default 1-click playlist selector */}
      <section class="pp-card">
        <div class="pp-row" style="flex-direction:column;align-items:stretch;gap:6px;">
          <div class="pp-row-text">
            <span class="pp-label">Плейлист для сохранения в 1 клик</span>
            <span class="pp-hint">
              Кнопка «Добавить в плейлист» в «Моей волне» сохраняет сюда
            </span>
          </div>
          <select
            value={defaultPlaylistId ?? ''}
            onChange={(e) =>
              void handleSelectDefaultPlaylist((e.target as HTMLSelectElement).value)
            }
            style="width:100%;height:30px;padding:0 8px;border-radius:6px;background:var(--surface-2);color:var(--text);border:1px solid var(--border);font-family:inherit;font-size:12px;outline:none;cursor:pointer;"
          >
            <option value="">
              {ownedPlaylists.length === 0
                ? 'Плейлисты не найдены (войдите в SC)'
                : '— Не выбран —'}
            </option>
            {ownedPlaylists.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.trackCount})
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Tabs: Genres | Artists | Mute */}
      <section class="pp-card">
        <div class="pp-tabs">
          <button
            type="button"
            class={`pp-tab ${activeTab === 'genres' ? 'active' : ''}`}
            onClick={() => setActiveTab('genres')}
          >
            Жанры
          </button>
          <button
            type="button"
            class={`pp-tab ${activeTab === 'artists' ? 'active' : ''}`}
            onClick={() => setActiveTab('artists')}
          >
            Артисты
          </button>
          <button
            type="button"
            class={`pp-tab ${activeTab === 'tags' ? 'active' : ''}`}
            onClick={() => setActiveTab('tags')}
          >
            Теги
          </button>
          <button
            type="button"
            class={`pp-tab ${activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => setActiveTab('stats')}
          >
            Стат.
          </button>
          <button
            type="button"
            class={`pp-tab ${activeTab === 'mute' ? 'active' : ''}`}
            onClick={() => setActiveTab('mute')}
          >
            Мьют
          </button>
        </div>

        <div class="pp-list-wrap">
          {activeTab === 'genres' && (
            <>
              <ScoreSection title="Топ-10 жанров" items={dashboard.genresTop} kind="pos" />
              <ScoreSection title="Антитоп-10 жанров" items={dashboard.genresBottom} kind="neg" />
              {dashboard.genresTop.length === 0 && dashboard.genresBottom.length === 0 && (
                <div class="pp-empty">Пока нет данных. Послушайте несколько треков в «Моей волне».</div>
              )}
            </>
          )}

          {activeTab === 'artists' && (
            <>
              <ScoreSection title="Топ-10 артистов" items={dashboard.artistsTop} kind="pos" />
              <ScoreSection title="Антитоп-10 артистов" items={dashboard.artistsBottom} kind="neg" />
              {dashboard.artistsTop.length === 0 && dashboard.artistsBottom.length === 0 && (
                <div class="pp-empty">Пока нет оценок артистов. Ставьте лайки или пропускайте треки.</div>
              )}
            </>
          )}

          {activeTab === 'tags' && (
            <>
              <ScoreSection
                title="Топ-10 тегов"
                items={dashboard.tagsTop.map((t) => ({ ...t, label: `#${t.label || t.key}` }))}
                kind="pos"
              />
              <ScoreSection
                title="Антитоп-10 тегов"
                items={dashboard.tagsBottom.map((t) => ({ ...t, label: `#${t.label || t.key}` }))}
                kind="neg"
              />
              {dashboard.tagsTop.length === 0 && dashboard.tagsBottom.length === 0 && (
                <div class="pp-empty">Пока нет тегов. Послушайте несколько треков на SoundCloud.</div>
              )}
            </>
          )}

          {activeTab === 'stats' && (() => {
            const p = stats ? stats[statsRange] : null;
            const maxH = p ? Math.max(...p.hourlySeconds, 1) : 1;
            return (
              <div style="display:flex;flex-direction:column;gap:8px;">
                <div class="pp-stats-pills">
                  <button
                    type="button"
                    class={`pp-small-btn ${statsRange === 'week' ? 'sc' : ''}`}
                    onClick={() => setStatsRange('week')}
                  >
                    Неделя
                  </button>
                  <button
                    type="button"
                    class={`pp-small-btn ${statsRange === 'month' ? 'sc' : ''}`}
                    onClick={() => setStatsRange('month')}
                  >
                    Месяц
                  </button>
                </div>

                {!p || p.trackCount === 0 ? (
                  <div class="pp-empty">Пока нет статистики за этот период.</div>
                ) : (
                  <>
                    <div class="pp-stats-grid">
                      <div class="pp-stat-box">
                        <div class="pp-stat-val">{fmtDurationRu(p.totalSeconds)}</div>
                        <div class="pp-stat-lbl">Время</div>
                      </div>
                      <div class="pp-stat-box">
                        <div class="pp-stat-val">{p.trackCount}</div>
                        <div class="pp-stat-lbl">Треков</div>
                      </div>
                      <div class="pp-stat-box">
                        <div class="pp-stat-val">
                          {p.favoriteHour !== null
                            ? `${String(p.favoriteHour).padStart(2, '0')}:00`
                            : '—'}
                        </div>
                        <div class="pp-stat-lbl">Пик час</div>
                      </div>
                    </div>

                    <div>
                      <h4 class="pp-list-heading">Активность по часам</h4>
                      <div class="pp-hours-chart">
                        {p.hourlySeconds.map((sec, h) => {
                          const pct = Math.max(4, Math.round((sec / maxH) * 100));
                          return (
                            <div
                              key={h}
                              class={`pp-hour-bar ${h === p.favoriteHour && sec > 0 ? 'peak' : ''}`}
                              style={{ height: `${sec > 0 ? pct : 4}%` }}
                              title={`${String(h).padStart(2, '0')}:00 — ${fmtDurationRu(sec)}`}
                            />
                          );
                        })}
                      </div>
                      <div class="pp-hours-axis">
                        <span>00</span>
                        <span>06</span>
                        <span>12</span>
                        <span>18</span>
                        <span>23</span>
                      </div>
                    </div>

                    {p.topGenres.length > 0 && (
                      <div style="display:flex;flex-direction:column;gap:4px;">
                        <h4 class="pp-list-heading">Топ жанров по времени</h4>
                        {p.topGenres.map((g) => (
                          <div key={g.label} class="pp-score-meta">
                            <span class="pp-score-name">{g.label}</span>
                            <span class="pp-hint">{fmtDurationRu(g.seconds)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {p.topArtists.length > 0 && (
                      <div style="display:flex;flex-direction:column;gap:4px;">
                        <h4 class="pp-list-heading">Топ артистов по времени</h4>
                        {p.topArtists.map((a) => (
                          <div key={a.label} class="pp-score-meta">
                            <span class="pp-score-name">{a.label}</span>
                            <span class="pp-hint">{fmtDurationRu(a.seconds)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          {activeTab === 'mute' && (
            <>
              {dashboard.mutedArtists.length > 0 && (
                <div style="display:flex;flex-direction:column;gap:5px;">
                  <h4 class="pp-list-heading">Замьюченные артисты</h4>
                  {dashboard.mutedArtists.map((a) => (
                    <div key={a.artistId} class="pp-mute-item">
                      <span class="pp-score-name" title={a.name}>
                        {a.name} ({a.dislikes} дизл.)
                      </span>
                      <button
                        type="button"
                        class="pp-small-btn"
                        onClick={() => void handleUnmute(a.artistId)}
                      >
                        Вернуть
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {dashboard.bannedTracks.length > 0 && (
                <div style="display:flex;flex-direction:column;gap:5px;">
                  <h4 class="pp-list-heading">Забаненные треки</h4>
                  {dashboard.bannedTracks.map((t) => (
                    <div key={t.trackId} class="pp-mute-item">
                      <span class="pp-score-name" title={`${t.artist} — ${t.title}`}>
                        {t.artist ? `${t.artist} — ${t.title}` : t.title}
                      </span>
                      <button
                        type="button"
                        class="pp-small-btn"
                        onClick={() => void handleUnban(t.trackId)}
                      >
                        Вернуть
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {dashboard.mutedArtists.length === 0 && dashboard.bannedTracks.length === 0 && (
                <div class="pp-empty">Список мьюта пуст.</div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Footer: One-click reset + version */}
      <footer class="pp-footer">
        <button type="button" class="pp-reset-btn" onClick={() => void handleResetWave()}>
          Сбросить волну
        </button>
        {resetStatus && <div class="pp-reset-status">{resetStatus}</div>}

        <div class="pp-version-row">
          <span>
            v{version}
            {!showUpdateButton && (
              <span style="color:#4ade80;margin-left:5px;">· Актуальная</span>
            )}
          </span>
          <button
            type="button"
            class="pp-link-btn"
            onClick={() => setShowBottomGuide((v) => !v)}
          >
            {showBottomGuide ? 'Скрыть' : 'Команда обновления'}
          </button>
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>

        {showBottomGuide && (
          <section class="pp-card pp-update-card">
            <div class="pp-row" style="gap:6px;">
              <span class="pp-label" style="font-size:12px;">Обновление одной командой</span>
            </div>
            <div class="pp-cmd-box">
              <input
                type="text"
                class="pp-cmd-input"
                readOnly
                value={WIN_UPDATE_CMD}
                onFocus={(e) => (e.target as HTMLInputElement).select()}
              />
              <button type="button" class="pp-small-btn pp-copy-btn" onClick={() => void handleCopyUpdateCmd()}>
                {copiedCmd ? 'Скопировано!' : 'Копировать'}
              </button>
            </div>
            <ol class="pp-steps">
              <li>Нажмите <b>«Копировать»</b> выше</li>
              <li>Откройте консоль (<b>Win+R → cmd</b>), вставьте и Enter</li>
              <li>В <code>chrome://extensions</code> нажмите <b>↻</b> на <b>ouWave</b></li>
            </ol>
            <button type="button" class="pp-small-btn" onClick={handleDownloadZip}>
              Или скачать .zip вручную
            </button>
          </section>
        )}
      </footer>
    </div>
  );
}
