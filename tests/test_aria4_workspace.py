"""离线验证工作台与舞台切换。运行 python tests/test_aria4_workspace.py。"""
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1] / 'web'
sys.path.insert(0, str(WEB.parent / 'scripts'))
from profile_frames import Static, daily_adapter


def check_workspace(page, origin):
    errors = []
    remote_requests = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def intercept(route):
        url = route.request.url
        if url.split('?')[0] == origin + '/src/app/selfhost-runtime.js':
            adapter = daily_adapter().replace('cover:location.origin+urls[',
                                              "cover:source==='qq' && i===59 ? '' : location.origin+urls[")
            route.fulfill(body=adapter, content_type='text/javascript')
            return
        if url == origin + '/api/local-music/list':
            route.fulfill(json=[dict(id=str(i), title='Track '+str(i), artist='Fixture',
                                     album='Album '+str(i), duration=187000,
                                     audioUrl=f'/api/local-music/play/{i}') for i in range(42)])
            return
        if '/api/remote/info' in url:
            remote_requests.append(url)
        if url.startswith(origin + '/') and '/api/' not in url:
            route.continue_()
        else:
            route.fulfill(json={})

    page.route('**/*', intercept)
    page.add_init_script("localStorage.setItem('aria_oobe_done','1')")
    page.set_default_timeout(8000)
    page.goto(origin + '/index.html', wait_until='domcontentloaded')
    page.wait_for_function('window.Aria?.homeWorkspace && window.Aria?.stagePanel')
    page.evaluate("""() => ['welcomeOverlay','ariaOobeOverlay'].forEach(
        id => document.getElementById(id)?.remove())""")
    if page.locator('#perfAcceptBtn').is_visible():
        page.locator('#perfAcceptBtn').click()

    def go(route):
        page.locator(f'[data-ws-route="{route}"]').first.evaluate('el => el.click()')

    go('home')
    def active(route):
        page.wait_for_function("r => Aria.workspaceHub.router.snapshot().activeKey === r", arg=route)

    go('localMusic')
    expect(page.locator('[data-lib-play]')).to_have_count(42)
    expect(page.locator('.a4-lib-row .a4-val').first).to_have_text('03:07')
    with page.expect_file_chooser():
        page.locator('[data-lib-act="import-local"]').first.click()
    page.evaluate("()=>{window.playlist=[];window.currentTrackIndex=0}")
    page.locator('[data-lib-next="3"]').click()
    assert page.evaluate("playlist[0]?.title") == 'Track 3'
    page.locator('[data-lib-tab=albums]').click()
    page.locator('[data-lib-drill=album]').nth(30).click()
    expect(page.locator('[data-lib-act=back-drill]')).to_be_visible()
    page.locator('#ariaTbBackBtn').click()
    expect(page.locator('[data-lib-drill=album]')).to_have_count(42)
    assert page.locator('#ariaLibraryContent .a4-hub-scroll').evaluate('el=>el.scrollTop') > 0
    page.keyboard.press('Escape')
    active('home')
    page.locator('#ariaTbFwdBtn').click()
    active('localMusic')
    go('settings')
    active('settings')
    page.evaluate("document.getElementById('settingsCloseBtn').click()")
    active('localMusic')
    page.keyboard.press('Escape')
    active('home')
    page.evaluate("Aria.workspaceHub.openRoute('studio', {subTitle:'cover'})")
    active('studio')
    expect(page.locator('#ariaStudioWorkshopMount #appearancePanel')).to_be_visible()
    page.locator('#ariaTbBackBtn').click()
    active('home')
    page.locator('#playlistManagerToggle').evaluate('e => e.click()')
    # 控制面板记住上次使用的页签。首次进入默认展示样式。
    page.locator('#ariaStagePanel.visible [data-a4-tab=queue]').click()
    page.locator('[data-a4-act=manage-queue]').click()
    expect(page.locator('#plmPanel.visible')).to_have_count(1)
    page.locator('#plmClose').click()

    page.evaluate("""async () => {
        const { state } = await import('/src/infrastructure/state.js');
        window.lyricOffset = 0;
        state.lyrics = Array.from({length:204}, (_,i) => ({original:'line '+i, start:1000*i}));
        Aria.stagePanel.open('lyrics');
    }""")
    expect(page.locator('[data-a4-lrc-seek]')).to_have_count(204)
    page.locator('[data-a4-offset="100"]').click()
    assert page.evaluate('window.lyricOffset') == 100
    row = page.locator('[data-a4-line="192"]')
    expect(row).to_have_attribute('data-a4-lrc-seek', '191900')
    expect(row.locator('.a4-lrc-jump-time')).to_have_text('03:11')
    for key, value in [('fontSize', 1.35), ('blurLevel', 3)]:
        page.locator(f'[data-a4-mode-var="{key}"]').evaluate(
            "(e,v) => {e.value=v; e.dispatchEvent(new Event('input'))}", value)
    assert page.evaluate("""() => {
        const panel = Aria.stagePanel;
        const store = panel.presetStore;
        const saved = store.savePreset(panel.captureSnapshot());
        panel.close();
        const params = store.getPreset(saved.id).modeParams;
        return [params.fontSize, params.blurLevel];
    }""") == [1.35, 3]

    page.evaluate("""async () => {
        const { state } = await import('/src/infrastructure/state.js');
        state.lyrics = [];
        window.lyricOffset = 0;
        window.playlist = Array.from({length:220}, (_,i) => ({title:'Song '+i, artist:'Singer'}));
        window.currentTrackIndex = 174;
    }""")
    page.locator('#ariaWsQueueBtn').click()
    expect(page.locator('[data-a4-q-idx]')).to_have_count(220)
    page.locator('[data-a4-q-next="2"]').click()
    page.locator('[data-a4-q-del="1"]').click()
    assert page.evaluate("""() => [currentTrackIndex, playlist.length,
        playlist[currentTrackIndex].title, playlist[currentTrackIndex + 1].title]""") == [
        172, 219, 'Song 174', 'Song 2']
    page.locator('[data-a4-tab="devices"]').click()
    page.wait_for_timeout(750)  # 空响应不应触发重绘后无限重试
    assert len(remote_requests) == 1, len(remote_requests)
    page.keyboard.press('Escape')
    expect(page.locator('#ariaStagePanel.visible')).to_have_count(0)

    page.set_viewport_size(dict(width=920, height=700))
    go('studio')
    page.locator('[data-st-tab=gallery]').click()
    page.locator('.a4-preview-open[data-st-edit=cover]').click()
    occluded = "async () => (await import('/src/core/backgroundThrottle.js')).isStageOccluded()"
    # 工坊使用独立的预览引擎，底层舞台应休眠。
    assert page.evaluate(occluded)
    controls = page.locator('#ariaStudioWorkshopMount [data-mode-section=cover]')
    expect(controls.locator('.setting-slider[data-var=fontSize]')).to_have_value('1.35')
    expect(controls.locator('.setting-slider[data-var=blurLevel]')).to_have_value('3')
    page.wait_for_function("document.querySelector('#appearancePanel .preview-cover')?.naturalWidth > 0")
    page.keyboard.press('Escape')
    expect(page.locator('.a4-preview-open[data-st-edit=lyrics]')).to_be_visible()
    page.locator('[data-st-edit=lyrics]').first.click()
    page.wait_for_function("Aria.workshopHost.currentMode() === 'lyrics'")
    page.keyboard.press('Escape')
    expect(page.locator('[data-st-tab=gallery]')).to_have_attribute('aria-selected', 'true')
    page.keyboard.press('Escape')
    active('home')

    # 无音频文件，模拟双播放器中当前一侧的时钟。
    go('home')
    page.evaluate("""async () => {
        const deck = (await import('/src/core/dualDeck.js')).getActiveAudio();
        window.currentSongData = {title:'Clock test', artist:'Fixture'};
        Object.defineProperty(deck, 'duration', {value:235, configurable:true});
        Object.defineProperty(deck, 'currentTime', {value:62, configurable:true});
        Aria.homeWorkspace.refresh();
        Object.defineProperty(deck, 'currentTime', {value:63});
        deck.dispatchEvent(new Event('timeupdate'));
    }""")
    expect(page.locator('#a4HomeTime')).to_contain_text('01:03 / 03:55')
    page.evaluate("""() => {
        const list = Array.from({length:8}, (_,i)=>({title:'Record '+i, artist:'Fixture', id:i+1, source:'qq'}))
        localStorage.setItem('aria_recent_history',JSON.stringify(list))
        Aria.homeWorkspace.refresh()
    }""")
    # 只挂载中心和两侧可见的封面。翻看、切分类和返回首页都不应换歌或改队列。
    sleeves = page.locator('.a4-record-stage .a4-record')
    title = page.locator('.a4-record-copy h2')
    expect(sleeves).to_have_count(7)
    expect(title).to_have_text('Clock test')
    before = page.evaluate('[currentTrackIndex, playlist.map(t=>t.title), currentSongData.title]')
    page.locator('.a4-record[data-offset="1"]').click()
    expect(title).to_have_text('Record 0')
    page.keyboard.press('ArrowRight')
    expect(title).to_have_text('Record 1')
    page.locator('[data-shelf=localMusic]').click()
    expect(sleeves).to_have_count(7)
    page.locator('[data-hm-act=prev]').click()
    expect(title).to_have_text('Track 41')
    page.locator('[data-shelf=recent]').click()
    expect(title).to_have_text('Record 1')
    page.locator('[data-hm-act=all]').click()
    active('recent')
    page.locator('#ariaTbBackBtn').click()
    active('home')
    expect(title).to_have_text('Record 1')
    page.locator('[data-shelf=localMusic]').click()
    expect(title).to_have_text('Track 41')
    page.locator('[data-shelf=recent]').click()
    # 从中心向右拖动只翻一张，不应触发封面的播放动作。
    center = page.locator('.a4-record[aria-current=true]')
    center.click(trial=True)
    box = center.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 90, y, steps=6)
    page.mouse.up()
    expect(title).to_have_text('Record 0')
    active('home')
    page.locator('[data-hm-act=prev]').click()
    expect(title).to_have_text('Clock test')
    after = page.evaluate('[currentTrackIndex, playlist.map(t=>t.title), currentSongData.title]')
    assert after == before, (before[::2], after[::2], len(before[1]), len(after[1]))
    page.evaluate("""() => {
        localStorage.setItem('lyrics_player_playlists', JSON.stringify([
            {id:'pl_home', name:'Night <Mix>', songs:[], cover:'javascript:void(0)'}
        ]));
        Aria.homeWorkspace.refresh()
    }""")
    page.locator('[data-shelf=playlists]').click()
    expect(title).to_have_text('Night <Mix>')
    expect(sleeves).to_have_count(1)
    expect(sleeves.locator('img')).to_have_count(0)
    expect(page.locator('[data-hm-act=next]')).to_be_hidden()
    page.locator('[data-hm-act=resume]').click()
    active('playlists')
    expect(page.locator('#playlistBackBtn')).to_be_visible()
    go('home')
    active('home')
    expect(title).to_have_text('Night <Mix>')
    page.locator('[data-shelf=recent]').click()
    # 独立页面中的静音样本经正常播放链路取用，检查异步取链后队列是否仍完整。
    page.evaluate("""async () => {
        const deck = (await import('/src/core/dualDeck.js')).getActiveAudio();
        delete deck.duration;
        delete deck.currentTime;
        const wav = new Uint8Array(8044);
        const view = new DataView(wav.buffer);
        const tag = (i, str) => wav.set(new TextEncoder().encode(str), i);
        tag(0, 'RIFF'); tag(8, 'WAVEfmt '); tag(36, 'data');
        for (const [i,n] of [[4,8036],[16,16],[24,8000],[28,8000],[40,8000]]) view.setUint32(i,n,true);
        for (const [i,n] of [[20,1],[22,1],[32,1],[34,8]]) view.setUint16(i,n,true);
        wav.fill(128,44);
        window.playlist = [1,2,3].map(id => ({title:'Item '+id,artist:'Artist',source:'netease',id}));
        window.currentTrackIndex = 1;
        const {loadOnlineSong} = await import('/src/app/175-track-index-online.js');
        const url = URL.createObjectURL(new Blob([wav], {type:'audio/wav'}));
        await loadOnlineSong({source:'netease',id:4,song:'Item 4',singer:'Artist',url});
        deck.pause();
        URL.revokeObjectURL(url);
    }""")
    assert page.evaluate("playlist.map(t=>Number(t.id))") == [1,2,4,3]
    assert page.evaluate("currentTrackIndex") == 2
    # 断点续播只填充空队列。拦截实际播放，验证不会重复追加首曲。
    restored = page.evaluate("""async () => {
        const {commands} = await import('/src/core/playback/commands.js');
        window.currentSongData = null;
        window.playlist = [];
        Aria.stagePanel.presetStore.saveResumeSession({
            title:'First',source:'netease',id:'42',queuePreview:[
                {title:'Second',source:'local',url:'/local_music/mock/test.flac'},
                {title:'Third',source:'qq',mid:'abc'}
            ]
        });
        Aria.homeWorkspace.refresh();
        const play = commands.queue.playIndex;
        let index = -1;
        try {
            commands.queue.playIndex = i => {index = i};
            document.querySelector('#a4HomeResumeCard [data-hm-act=resume]').click();
            return [index, playlist.map(t=>t.title)];
        } finally {commands.queue.playIndex = play}
    }""")
    assert restored == [0, ['First', 'Second', 'Third']], restored
    assert page.locator('.a4-record-room.has-room-masks').count() == 1
    page.evaluate("""() => {
        localStorage.setItem('lyrics_player_favorites',
            JSON.stringify([{title:'Sample', artist:'Test', source:'qq', mid:'test'}]));
        Aria.workspaceHub.openRoute('favorites');
    }""")
    active('favorites')
    aura = page.locator('#favoritesList .pl-detail-aura')
    expect(aura).to_have_count(1)
    assert aura.evaluate("""el => {
        el.style.setProperty('--detail-aura-rgb','123, 45, 67');
        const css = getComputedStyle(el);
        return css.maskImage.startsWith('url(') && css.backgroundColor === 'rgb(123, 45, 67)';
    }""")
    check_daily_switch(page)
    go('stage')
    active('stage')
    check_lyrics_window(page)
    assert not errors, errors


def check_daily_switch(page):
    """慢请求不能阻塞另一个音源。波纹中再次选源后，图文、滚动和选中态必须一致。"""
    page.evaluate("""() => {
        // 无头 Chromium 通常自动进入软件渲染档。此用例单独验证正常动画路径。
        document.documentElement.classList.remove('is-software-renderer', 'aria-reduced-motion');
        document.body.classList.remove('perf-low', 'perf-minimal');
        localStorage.setItem('aria_song_gallery_prefs_v1', JSON.stringify({viewStyle:'lattice',density:'cozy'}));
        window.fixtureDailyGate = s => s==='qq' ? new Promise(r=>{window.releaseQQ = r}) : null;
        window.selectSource = s => document.querySelector('#rankTabs [data-daily='+s+']').click();
        Aria.workspaceHub.openRoute('daily');
    }""")

    def settled(source):
        page.wait_for_function("""s => {
            const list = document.querySelector('#rankList');
            const cards = [...list.querySelectorAll('.pl-song-sleeve-card:not([hidden])')];
            return document.querySelector('#rankTabs [data-daily].active')?.dataset.daily === s
                && list._rankSongs?.[0]?.source === s && cards.length === 60
                && cards.every((card,i) => card.querySelector('.pl-sleeve-title').textContent === list._rankSongs[i].song
                    && card.dataset.songIdx === String(i) && card.querySelector('[data-song-play]').dataset.songPlay === String(i));
        }""", arg=source)

    settled('netease')
    page.wait_for_function("""() => {
        const tiles = document.querySelectorAll('#rankList .pl-art-mosaic img');
        return tiles.length === 4 && [...tiles].every(i => i.naturalWidth && i.currentSrc.includes('fixture=netease'));
    }""")
    # 保持实际图片请求，控制解码完成时刻，覆盖慢于整轮波纹的回调。
    page.evaluate("""() => {
        const original = HTMLImageElement.prototype.decode;
        const gate = new Promise(resolve => { window.releaseCovers = resolve });
        window.restoreDecode = () => { HTMLImageElement.prototype.decode = original };
        HTMLImageElement.prototype.decode = function () {
            const result = original.call(this);
            return this.src.includes('fixture=kugou') ? Promise.all([result, gate]) : result;
        };
    }""")
    page.evaluate("selectSource('qq')")
    page.wait_for_function("typeof releaseQQ==='function'")
    page.evaluate("selectSource('kugou')")
    settled('kugou')
    page.evaluate("releaseQQ()")
    page.wait_for_timeout(950)
    settled('kugou')
    hero_state = page.evaluate("""() => {
        const hero = document.querySelector('#rankList .pl-art-mosaic');
        return [hero.style.animationPlayState, !!hero.parentElement.querySelector('.aria-ink-underlay'),
            [...hero.querySelectorAll('img')].map(i=>i.src), document.querySelectorAll('#rankList img[data-aria-ink=pending]').length];
    }""")
    assert hero_state[:2] == ['paused', True], hero_state
    page.evaluate("""() => {
        window.firstCard = document.querySelector('#rankList .pl-song-sleeve-card');
        document.querySelector('#rankList').scrollTop = 320;
    }""")
    page.wait_for_function("document.querySelector('#rankList').scrollTop >= 315")
    page.evaluate("selectSource('qq')")
    settled('qq')
    page.evaluate("restoreDecode(); releaseCovers()")
    page.wait_for_function("!document.querySelector('#rankList .aria-ink-underlay')")
    settled('qq')
    assert page.evaluate("firstCard.querySelector('img.pl-art-img').currentSrc.includes('fixture=qq')")
    page.wait_for_function("document.querySelector('#rankList').scrollTop < 3")
    page.evaluate("selectSource('netease')")
    page.wait_for_function("document.querySelector('#rankList .aria-ink-underlay')")
    page.evaluate("selectSource('kugou')")
    settled('kugou')
    page.wait_for_function("Math.abs(document.querySelector('#rankList').scrollTop - 320) < 3")
    page.wait_for_function("!document.querySelector('#rankList .aria-ink-underlay')")
    result = page.evaluate("""() => {
        const root = document.querySelector('#rankList');
        const tab = document.querySelector('#rankTabs .active');
        const thumb = document.querySelector('#rankTabs .aria-seg-thumb');
        const img = firstCard.querySelector('img');
        return [firstCard === root.querySelector('.pl-song-sleeve-card'),
            img.currentSrc, img.src, img.dataset.inkRealSrc,
            tab.getBoundingClientRect().left-thumb.getBoundingClientRect().left];
    }""")
    assert result[0] and 'fixture=kugou' in result[1] and abs(result[4]) < 2, result

    # 共用 DOM 的列表切源也要按 source:id 更新收藏，缺图时不能保留旧 src。
    page.evaluate("""() => {
        localStorage.setItem('lyrics_player_favorites', JSON.stringify([{source:'qq',id:'qq59'}]));
        document.querySelector('#rankList [data-song-view=list]').click();
        window.firstRow = document.querySelector('#rankList > .result-item');
        selectSource('qq');
    }""")
    # 屏外行可能尚未轮到更新。捕获阶段必须在按钮处理前同步新音源。
    page.wait_for_function("document.querySelector('#rankList')._rankSongs[0].source === 'qq'")
    assert page.evaluate("""() => {
        const root = document.querySelector('#rankList');
        const row = root.querySelectorAll(':scope > .result-item')[59];
        const button = row.querySelector('[data-action=fav-rank]');
        button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        return row.querySelector('.result-title').textContent === root._rankSongs[59].song;
    }""")
    page.wait_for_function("""() => {
        const root = document.querySelector('#rankList');
        const idx = root._rankSongs.findIndex(s => s.id==='qq59');
        const rows = root.querySelectorAll(':scope > .result-item');
        return firstRow && firstRow === rows[0] && idx >= 0 && rows.length === 60 &&
            [...rows].every((row, i) => row.querySelector('.result-title').textContent === root._rankSongs[i].song) &&
            rows[idx].querySelector('div.result-cover') && !rows[idx].querySelector('img.result-cover') &&
            rows[idx].querySelector('[data-action=fav-rank].active-fav svg[fill=currentColor]') &&
            root.querySelectorAll('.result-item .active-fav').length === 1;
    }""")
    page.evaluate("selectSource('netease')")
    page.wait_for_function("""() => firstRow === document.querySelector('#rankList > .result-item') &&
        !document.querySelector('#rankList .result-item .active-fav') &&
        document.querySelectorAll('#rankList > .result-item img.result-cover').length === 60""")
    page.evaluate("""() => {
        document.querySelector('#rankList [data-song-view=lattice]').click();
        selectSource('qq');
    }""")
    settled('qq')
    assert page.evaluate("""() => {
        const root = document.querySelector('#rankList');
        const idx = root._rankSongs.findIndex(s => s.id==='qq59');
        return root.querySelectorAll('.pl-song-sleeve-card')[idx].querySelector('[data-song-act=fav].is-fav') !== null;
    }""")


def check_lyrics_window(page):
    """验证长歌词的屏外延迟构建、远跳、模式切换以及换歌后的缓存。"""
    page.evaluate("""async () => {
        const {renderLyrics} = await import('/src/app/20-lyrics-render.js');
        const {startLyricsLoop} = await import('/src/app/70-audio-engine.js');
        Aria.switchViewMode('lyrics');
        Aria.set('__npDisplay', {active:true, cur:0, dur:200});
        window.fixtureLine = 0;
        Aria.__npClock = () => window.fixtureLine * 2 + .3;
        window.fixtureSong = prefix => {
            window.lyrics = Array.from({length:96}, (_,i) => {
                const start = i * 2000;
                const original = prefix + '逐字测试' + i;
                return {original, start, end:start+1900,
                    words:Array.from(original,(text,j)=>({
                        text, start:start+j*200, end:start+(j+1)*200
                    }))};
            });
            renderLyrics(window.lyrics);
        };
        fixtureSong('甲');
        window.isPlaying = true;
        startLyricsLoop();
    }""")
    def seek(i):
        page.evaluate('i => {window.fixtureLine = i}', i)
        page.wait_for_function("""i => {
            const line = lineElements[i];
            return line?.classList.contains('active') && line.dataset.virtual !== 'true'
                && line.querySelector('.word-highlight') && line.clientHeight > 0
                && getComputedStyle(line).visibility === 'visible';
        }""", arg=i)

    seek(0)
    assert page.evaluate("!lineElements[82].querySelector('.word')")
    assert page.evaluate("""() => {
        const hl = wordHighlightElementsByLine[90][0];
        return hl.textContent === '甲' && hl.parentNode === wordElementsByLine[90][0]
            && lineElements[90].contains(hl);
    }""")
    seek(82)
    page.wait_for_function("lineElements[0].classList.contains('line-placeholder')")
    seek(1)
    page.evaluate("Aria.switchViewMode('wordcloud')")
    page.wait_for_function("lineElements[82]?._wcBox?.w > 0")
    # 词云允许先排纯文本，远跳到未访问行时必须已生成逐字高亮。
    seek(50)
    invalid_boxes = page.evaluate("""() => lineElements.flatMap((el,i) => {
        const box = el._wcBox;
        const [x,y] = getComputedStyle(el).transformOrigin.split(' ').map(parseFloat);
        const maximum = el.dataset.wcTier === 'hero' ? 1.52 : 1.24;
        return box.scale > 0 && box.scale <= maximum && Math.abs(Number(el.style.scale) - box.scale)<1e-5
            && Math.abs(box.w - el.offsetWidth * box.scale)<2 && Math.abs(x-el.offsetWidth/2)<1
            && Math.abs(y-el.offsetHeight/2)<1 && el.querySelector('.lrc-original')?.textContent.trim() ? [] :
            [[i,box.scale,x,y,el.offsetWidth,el.offsetHeight,el.dataset.virtual,!!el.querySelector('.word')]];
    })""")
    assert not invalid_boxes, invalid_boxes[:4]
    assert page.evaluate("""() => lineElements.every((el,i) =>
        wordElementsByLine[i].length && el.contains(wordHighlightElementsByLine[i][0]))""")
    page.evaluate("Aria.switchViewMode('cover')")
    seek(1)
    assert page.evaluate("lineElements.every(el => !el.style.scale && !el.style.getPropertyValue('--wc-pad'))")
    page.evaluate("fixtureSong('乙')")
    seek(90)
    assert page.evaluate("wordHighlightElementsByLine[90][0].textContent === '乙'")


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch()
        try:
            check_workspace(browser.new_page(viewport=dict(width=1366, height=800),
                                              service_workers='block'),
                            f'http://localhost:{server.server_port}')
            print('Aria workspace OK')
        finally:
            browser.close()
            server.shutdown()

