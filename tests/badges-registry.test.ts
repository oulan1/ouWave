import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BADGE_REGISTRY,
  renderBadgeSvg,
  sanitizeBadgeRegistry,
} from '../src/shared/badges-registry';
import type { BadgeIconKind } from '../src/shared/types';

describe('badges-registry', () => {
  it('falls back to default registry when raw payload is invalid', () => {
    const res = sanitizeBadgeRegistry(null);
    expect(res.neketke.icon).toBe('hammer');
    expect(res['animej-top'].icon).toBe('cloud');
  });

  it('accepts valid custom entries and rejects unsafe slugs, icons, and colors', () => {
    const res = sanitizeBadgeRegistry({
      badges: {
        'cool-fan': {
          icon: 'crown',
          badgeColor: ['#FBBF24', '#F59E0B', '#B45309'],
          nameColor: '#fde68a',
          nameHoverColor: '#fef3c7',
          tooltip: 'Легенда ouWave',
          tooltipBg: '#271a04',
          tooltipBorder: 'rgba(245, 158, 11, 0.8)',
          tooltipText: '#fef3c7',
        },
        'BAD SLUG!': {
          icon: 'star',
          tooltip: 'should be skipped',
        },
        unsafe: {
          icon: 'script' as BadgeIconKind,
          badgeColor: ['javascript:alert(1)', 'red', 'url(evil)'],
          nameColor: 'expression(alert(1))',
          tooltip: 'Safe tooltip fallback',
        },
      },
    });

    expect(res['cool-fan']).toBeDefined();
    expect(res['cool-fan'].icon).toBe('crown');
    expect(res['cool-fan'].nameColor).toBe('#fde68a');
    expect(res['BAD SLUG!']).toBeUndefined();
    expect(res['bad slug!']).toBeUndefined();

    // Unsafe icon falls back to 'cloud'; unsafe colors fall back safely
    expect(res.unsafe.icon).toBe('cloud');
    expect(res.unsafe.badgeColor).toEqual(['#A855F7', '#8B5CF6', '#6D28D9']);
    expect(res.unsafe.nameColor).toBe('#A855F7');
    expect(res.unsafe.tooltip).toBe('Safe tooltip fallback');
    // Defaults stay intact
    expect(res.neketke).toEqual(DEFAULT_BADGE_REGISTRY.neketke);
  });

  it('renders valid SVG markup for all 6 built-in icon kinds', () => {
    const icons: BadgeIconKind[] = ['hammer', 'cloud', 'star', 'heart', 'crown', 'bolt'];
    for (const icon of icons) {
      const svg = renderBadgeSvg(
        {
          ...DEFAULT_BADGE_REGISTRY['animej-top'],
          icon,
        },
        `grad-${icon}`,
      );
      expect(svg.startsWith('<svg ')).toBe(true);
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(svg).toContain(`id="grad-${icon}"`);
      expect(svg).toContain(`url(#grad-${icon})`);
    }
  });
});
