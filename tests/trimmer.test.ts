import { describe, expect, it } from 'vitest';
import { computeTrimRange } from '../src/main-world/source-buffer-trimmer';

describe('SourceBuffer trimmer', () => {
  it('does not touch buffer when currentTime <= 90', () => {
    expect(computeTrimRange(0)).toBeNull();
    expect(computeTrimRange(45)).toBeNull();
    expect(computeTrimRange(90)).toBeNull();
  });

  it('computes [0, currentTime - 60] when currentTime > 90', () => {
    expect(computeTrimRange(91)).toEqual([0, 31]);
    expect(computeTrimRange(150)).toEqual([0, 90]);
    expect(computeTrimRange(120, 10)).toEqual([0, 60]);
    expect(computeTrimRange(120, 80)).toBeNull();
  });
});
