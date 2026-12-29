import { describe, expect, it } from 'vitest';
import { translateDynamicString } from '../src/content/i18n/pluralize';
import { SoundCloudLocalizer } from '../src/content/i18n/localizer';
import { isUnavailableTrackRow } from '../src/content/hide-unavailable';

describe('localizer and pluralization', () => {
  it('pluralizes relative dates and counters accurately in Russian', () => {
    expect(translateDynamicString('1 month ago')).toBe('1 месяц назад');
    expect(translateDynamicString('2 months ago')).toBe('2 месяца назад');
    expect(translateDynamicString('5 months ago')).toBe('5 месяцев назад');
    expect(translateDynamicString('1 play')).toBe('1 прослушивание');
    expect(translateDynamicString('2 plays')).toBe('2 прослушивания');
    expect(translateDynamicString('5 plays')).toBe('5 прослушиваний');
    expect(translateDynamicString('just now')).toBe('только что');
    expect(translateDynamicString('0% of uploads used')).toBe('0% лимита загрузок использовано');
    expect(translateDynamicString('neketke@example.com (Primary)')).toBe(
      'neketke@example.com (Основной)',
    );
    expect(translateDynamicString('Not available in Russian Federation')).toBe(
      'Недоступно в России',
    );
    expect(translateDynamicString('Not available in Belarus')).toBe('Недоступно в Беларуси');
    expect(translateDynamicString('Not available in Wakanda')).toBe('Недоступно в Wakanda');
  });

  it('detects unavailable playlist rows without matching song titles', () => {
    document.body.innerHTML = `
      <li id="r1" class="trackList__item">
        <a class="trackItem__trackTitle">Regular Song</a>
        <span class="trackItem__additional">Not available in Russian Federation</span>
      </li>
      <li id="r2" class="trackList__item">
        <a class="trackItem__trackTitle">Not available in Paris</a>
      </li>
      <li id="r3" class="trackList__item m-disabled">
        <a class="trackItem__trackTitle">Blocked Track</a>
      </li>
    `;
    expect(isUnavailableTrackRow(document.getElementById('r1')!)).toBe(true);
    expect(isUnavailableTrackRow(document.getElementById('r2')!)).toBe(false);
    expect(isUnavailableTrackRow(document.getElementById('r3')!)).toBe(true);
  });

  it('translates Artist Studio, More menu, and Settings strings including select options', () => {
    document.body.innerHTML = `
      <div>
        <span id="studio">Artist Studio</span>
        <span id="about">About us</span>
        <span id="sec">Security</span>
        <span id="theme">Change theme</span>
        <span id="revoke">Revoke access</span>
        <div id="footer-lang">Language: <a id="footer-lang-val">English (US)</a></div>
        <div id="footer-lang-single">Language: English (US)</div>
        <select><option id="opt-month">September</option><option id="opt-custom">UserTrackName</option></select>
      </div>
    `;
    const loc = new SoundCloudLocalizer();
    loc.setEnabled(true);
    expect(document.getElementById('studio')?.textContent).toBe('Студия артиста');
    expect(document.getElementById('about')?.textContent).toBe('О нас');
    expect(document.getElementById('sec')?.textContent).toBe('Безопасность');
    expect(document.getElementById('theme')?.textContent).toBe('Сменить тему');
    expect(document.getElementById('revoke')?.textContent).toBe('Отозвать доступ');
    expect(document.getElementById('footer-lang')?.textContent).toBe('Язык: Русский');
    expect(document.getElementById('footer-lang-single')?.textContent).toBe('Язык: Русский');
    expect(document.getElementById('opt-month')?.textContent).toBe('Сентябрь');
    expect(document.getElementById('opt-custom')?.textContent).toBe('UserTrackName');
    loc.setEnabled(false);
    expect(document.getElementById('footer-lang')?.textContent).toBe('Language: English (US)');
    expect(document.getElementById('footer-lang-single')?.textContent).toBe('Language: English (US)');
    expect(document.getElementById('opt-month')?.textContent).toBe('September');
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
