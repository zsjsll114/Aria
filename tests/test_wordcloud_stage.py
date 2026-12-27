"""Offline stage regression. Run python tests/test_wordcloud_stage.py."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Static(SimpleHTTPRequestHandler):
    extensions_map = {'.js': 'text/javascript', '.mjs': 'text/javascript'}

    def __init__(self, *args):
        super().__init__(*args, directory=str(ROOT / 'web'))

    def log_message(self, *args):
        pass


def check(page, origin):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/')
               and '/api/' not in r.request.url else r.fulfill(json={}))
    page.add_init_script("localStorage.setItem('aria_oobe_done','1')")
    page.goto(origin + '/index.html', wait_until='domcontentloaded')
    page.set_default_timeout(10000)
    page.wait_for_function('!!window.Aria?.homeWorkspace && !!window.applyEmotionWordColors')
    page.evaluate("()=>['welcomeOverlay','ariaOobeOverlay'].forEach(id=>document.getElementById(id)?.remove())")
    if page.locator('#perfAcceptBtn').is_visible():
        page.locator('#perfAcceptBtn').click()
    page.add_style_tag(content=(ROOT / 'mods/google-material-ui/theme.css').read_text('utf8'))
    page.wait_for_load_state('load')
    page.wait_for_timeout(1300)
    page.evaluate("""async () => {
        document.documentElement.setAttribute('data-aria-mod-mode', 'light');
        const {commands} = await import('/src/core/playback/commands.js');
        commands.nav.go('stage');
        commands.playback.setMode('wordcloud');
        const {renderLyrics} = await import('/src/app/20-lyrics-render.js');
        const lines = Array.from({length:33}, (_,i) => '灯塔与海岸线'.repeat(1 + i % 3));
        lines[7] = 'Supercalifragilisticexpialidocious intercontinental';
        lines[8] = 'Through the open window';
        lines[18] = '月亮在海面写信';
        window.lyrics = lines.map((text,i) => ({
            original:text, text, start:i*3200, end:(i+1)*3200,
            words:[...text].map((text,j,a)=>({text, start:i*3200+j*3200/a.length, end:i*3200+(j+1)*3200/a.length}))
        }));
        renderLyrics(lyrics);
        await new Promise(requestAnimationFrame);
        (await import('/src/app/56-playback-misc.js')).layoutWordCloud();
        window.aiEmotionWords = [{word:'月亮',color:'#ff564d'}, {word:'写信',color:'#41cfb2'}];
        applyEmotionWordColors.__t = 0;
        applyEmotionWordColors();
    }""")
    assert page.evaluate('!!lineElements[18]?._wcBox'), errors
    results = page.evaluate("""async () => {
        const {updateLyricsHighlight} = await import('/src/app/57-wordcloud-camera.js');
        const {layoutWordCloud} = await import('/src/app/56-playback-misc.js');
        const frame = () => new Promise(requestAnimationFrame);
        await document.fonts.ready;
        layoutWordCloud();
        const focus = i => {
            window.currentTime = i*3200+1600;
            updateLyricsHighlight();
            Aria.__wcSnapCamera();
        };
        const failures = [];
        const words = wordElementsByLine[18];
        const dark = el => {
            const color = getComputedStyle(el).webkitTextFillColor;
            if (!/^rgba?[(]/.test(color) || parseInt(color.split('(')[1]) > 120) failures.push(color);
        };
        focus(17);
        await frame();
        dark(words[2].lastElementChild);
        focus(18);
        for (let f=0; f<10; f++) {
            dark(words[2].firstElementChild);
            if (!getComputedStyle(words[0].firstElementChild).backgroundImage.includes('gradient')) failures.push('emotion');
            await frame();
        }
        for (let i=0; i<lineElements.length; i++) {
            focus(i);
            await frame();
            const boxes = lineElements.map(el => {
                const r = el.getBoundingClientRect();
                for (const glyph of el.querySelectorAll('.word > span:last-child')) {
                    const g = glyph.getBoundingClientRect();
                    if (g.right > r.right+2 || g.left < r.left-2) failures.push(['overflow',i,el.dataset.index]);
                }
                return r;
            });
            const r = boxes[i];
            boxes.forEach((s,j) => {
                if (i!==j && Math.min(r.right,s.right) > Math.max(r.left,s.left)+1 &&
                    Math.min(r.bottom,s.bottom) > Math.max(r.top,s.top)+1) failures.push(['overlap',i,j]);
            });
        }
        return failures.slice(0,8);
    }""")
    assert not results, results
    assert not errors, errors
    page.unroute_all(behavior='wait')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(viewport={'width':1366, 'height':800}), f'http://localhost:{server.server_port}')
            print('Wordcloud stage OK')
        finally:
            browser.close()
            server.shutdown()
