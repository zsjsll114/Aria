"""离线运行 python tests/test_startup_latency.py，测导航到播放器可切换播放模式的耗时。"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[1] / 'web'
PLATFORMS = ('qq', 'kugou', 'netease')
HARD_LIMIT_MS = 5000
STATUS = '/api/selfhost/status'
REGISTRY = '/api/sources/registry'


class Static(SimpleHTTPRequestHandler):
    extensions_map = {'.js': 'text/javascript', '.mjs': 'text/javascript'}

    def __init__(self, *args):
        super().__init__(*args, directory=str(WEB))

    def log_message(self, *args):
        pass


def check(page, origin, scenario):
    hits, pending, errors = [], [], []
    released = False
    page.on('pageerror', lambda error: errors.append(str(error)))
    logged_in = scenario != 'expired'
    status = {key: dict(alive=True, enabled=True, loggedIn=logged_in) for key in PLATFORMS}

    def intercept(route):
        url = route.request.url
        path = urlsplit(url).path
        if not url.startswith(origin + '/'):
            return route.abort('internetdisconnected')
        if path.startswith(('/api/selfhost/', '/api/sources/', '/proxy')):
            hits.append(path)
            if scenario == 'offline':
                return route.abort('internetdisconnected')
            if scenario == 'status_timeout' or (
                    scenario == 'proxy_timeout' and path.endswith('/proxy')):
                # 保留请求直到真实交互完成，避免立即报错掩盖串行等待。
                if released:
                    return route.abort('timedout')
                pending.append(route)
                return
            if path == STATUS:
                return route.fulfill(json=status)
            if path == REGISTRY:
                return route.fulfill(json=dict(ok=True, platforms=[
                    dict(id=k, **v) for k, v in status.items()]))
            if not logged_in:
                return route.fulfill(status=401, json=dict(ok=False, error='login expired'))
            return route.fulfill(json={})
        if path == '/api/local-music/list':
            return route.fulfill(json=[])
        if path.startswith('/api/'):
            return route.fulfill(json={})
        route.continue_()

    page.route('**/*', intercept)
    page.add_init_script("""
        document.addEventListener('readystatechange', () => {
            document.documentElement.classList.add('aria-desktop');
        }, {once:true});
        localStorage.setItem('aria_oobe_done', '1');
        localStorage.setItem('lyrics_player_performance',
            JSON.stringify({manuallyConfigured:true,profile:'low'}));
        localStorage.setItem('selfhost_prefs', JSON.stringify({
            enabled:{qq:true,kugou:true,netease:true},dailySource:'netease',options:{}}));
        // 旁听真实启动信标，启动屏超时自行消失不能算成功。
        Object.defineProperty(window, '__notifyAriaBootReady', {
            configurable:true, set(fn) {
                Object.defineProperty(window, '__notifyAriaBootReady', {
                    configurable:true, writable:true, value(...args) {
                        const result = fn.apply(this, args);
                        performance.mark('player-ready');
                        return result;
                    }
                });
            }
        });
    """)
    page.set_default_timeout(HARD_LIMIT_MS)
    try:
        page.goto(origin + '/index.html', wait_until='commit')
        page.wait_for_function("performance.getEntriesByName('player-ready').length > 0")
        mode = page.locator('#playModeBtn')
        before = mode.get_attribute('title')
        mode.click()
        page.wait_for_function("t => document.querySelector('#playModeBtn').title !== t", arg=before)
        ready, elapsed = page.evaluate("""() => [
            performance.getEntriesByName('player-ready')[0].startTime, performance.now()]""")
        print(f'{scenario}: ready={ready:.0f}ms interactive={elapsed:.0f}ms sources={hits[:5]}')
        assert STATUS in hits and REGISTRY in hits, '未触发音源状态或注册表查询'
        if scenario == 'proxy_timeout':
            assert pending, '未触发上游音源代理请求'
        assert elapsed <= HARD_LIMIT_MS, f'{scenario} 启动超过 {HARD_LIMIT_MS}ms'
        released = True
        if pending:
            with page.expect_event('requestfailed', predicate=lambda req: req == pending[0].request):
                for route in pending:
                    route.abort('timedout')
            assert mode.get_attribute('title') != before, '超时后播放模式被重置'
        assert not errors, errors
        return elapsed
    except Exception:
        print(scenario, hits[:8], errors[:3])
        raise
    finally:
        if not released:
            released = True
            for route in pending:
                route.abort('timedout')


def main():
    with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f'http://localhost:{server.server_port}'
        browser = pw.chromium.launch()
        try:
            for scenario in ('healthy', 'offline', 'status_timeout', 'proxy_timeout', 'expired'):
                context = browser.new_context(service_workers='block')
                try:
                    elapsed = check(context.new_page(), origin, scenario)
                    # 冷缓存、CI 负载和浏览器调度有波动，故障场景仍受绝对上限约束。
                    if scenario == 'healthy':
                        budget = max(2000, elapsed + 1000)
                    else:
                        assert elapsed <= budget, f'{scenario} 耗时 {elapsed:.0f}ms 超过 {budget:.0f}ms'
                finally:
                    context.close()
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    main()
