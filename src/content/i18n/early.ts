import { STORAGE_KEYS } from '../../shared/types';
import { SoundCloudLocalizer } from './localizer';

/**
 * Early document_start localizer (ISOLATED world) so SoundCloud UI nodes are translated
 * synchronously in MutationObserver before first paint — zero English flash!
 */
const localizer = new SoundCloudLocalizer();
// Optimistically enable immediately (default is true); disable instantly if user turned it off
localizer.setEnabled(true);

chrome.storage.local.get(STORAGE_KEYS.localizerEnabled, (res) => {
  if (res[STORAGE_KEYS.localizerEnabled] === false) {
    localizer.setEnabled(false);
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.localizerEnabled]) {
    localizer.setEnabled(Boolean(changes[STORAGE_KEYS.localizerEnabled].newValue));
  }
});
