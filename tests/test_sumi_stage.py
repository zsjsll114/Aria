"""浮墨换句首帧与长句回归。使用本地静态文件和合成歌词，不访问播放器或用户配置。"""
import os
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright


WEB = Path(__file__).resolve().parents[1] / 'web'
ORIGIN = 'https://sumi.test'
TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf'}
FIXTURE = """<!doctype html><html id="ariaRoot" lang="zh-CN"><meta charset="utf-8">
<link rel="stylesheet" href="/src/styles/motion.css">
<link rel="stylesheet" href="/src/styles/sumi.css">
<style>* { box-sizing: border-box; } html,body {width:100%;height:100%;margin:0}</style>
<body><div id="mount" class="player-container view-sumi"></div></body></html>"""


def serve(route):
    url = urlsplit(route.request.url)
    if url.scheme + '://' + url.netloc != ORIGIN:
        return route.abort()
    if url.path == '/':
        return route.fulfill(body=FIXTURE, content_type='text/html;charset=utf-8')
    path = (WEB / unquote(url.path.lstrip('/'))).resolve()
    if not path.is_relative_to(WEB / 'src') or path.suffix not in TYPES:
        return route.abort()
    return route.fulfill(path=str(path), content_type=TYPES[path.suffix])


SETUP = """async () => {
    const {SumiVisualizer} = await import('/src/core/visualizers/SumiVisualizer.js');
    // 强制走 2D，允许不具备 WebGL 的 CI 也测到浏览器排版和换色。
    window.__isSoftwareRenderer = true;
    const v = window.sumi = new SumiVisualizer(document.getElementById('mount')).init();
    const long = '长风吹过山间小径，月光穿过檐下的枝叶，坠入江心化作一叶轻舟';
    const lines = [long, 'A little light',
        'The late afternoon unfolds into a thousand silver streams.', long, long];
    v.setLyrics(lines.map((original, i) => ({original, start: 5000*i, end: 5000*(i+1)})));
    window.frame = (i) => {
        v.update(5*i + 2);
        const snap = selector => {
            const el = document.querySelector(selector + ' .sumi-unit');
            if (!el) return null;
            const line = el.closest('.sumi-line,.sumi-ghost-line');
            const s = getComputedStyle(el);
            return [el.textContent, s.fontFamily, s.fontSize, s.fontStyle, s.fontWeight,
                s.writingMode, line.offsetWidth, line.offsetHeight];
        };
        return [snap('.sumi-scroll-body'), snap('.sumi-ghost-layer')];
    };
    frame(0);
    await document.fonts.ready;
}"""


def check_transitions(page):
    for width, height in [(1280, 720), (390, 710)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.evaluate('sumi.handleResize()')
        for a, b in [(0, 1), (1, 2), (2, 3), (3, 2), (2, 1), (1, 0)]:
            # 在一帧内切句并读旧/新布局，专门抓仅在残影存在时发生的字体跳变。
            old, ghost, new = page.evaluate("""([a,b]) => {
                const [old] = frame(a);
                const [next, ghost] = frame(b);
                return [old, ghost, next];
            }""", [a, b])
            assert old == ghost, (width, a, b, old, ghost)
            settled = page.evaluate("""async i => {
                await document.fonts.ready;
                await new Promise(resolve => requestAnimationFrame(resolve));
                document.getAnimations().filter(a => a.effect.getTiming().iterations === 1)
                    .forEach(a => a.finish());
                return frame(i)[0];
            }""", b)
            assert new == settled, (width, a, b, new, settled)
            if b in (1, 2):
                assert new[3] == 'italic' and new[5] == 'horizontal-tb', new
    print('PASS: 12 CJK/Latin switches, including reverse seeks and narrow screens')


def check_layout(page):
    for w, h in [(1024, 576), (390, 710), (384, 250)]:
        page.set_viewport_size({'width': w, 'height': h})
        result = page.evaluate("""async ([w,h]) => {
            const v = sumi;
            document.getElementById('mount').className = (h < 300 ? 'preview-player' : 'player-container') + ' view-sumi';
            v.handleResize();
            v.applySettings({fontSize: 1.8});
            v.setLyrics([{...v.lines[0], translation: 'Moonlight scattered on the water.', romaji: 'cháng fēng'}]);
            v.update(2.35);
            await document.fonts.ready;
            await new Promise(resolve => requestAnimationFrame(resolve));
            document.getAnimations().filter(a => a.effect.getTiming().iterations === 1).forEach(a => a.finish());
            const frame = document.querySelector('.sumi-scroll-frame').getBoundingClientRect();
            const els = document.querySelectorAll('.sumi-scroll-body :is(.sumi-unit,.sumi-seal-stamp,.sumi-poem-sub)');
            return [v._unitEls.every(Boolean), els.length, [...els].every(el => {
                const r = el.getBoundingClientRect();
                return r.left >= frame.left-2 && r.top >= frame.top-2 && r.bottom <= frame.bottom+2 && r.right <= frame.right+2;
            })];
        }""", [w, h])
        assert result[0] and result[1] > 20 and result[2], (w, h, result)
    print('PASS: large type, translation, romaji, seal and preview stay inside the lyric area')


def check_paper(page):
    values = page.evaluate("""() => ['xuan','moonink','xuan'].map(key => {
        sumi.applySettings({sumiPalette: key});
        sumi._renderCurrentFrame();
        return sumi._renderer.ctx2d.getImageData(2,2,1,1).data[0];
    })""")
    assert values[0] > 180 and values[1] < 65 and values[2] > 180, values
    print('PASS: 2D palette switch invalidates previous paper')


def check_poster_and_motion(page):
    page.emulate_media(reduced_motion='reduce')
    result = page.evaluate("""() => {
        const v = sumi;
        v.applySettings({sumiLandscape: false, sumiPalette: 'moonink'});
        v.setLyrics([{original:'I', start:0, end:3000},
            {original:'Where the little boats return', start:3000, end:6000}]);
        v.update(1.21);
        const ink = () => v._unitEls[0].style.getPropertyValue('--ink-p');
        const before = ink();
        const undo = v.stageForPoster(1);
        const fullInk = v._unitEls.every(u => !u || u.style.getPropertyValue('--ink-p') === '116%');
        undo();
        const restored = v._activeRenderedIdx === 0 && ink() === before;
        const roman = getComputedStyle(v._unitEls[0]).fontStyle === 'italic';
        v.update(3.1);
        return [fullInk, restored, roman, !v._ghostLayer.childElementCount,
            getComputedStyle(v.viewContainer.querySelector('.sumi-skiff')).display === 'none'];
    }""")
    assert all(result), result
    print('PASS: poster restoration, single-letter Latin, reduced motion and plain paper')


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.getenv('E2E_CHROMIUM_PATH'))
        page = browser.new_page(service_workers='block', reduced_motion='no-preference')
        page.route('**/*', serve)
        page.goto(ORIGIN)
        page.evaluate(SETUP)
        check_transitions(page)
        check_layout(page)
        check_paper(page)
        check_poster_and_motion(page)
        page.evaluate('sumi.destroy()')
        browser.close()


if __name__ == '__main__':
    main()
