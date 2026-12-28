import { describe, expect, it } from 'vitest';
import {
  findActiveLyricIndex,
  parseLyricsContent,
  parseTrackQuery,
} from '../src/shared/lyrics';

describe('LRCLIB lyrics parser & karaoke sync', () => {
  it('cleans SoundCloud titles and extracts artist/title from reupload format', () => {
    expect(parseTrackQuery('Benedixhion - Toxin (Official Audio)', 'Dranceth')).toMatchObject({
      artist: 'Benedixhion',
      title: 'Toxin',
    });
    expect(parseTrackQuery('Track Name [feat. Someone]', 'ArtistA')).toMatchObject({
      artist: 'ArtistA',
      title: 'Track Name',
    });
  });

  it('parses line-synced LRC and finds the active line index', () => {
    const parsed = parseLyricsContent('[00:05.00] First line\n[00:12.50] Second line\n[00:20.00] Third');
    expect(parsed?.mode).toBe('line');
    expect(parsed?.lines).toHaveLength(3);
    expect(findActiveLyricIndex(parsed, 2)).toEqual({ lineIndex: -1, wordIndex: -1 });
    expect(findActiveLyricIndex(parsed, 6)).toEqual({ lineIndex: 0, wordIndex: -1 });
    expect(findActiveLyricIndex(parsed, 13)).toEqual({ lineIndex: 1, wordIndex: -1 });
    expect(findActiveLyricIndex(parsed, 25)).toEqual({ lineIndex: 2, wordIndex: -1 });
  });

  it('parses word-synced enhanced LRC and locates the active word', () => {
    const parsed = parseLyricsContent(
      '[00:10.00] <00:10.00>Hello <00:10.80>bright <00:11.50>world\n[00:14.00] <00:14.00>Next <00:14.50>line',
    );
    expect(parsed?.mode).toBe('word');
    expect(findActiveLyricIndex(parsed, 10.1)).toEqual({ lineIndex: 0, wordIndex: 0 });
    expect(findActiveLyricIndex(parsed, 11.0)).toEqual({ lineIndex: 0, wordIndex: 1 });
    expect(findActiveLyricIndex(parsed, 12.0)).toEqual({ lineIndex: 0, wordIndex: 2 });
    expect(findActiveLyricIndex(parsed, 14.6)).toEqual({ lineIndex: 1, wordIndex: 1 });
  });

  it('parses LRCLIB YAML lyricsfile with word-by-word sync and preserves hyphen spacing', () => {
    const yaml = [
      "version: '1.0'",
      'lines:',
      '- text: I am alive',
      '  start_ms: 3640',
      '  end_ms: 4342',
      '  words:',
      "  - text: 'I '",
      '    start_ms: 3640',
      "  - text: 'am '",
      '    start_ms: 3784',
      '  - text: alive',
      '    start_ms: 4037',
      '- text: куда-то ехать',
      '  start_ms: 10233',
      '  words:',
      '  - text: куда-',
      '    start_ms: 10233',
      "  - text: 'то '",
      '    start_ms: 10503',
      '  - text: ехать',
      '    start_ms: 10665',
    ].join('\n');

    const parsed = parseLyricsContent('[00:03.59] I am alive', null, {
      lyricsfile: yaml,
      hasWordSync: true,
    });
    expect(parsed?.mode).toBe('word');
    expect(parsed?.lines).toHaveLength(2);
    expect(parsed?.lines[1].words?.map((w) => w.text)).toEqual(['куда-', 'то ', 'ехать']);
    expect(findActiveLyricIndex(parsed, 3.85)).toEqual({ lineIndex: 0, wordIndex: 1 });
    expect(findActiveLyricIndex(parsed, 10.55)).toEqual({ lineIndex: 1, wordIndex: 1 });
  });

  it('falls back to plain lyrics when synced lyrics are unavailable', () => {
    const parsed = parseLyricsContent(null, 'Line one\nLine two');
    expect(parsed?.mode).toBe('plain');
    expect(parsed?.lines).toHaveLength(2);
    expect(findActiveLyricIndex(parsed, 5)).toEqual({ lineIndex: -1, wordIndex: -1 });
  });
});
