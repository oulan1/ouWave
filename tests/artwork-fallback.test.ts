import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanArtworkQuery,
  clearArtworkFallbackCacheForTests,
  findExternalArtwork,
} from '../src/shared/artwork-fallback';

describe('external artwork fallback (Apple Music / Deezer)', () => {
  beforeEach(() => {
    clearArtworkFallbackCacheForTests();
    vi.restoreAllMocks();
  });

  it('cleans SoundCloud title noise and splits Artist - Title re-uploads', () => {
    expect(cleanArtworkQuery('вредно (sped up + reverb)', 'reuploader')).toEqual({
      title: 'вредно',
      artist: 'reuploader',
      query: 'reuploader вредно',
    });
    expect(cleanArtworkQuery('CUPSIZE - Клей (prod. someone)', 'everlov3d')).toEqual({
      title: 'Клей',
      artist: 'CUPSIZE',
      query: 'CUPSIZE Клей',
    });
  });

  it('resolves artwork from Apple Music first and caches result', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              trackName: 'Barry Dylan',
              artistName: 'Sqwore',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/abc/100x100bb.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const url1 = await findExternalArtwork('Barry Dylan', 'Sqwore');
    const url2 = await findExternalArtwork('Barry Dylan', 'Sqwore');

    expect(url1).toBe('https://is1-ssl.mzstatic.com/image/thumb/abc/300x300bb.jpg');
    expect(url2).toBe(url1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to Deezer when Apple Music returns no matching song', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                title: 'бардак',
                artist: { name: 'Sqwore' },
                album: { cover_medium: 'https://e-cdns-images.dzcdn.net/images/cover/xyz/250x250.jpg' },
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const url = await findExternalArtwork('бардак', 'sqwore');
    expect(url).toBe('https://e-cdns-images.dzcdn.net/images/cover/xyz/250x250.jpg');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('proxies lookup through chrome.runtime.sendMessage when running inside extension runtime', async () => {
    const sendMessage = vi.fn().mockResolvedValue({
      url: 'https://e-cdns-images.dzcdn.net/images/cover/proxy/250x250.jpg',
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    vi.stubGlobal('chrome', { runtime: { sendMessage } });

    try {
      const url = await findExternalArtwork('пока пока LIVE SESSION', 'CUPSIZE');
      expect(url).toBe('https://e-cdns-images.dzcdn.net/images/cover/proxy/250x250.jpg');
      expect(sendMessage).toHaveBeenCalledWith({
        type: 'FIND_EXTERNAL_ARTWORK',
        title: 'пока пока LIVE SESSION',
        artist: 'CUPSIZE',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
