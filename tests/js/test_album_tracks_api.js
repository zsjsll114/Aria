import assert from 'node:assert/strict';
import { clearArtistCache, fetchAlbumTracks } from '../../web/src/services/artistApi.js';

let calls = 0;
const origFetch = globalThis.fetch;

async function run() {
  try {
    globalThis.fetch = async (url) => {
      calls++;
      const s = String(url);
      if (s.includes('/api/selfhost/qq/proxy')) {
        return {
          ok: true,
          json: async () => ({
            response: {
              data: {
                list: [
                  {
                    mid: 'qq_song_1',
                    name: '晴天',
                    singer: [{ id: 4558, mid: '0025NhlN2yWrP4', name: '周杰伦' }],
                    album: { mid: 'alb_qq_1', name: '叶惠美' },
                    interval: 269,
                  },
                ],
              },
            },
          }),
        };
      }
      if (s.includes('/api/selfhost/netease/proxy')) {
        return {
          ok: true,
          json: async () => ({
            album: {
              name: '范特西',
              picUrl: 'http://p1.music.126.net/cover.jpg',
              publishTime: Date.UTC(2001, 8, 14),
              description: '经典专辑',
            },
            songs: [
              {
                id: 186016,
                name: '爱在西元前',
                ar: [{ id: 6452, name: '周杰伦' }],
                al: { name: '范特西', picUrl: 'http://p1.music.126.net/cover.jpg' },
                dt: 234000,
              },
            ],
          }),
        };
      }
      if (s.includes('/api/selfhost/kugou/proxy')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              songs: [
                {
                  base: { audio_name: '稻香', author_name: '周杰伦' },
                  audio_info: { hash: 'KG_HASH_999', duration: 223000 },
                  album_info: { album_name: '魔杰座', sizable_cover: 'http://img.kg/{size}/c.jpg' },
                },
              ],
            },
          }),
        };
      }
      return { ok: false, json: async () => ({}) };
    };

    clearArtistCache();

    const qq = await fetchAlbumTracks('tencent', { id: 'alb_qq_1', name: '叶惠美', artistName: '周杰伦' });
    assert.equal(qq.ok, true);
    assert.equal(qq.songs.length, 1);
    assert.equal(qq.songs[0].id, 'qq_song_1');
    assert.equal(qq.songs[0].source, 'tencent');
    assert.equal(qq.songs[0].interval, 269);

    const ne = await fetchAlbumTracks('netease', { id: '18918', name: '范特西', artistName: '周杰伦' });
    assert.equal(ne.ok, true);
    assert.equal(ne.year, '2001');
    assert.equal(ne.cover, 'https://p1.music.126.net/cover.jpg');
    assert.equal(ne.songs[0].id, '186016');
    assert.equal(ne.songs[0].interval, 234);

    const kg = await fetchAlbumTracks('kugou', { id: '960327', name: '魔杰座', artistName: '周杰伦' });
    assert.equal(kg.ok, true);
    assert.equal(kg.songs[0].id, 'KG_HASH_999');
    assert.equal(kg.songs[0].cover, 'https://img.kg/400/c.jpg');
    assert.equal(kg.songs[0].interval, 223);

    const beforeCached = calls;
    const neAgain = await fetchAlbumTracks('netease', { id: '18918', name: '范特西' });
    assert.equal(neAgain.ok, true);
    assert.equal(calls, beforeCached, 'album cache should avoid repeat fetch');

    const bad = await fetchAlbumTracks('unknown', { id: '' });
    assert.equal(bad.ok, false);
    assert.equal(bad.empty, true);

    console.log('test_album_tracks_api: OK');
  } finally {
    globalThis.fetch = origFetch;
  }
}

await run();
