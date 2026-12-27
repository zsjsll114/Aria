"""真实网页入口，所有请求均拦截：网易逐行歌词播到一半收到同字异轴的 QQ 逐字候选。"""
import io
import wave
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright


WEB = (Path(__file__).resolve().parents[1] / 'web').resolve()
MOCK_URL = 'https://example.test/202.wav'


def test_lyric_upgrade_sync():
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as wav:
        wav.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
        wav.writeframes(bytes(44 * 8000 * 2))
    requests = []
    rows = [f'第{n}盏灯照着小舟' for n in '一二三四五六七八九十甲乙']
    original = '\n'.join(f'[00:{3 + 3*i:02d}.00]{row}' for i, row in enumerate(rows))

    def candidate(mode):
        lines = []
        for i, row in enumerate(rows):
            if mode == 'foreign':
                row = '完全不同演唱曲目'
            begin = 3000 + 3000*i + (600*i if mode == 'drift' else 80)
            for offset in (0, 4):
                start = begin + offset*300
                words = ''.join(f'{ch}({start+j*300},300)' for j, ch in enumerate(row[offset:offset+4]))
                lines.append(f'[{start},1200]{words}')
        return '\n'.join(lines)

    mode = ''
    release = False
    saved = []
    bogus = '这句来自另一首假歌'

    def serve(route):
        url = urlsplit(route.request.url)
        path, query = unquote(url.path), unquote(url.query)
        if url.hostname != '127.0.0.1':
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
        elif path == '/api/selfhost/qq/proxy' and '/getSearchByKey?' in query:
            data = {'response': {'data': {'song': {'list': [
                {'songid': 901, 'songmid': 'TEST_Q_FROM_NE', 'songname': '富士山下',
                 'singer': [{'name': '陈奕迅'}], 'interval': 44}
            ]}}}}
        elif path == '/api/qq/lyric' and 'songid=901' in query:
            requests.append('candidate')
            data = {'ok': True, 'qrc': candidate(mode)}
        elif path == '/api/ai-audio/align':
            requests.append('offline-start')
            saved[:] = route.request.post_data_json['lines']
            data = {'ok': True, 'jobId': 'synthetic'}
        elif path == '/api/ai-audio/job/synthetic':
            if not release:
                data = {'status': 'running', 'progress': 0.2}
            else:
                requests.append('offline-finish')
                aligned = []
                for idx, line in enumerate(saved):
                    # 两种异常：整行来自另一首歌，或行文正确但渲染实际使用的词元不对。
                    wrong = mode in ('foreign', 'drift')
                    text = bogus if mode == 'foreign' else line['text']
                    start = line['start'] + (idx * 600 if mode == 'offline-drift' else 100)
                    words = [{'text': ch, 'start': start+200*j, 'end': start+200*(j+1)}
                             for j, ch in enumerate(bogus if wrong else text)]
                    aligned.append(dict(line, text=text, start=start, words=words, confidence=0.86))
                data = {'status': 'done', 'result': {
                    'ok': True, 'avgConfidence': 0.97, 'engine': 'acoustic-dp',
                    'lines': aligned}}
        elif path == '/api/audio/check':
            data = {'ok': True}
        elif path == '/api/audio/stream':
            return route.fulfill(body=buf.getvalue(), content_type='audio/wav')
        elif path == '/api/selfhost/netease/proxy':
            if '/song/url/v1?id=202' in query:
                data = {'data': [{'id': 202, 'url': MOCK_URL, 'time': 44000}]}
            elif '/lyric' in query and 'id=202' in query:
                data = {'lrc': {'lyric': original}}
        return route.fulfill(json=data)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=['--mute-audio'])
        ctx = browser.new_context(service_workers='block')
        ctx.route('**/*', serve)
        page = ctx.new_page()
        page.set_default_timeout(15000)
        page.goto('http://127.0.0.1:18127/index.html', wait_until='domcontentloaded')
        # 等应用内置示例曲完成启动选择，避免异步初始化抢占测试歌曲。
        page.wait_for_function('() => !!globalThis.appSettings && !!globalThis.audio && globalThis.playbackGeneration > 0')
        try:
            for mode in ('compatible', 'foreign', 'drift', 'race', 'offline', 'offline-drift', 'manual', 'switch'):
                requests.clear()
                release = False
                before = page.evaluate("""async mode => {
                    const mod = await import('/src/app/175-track-index-online.js');
                    const up = await import('/src/app/293-word-upgrade.js');
                    const { currentLyricSource } = await import('/src/app/170-lyric-sources.js');
                    up.resetWordUpgradeTracker();
                    appSettings.lyrics.autoUpgradeWordLyrics = ['compatible','foreign','drift','race'].includes(mode);
                    appSettings.lyrics.showTranslation = false;
                    appSettings.lyrics.perCharFromLineLyrics = false;
                    appSettings.interface.wordAlign = false;
                    appSettings.interface.autoLocalWordAlign = !['manual','switch'].includes(mode);
                    const song = {source:'netease', id:'202', song:'富士山下', singer:'陈奕迅', interval:'00:44'};
                    window._take = () => ({
                        key:currentSongKey, source:currentSongData.source, gen:playbackGeneration,
                        lines:lyrics.map(x => [x.original, x.start, x.end]),
                        words:lyrics.map(x => x.words?.map(w => w.text).join('') || ''),
                        timing:lyrics[0]?.wordTimingSource || '', at:lyrics[0]?.words?.[0]?.start,
                        base:currentLyricSource(), override:lyricSourceOverride, state:Aria.getOfflineWordAlignState(),
                    });
                    audio.pause();
                    audio.currentTime = 0;
                    await mod.loadOnlineSong({...song}, true, false, true);
                    const before = window._take();
                    audio.muted = true;
                    await audio.play();
                    // 模拟已在后台运行的旧任务（它启动后 QQ 才送达）。
                    if (['race','manual','switch'].includes(mode)) void Aria.runOfflineWordAlign();
                    return before;
                }""", mode)
                assert before['lines'][0] == [rows[0], 3000, 6000], (mode, before)
                if mode in ('compatible', 'race', 'foreign', 'drift'):
                    page.evaluate("""async () => {
                        const up = await import('/src/app/293-word-upgrade.js');
                        await up.pendingWordUpgrade();
                    }""")
                    assert 'candidate' in requests, (mode, requests)
                if mode == 'compatible':
                    # 已补齐逐字后再次手动点离线分析，也不能发起多余任务并覆盖已验证时间。
                    assert not page.evaluate("() => Aria.runOfflineWordAlign()")
                    assert 'offline-start' not in requests, requests
                else:
                    page.wait_for_function('() => Aria.getOfflineWordAlignState().busy', timeout=8000)
                if mode == 'manual':
                    page.evaluate("""async () => {
                        const {applyLyricSourceResult} = await import('/src/app/170-lyric-sources.js');
                        applyLyricSourceResult('custom_local', {originals: lyrics.map(l => ({...l, original:'自选原文'}))});
                    }""")
                if mode == 'switch':
                    # 同一个歌曲 ID 重放也要拒绝上一播放代际的离线结果。
                    page.evaluate("""async () => {
                        const {beginTrackPlayback} = await import('/src/app/40-playback-state.js');
                        beginTrackPlayback(currentSongData);
                    }""")
                release = True
                page.wait_for_function('() => !Aria.getOfflineWordAlignState().busy', timeout=8000)
                end = page.evaluate("""() => {audio.pause(); return window._take()}""")
                if mode != 'compatible':
                    assert 'offline-finish' in requests, (mode, requests)
                    if mode in ('foreign', 'drift'):
                        assert requests.index('candidate') < requests.index('offline-start'), requests
                    if mode == 'race':
                        assert requests.index('offline-start') < requests.index('candidate'), requests
                if mode == 'switch':
                    assert end['gen'] != before['gen'] and not end['lines'], end
                    assert not end['state']['hasAligned']
                    continue
                assert end['key'] == 'netease:202' and end['source'] == 'netease'
                assert end['gen'] == before['gen']
                if mode == 'manual':
                    assert end['override'] == end['base'] == 'custom_local'
                    assert all(x[0] == '自选原文' for x in end['lines'])
                    assert not end['state']['hasAligned']
                    continue
                assert end['lines'] == before['lines'], (mode, end)
                assert end['override'] is None and end['base'] == 'netease', mode
                if mode in ('compatible', 'race'):
                    assert end['timing'] == 'tencent' and end['at'] == 3080
                    assert end['words'] == rows and not end['state']['hasAligned']
                elif mode == 'offline':
                    assert end['timing'] == 'offline' and end['at'] == 3100
                    assert end['words'] == rows and end['state']['hasAligned']
                    assert page.evaluate("""() => {
                        const ok = lyrics.every(l => l.wordTiming === 'synthesized');
                        return ok && Aria.toggleOfflineWordAlignMode('original') && !lyrics[0].words.length
                            && Aria.toggleOfflineWordAlignMode('aligned') && lyrics[0].words[0].start === 3100;
                    }""")
                else:
                    assert end['words'] == before['words'] and not end['state']['hasAligned'], (mode, end)
        finally:
            browser.close()


if __name__ == '__main__':
    test_lyric_upgrade_sync()
    print('PASS: compatible, foreign, drift, race, offline toggle, offline drift, manual source, replay')
