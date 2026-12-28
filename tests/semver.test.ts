import { describe, expect, it } from 'vitest';
import { compareSemver, isNewerVersion } from '../src/shared/semver';

describe('semver comparison', () => {
  it('compares versions accurately including multi-digit segments and v prefix', () => {
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
    expect(isNewerVersion('1.0.1', '1.0.0')).toBe(true);
    expect(compareSemver('1.10.0', '1.2.0')).toBe(1);
    expect(isNewerVersion('v1.10.0', '1.2.0')).toBe(true);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('0.9.9', '1.0.0')).toBe(false);
  });
});
