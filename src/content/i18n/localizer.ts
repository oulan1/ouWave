import { UI_DICTIONARY, UI_DICTIONARY_LOWER } from './dictionary';
import { translateDynamicString } from './pluralize';

/**
 * Strictly excludes user-generated content (track titles, artist usernames, comments,
 * descriptions, playlist titles, tags) AND ouWave's own Shadow DOM widgets.
 */
const UGC_EXCLUSION_SELECTOR = [
  '#ouwave-wave-host',
  '#ouwave-eq-host',
  '#ouwave-karaoke-host',
  'section[aria-label="Track header"] h1',
  '[data-ouwave-ugc]',
  '.playableTile__mainHeading',
  '.playableTile__usernameHeading',
  '.soundTitle__username',
  '.soundTitle__title',
  '.soundTitle__usernameText',
  '.soundTitle__titleContainer',
  '.commentItem__body',
  '.commentItem__username',
  '.commentItem__usernameLink',
  '.truncatedAudioInfo',
  '.truncatedUserDescription',
  '.soundBadge__title',
  '.soundBadge__username',
  '.playbackSoundBadge__title',
  '.playbackSoundBadge__titleLink',
  '.playbackSoundBadge__lightLink',
  '.trackItem__trackTitle',
  '.trackItem__username',
  '.userInfoBar__username',
  '.profileHeaderInfo__userName',
  '.profileHeaderInfo__additional',
  '.userBadge__title',
  '.sc-tagContent',
  '.queueItemView__title',
  '.queueItemView__username',
  '.chartTrack__title',
  '.chartTrack__username',
  '.headerSearch__resultTitle',
  '[contenteditable="true"]',
  'input',
  'textarea',
  'select',
  'code',
  'pre',
  'script',
  'style',
  'noscript',
  'svg',
].join(', ');

const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'] as const;

export function lookupUiTranslation(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 260) return null;

  const exact = UI_DICTIONARY[trimmed];
  if (exact) return exact;

  const dynamic = translateDynamicString(trimmed);
  if (dynamic) return dynamic;

  // Case-insensitive fallback only for short unambiguous UI strings
  if (trimmed.length <= 42) {
    const lower = UI_DICTIONARY_LOWER.get(trimmed.toLowerCase());
    if (lower) return lower;
  }

  return null;
}

function preserveWhitespace(original: string, translated: string): string {
  const leading = original.match(/^\s*/)?.[0] ?? '';
  const trailing = original.match(/\s*$/)?.[0] ?? '';
  return `${leading}${translated}${trailing}`;
}

export class SoundCloudLocalizer {
  private enabled = false;
  private observer: MutationObserver | null = null;
  private observedShadowRoots = new WeakSet<ShadowRoot>();
  private isFlushing = false;

  // Original text backups stored in WeakMap for instant lossless restore
  private originalTexts = new WeakMap<Text, string>();
  private originalAttrs = new WeakMap<Element, Map<string, string>>();

  // WeakRef registries so we can restore everything cleanly without retaining detached DOM
  private trackedTextRefs = new Set<WeakRef<Text>>();
  private trackedAttrRefs = new Set<WeakRef<Element>>();

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.enable();
    } else {
      this.disable();
    }
  }

  private isExcluded(node: Node): boolean {
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
    if (!el) return true;
    // Allow unambiguous UI dictionary options (e.g., months/gender) inside settings selects
    if (el.tagName === 'OPTION') {
      const text = node.nodeValue?.trim() ?? '';
      return !UI_DICTIONARY[text];
    }
    return Boolean(el.closest(UGC_EXCLUSION_SELECTOR));
  }

  private translateTextNode(node: Text): void {
    const currentVal = node.nodeValue;
    if (!currentVal || !currentVal.trim()) return;
    if (this.isExcluded(node)) return;

    const translated = lookupUiTranslation(currentVal);
    if (!translated) return;

    const nextVal = preserveWhitespace(currentVal, translated);
    if (nextVal === currentVal) return;

    if (!this.originalTexts.has(node)) {
      this.originalTexts.set(node, currentVal);
      this.trackedTextRefs.add(new WeakRef(node));
    }
    node.nodeValue = nextVal;
  }

  private translateElementAttrs(el: Element): void {
    if (el.closest('#ouwave-wave-host, #ouwave-eq-host, [data-ouwave-ugc]')) return;
    for (const attr of TRANSLATABLE_ATTRS) {
      // Allow placeholder on inputs/textareas, skip value/content UGC
      if (attr !== 'placeholder' && el.closest('.commentItem__body, .truncatedAudioInfo')) continue;
      const val = el.getAttribute(attr);
      if (!val) continue;
      const translated = lookupUiTranslation(val);
      if (!translated || translated === val) continue;

      let map = this.originalAttrs.get(el);
      if (!map) {
        map = new Map<string, string>();
        this.originalAttrs.set(el, map);
        this.trackedAttrRefs.add(new WeakRef(el));
      }
      if (!map.has(attr)) {
        map.set(attr, val);
      }
      el.setAttribute(attr, translated);
    }
  }

  private processSubtree(root: Node): void {
    if (!this.enabled) return;
    if (root.nodeType === Node.TEXT_NODE) {
      this.translateTextNode(root as Text);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;

    if (root.nodeType === Node.ELEMENT_NODE) {
      const el = root as Element;
      if (el.id === 'ouwave-wave-host' || el.id === 'ouwave-eq-host' || el.id === 'ouwave-karaoke-host') return;
      this.translateElementAttrs(el);
      if (el.shadowRoot) this.attachShadowObserver(el.shadowRoot);
    }

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    );
    let current = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.TEXT_NODE) {
        this.translateTextNode(current as Text);
      } else if (current.nodeType === Node.ELEMENT_NODE) {
        const el = current as Element;
        if (el.id !== 'ouwave-wave-host' && el.id !== 'ouwave-eq-host' && el.id !== 'ouwave-karaoke-host') {
          this.translateElementAttrs(el);
          if (el.shadowRoot) this.attachShadowObserver(el.shadowRoot);
        }
      }
      current = walker.nextNode();
    }
  }

  private attachShadowObserver(sr: ShadowRoot): void {
    if (this.observedShadowRoots.has(sr) || !this.observer) return;
    this.observedShadowRoots.add(sr);
    this.observer.observe(sr, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    });
    this.processSubtree(sr);
  }

  private enable(): void {
    const root = document.documentElement ?? document.body;
    if (root) {
      this.processSubtree(root);
    }

    // Translate synchronously inside MutationObserver BEFORE the browser paints the frame (zero English flash!)
    this.observer = new MutationObserver((mutations) => {
      if (!this.enabled || this.isFlushing) return;
      this.isFlushing = true;
      try {
        for (const m of mutations) {
          if (m.type === 'childList') {
            for (let i = 0; i < m.addedNodes.length; i += 1) {
              this.processSubtree(m.addedNodes[i]);
            }
          } else if (m.type === 'characterData') {
            this.translateTextNode(m.target as Text);
          } else if (m.type === 'attributes' && m.target instanceof Element) {
            this.translateElementAttrs(m.target);
          }
        }
      } finally {
        this.isFlushing = false;
      }
    });

    if (root) {
      this.observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...TRANSLATABLE_ATTRS],
      });
    }
  }

  private disable(): void {
    this.observer?.disconnect();
    this.observer = null;

    // Instant lossless restoration from WeakMaps
    for (const ref of this.trackedTextRefs) {
      const node = ref.deref();
      if (!node) continue;
      const orig = this.originalTexts.get(node);
      if (orig !== undefined) {
        node.nodeValue = orig;
      }
    }
    this.trackedTextRefs.clear();

    for (const ref of this.trackedAttrRefs) {
      const el = ref.deref();
      if (!el) continue;
      const map = this.originalAttrs.get(el);
      if (!map) continue;
      for (const [attr, val] of map.entries()) {
        el.setAttribute(attr, val);
      }
    }
    this.trackedAttrRefs.clear();
  }
}
