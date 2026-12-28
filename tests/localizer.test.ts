import { describe, expect, it } from 'vitest';
import { translateDynamicString } from '../src/content/i18n/pluralize';
import { SoundCloudLocalizer } from '../src/content/i18n/localizer';

describe('localizer and pluralization', () => {
  it('pluralizes relative dates and counters accurately in Russian', () => {
    expect(translateDynamicString('1 month ago')).toBe('1 месяц назад');
    expect(translateDynamicString('2 months ago')).toBe('2 месяца назад');
    expect(translateDynamicString('5 months ago')).toBe('5 месяцев назад');
    expect(translateDynamicString('1 play')).toBe('1 прослушивание');
    expect(translateDynamicString('2 plays')).toBe('2 прослушивания');
    expect(translateDynamicString('5 plays')).toBe('5 прослушиваний');
    expect(translateDynamicString('just now')).toBe('только что');
  });

  it('translates UI, protects UGC, and restores exact originals on disable', () => {
    document.body.innerHTML = `
      <header>
        <a id="nav-home">Home</a>
        <a id="nav-feed">Feed</a>
        <button id="btn-like" title="Like">Like</button>
        <span id="time">2 months ago</span>
      </header>
      <div class="playableTile__mainHeading"><span id="ugc-title">Like</span></div>
      <div class="commentItem__body"><span id="ugc-comment">Home</span></div>
    `;

    const loc = new SoundCloudLocalizer();
    loc.setEnabled(true);

    expect(document.getElementById('nav-home')?.textContent).toBe('Главная');
    expect(document.getElementById('nav-feed')?.textContent).toBe('Лента');
    expect(document.getElementById('btn-like')?.textContent).toBe('Лайк');
    expect(document.getElementById('btn-like')?.getAttribute('title')).toBe('Лайк');
    expect(document.getElementById('time')?.textContent).toBe('2 месяца назад');

    // UGC must NEVER be translated
    expect(document.getElementById('ugc-title')?.textContent).toBe('Like');
    expect(document.getElementById('ugc-comment')?.textContent).toBe('Home');

    // Disable must restore original strings instantaneously
    loc.setEnabled(false);
    expect(document.getElementById('nav-home')?.textContent).toBe('Home');
    expect(document.getElementById('nav-feed')?.textContent).toBe('Feed');
    expect(document.getElementById('btn-like')?.textContent).toBe('Like');
    expect(document.getElementById('btn-like')?.getAttribute('title')).toBe('Like');
    expect(document.getElementById('time')?.textContent).toBe('2 months ago');
  });
});
