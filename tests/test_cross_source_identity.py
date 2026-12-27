"""无服务器的取链端到端回归: python tests/test_cross_source_identity.py

运行真实 Aria 网页入口，拦截全部网络。模拟 QQ 取到旧词但音频不可用，跨源选择
网易同歌而非排第一的 Live，网易取链又先返回另一个 ID。覆盖缓存重放和自动混音。
"""
import io
import wave
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.sync_api import sync_playwright


WEB = (Path(__file__).resolve().parents[1] / 'web').resolve()
MOCK_URL = 'https://example.test/202.wav'


def test_cross_source_identity():
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as wav:
        wav.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
        wav.writeframes(bytes(5 * 8000 * 2))
    requests = []
    qq_resolves = []

    def serve(route):
        url = urlsplit(route.request.url)
        path, query = unquote(url.path), unquote(url.query)
        if url.hostname != 'localhost':
            return route.abort()
        if path.startswith(('/src/', '/vendor/')) or path in ('/index.html', '/version.json', '/build_info.json'):
            file = (WEB / path.lstrip('/')).resolve()
            if file.is_relative_to(WEB) and file.is_file():
                if file.suffix in ('.js', '.mjs'):
                    return route.fulfill(path=file, content_type='text/javascript')
                return route.fulfill(path=file)
        data = {}
        if path == '/api/selfhost/status':
            data = {'qq': {'alive': True, 'loggedIn': False}, 'netease': {'alive': True}}
        elif path == '/api/qq/resolve':
            params = parse_qs(url.query)
            if params.get('mid') == ['TESTSONG123456']:
                refresh = params.get('skip_cache')
                qq_resolves.append(refresh)
                if refresh == ['1']:
                    data = {'ok': True, 'url': MOCK_URL, 'provider': 'fixture', 'duration': 5}
        elif path == '/api/qq/lyric':
            data = {'ok': True, 'qrc': '[100,900]旧(100,900)'}
        elif path == '/api/audio/check':
            data = {'ok': True}
        elif path == '/api/audio/stream':
            return route.fulfill(body=buf.getvalue(), content_type='audio/wav')
        elif path == '/api/selfhost/netease/proxy':
            requests.append(query)
            if '/cloudsearch?' in query:
                data = {'result': {'songs': [
                    {'name': 'Shore (Live)', 'id': 100, 'ar': [{'name': 'Ava'}], 'dt': 5000},
                    {'name': 'Shore', 'id': 202, 'ar': [{'name': 'Ava'}], 'dt': 5000},
                ]}}
            elif '/song/url/v1?id=202' in query:
                data = {'data': [
                    {'id': 100, 'url': 'https://example.test/wrong.wav', 'time': 5000},
                    {'id': 202, 'url': MOCK_URL, 'time': 5000},
                ]}
            elif '/lyric/new?id=202' in query:
                data = {'yrc': {'lyric': '[1200,400](1200,400,0)新'}}
        return route.fulfill(json=data)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx = browser.new_context(service_workers='block')
        ctx.route('**/*', serve)
        page = ctx.new_page()
        page.goto('http://localhost:18127/index.html', wait_until='domcontentloaded')
        # 等应用内置示例曲完成启动选择，避免异步初始化抢占测试歌曲。
        page.wait_for_function('() => !!globalThis.appSettings && !!globalThis.audio && globalThis.playbackGeneration > 0')
        requests.clear()
        try:
            result = page.evaluate("""async () => {
                const mod = await import('/src/app/175-track-index-online.js');
                const sources = await import('/src/app/170-lyric-sources.js');
                const song = {source:'tencent', id:'123', mid:'TESTSONG123456',
                    song:'Shore', singer:'Ava', interval:'00:05'};
                const snapshot = () => ({
                    url:new URL(audio.src).searchParams.get('url'),
                    duration:audio.duration,
                    source:currentSongData.source, id:currentSongData.id,
                    lyricSource:sources.currentLyricSource(),
                    text:lyrics[0]?.original, start:lyrics[0]?.start,
                });
                const play = async () => {
                    await mod.loadOnlineSong({...song}, true, false, true);
                    return snapshot();
                };
                const first = await play();
                sources.showLyricSourceModal();
                const active = document.querySelector('#lyricSourceBody .lyric-source-option.active')?.dataset.source;
                const direct = await sources.fetchLyricLinesFromSource('netease');
                const cached = await mod.fetchPlayUrlForPreload(
                    song.id, song.mid, song.source, song.song, 5, song.singer, '', true);
                const replay = await play();
                await mod.loadLyricsAfterAutomixSwap({...song, _resolvedLyricTrack:cached.lyricTrack});
                const swap = snapshot();
                await mod.loadOnlineSong({...song, _fromPreload:true, url:cached.url,
                    _resolvedLyricTrack:{...cached.lyricTrack, duration:81}}, true, false, true);
                const ready = preloadedSongReady;
                await mod.loadOnlineSong({...song, _fromPreload:true, url:'https://example.test/expired.wav'},
                    true, true, true);
                return {first, replay, swap, active, direct:direct.originals[0]?.original, ready, retry:snapshot().url};
            }""")
        finally:
            browser.close()
    assert result['active'] == 'netease' and result['direct'] == '新', result
    expected = {'url': MOCK_URL, 'duration': 5, 'source': 'tencent', 'id': '123',
                'lyricSource': 'netease', 'text': '新', 'start': 1200}
    for stage in ('first', 'replay', 'swap'):
        assert result[stage] == expected, (stage, result)
    assert result['ready'] is None, 'wrong-duration preload must not become playable'
    assert qq_resolves == [None, ['1']], qq_resolves
    assert result['retry'] == MOCK_URL, result
    assert len([q for q in requests if '/song/url/v1?id=202' in q]) == 1, requests
    assert not any('id=100&' in q or q.endswith('id=100') for q in requests), requests


if __name__ == '__main__':
    test_cross_source_identity()
    print('PASS: audio, lyrics, cached replay, automix, duration guard')
