"""舞台右上角工具栏收口（292-toolbar.js）：固定仅留「桌面歌词」与「切换样式」，移除自定义设置卡片。"""
import os
import sys
from playwright.sync_api import sync_playwright

_PORT = os.environ.get("E2E_PORT", "8001")
URL = f"http://localhost:{_PORT}/index.html"
LYRICS_URL = f"http://localhost:{_PORT}/lyrics.html"
EXPECTED = ["desktopLyricsBtn", "openViewModeBtn"]
RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ("  " + str(detail)[:200] if detail else ""))


SEED_INIT_SCRIPT = """
try {
    localStorage.setItem('aria_ai_proxy_notice', '1');
    localStorage.setItem('aria_oobe_done', '1');
    localStorage.setItem('lyrics_player_performance', JSON.stringify({ profile: 'high', manuallyConfigured: true }));
    /* 故意注入历史旧偏好，验证新逻辑会彻底忽略它们并固定仅显示桌面歌词 + 切换样式 */
    localStorage.setItem('lyrics_player_settings', JSON.stringify({
        interface: {
            slimStageToolbar: false,
            stageToolbar: { order: ['openSettingsBtn', 'openRankingsBtn'], hidden: ['desktopLyricsBtn'] },
            toolbar: { version: 1, bars: { top: { order: ['openSettingsBtn', 'openViewModeBtn'], hidden: ['desktopLyricsBtn'] } } },
        },
    }));
} catch (e) {}
"""


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/api/config/save", lambda r: r.fulfill(status=200, content_type="application/json", body='{"ok":true}'))
        page.route("**/api/mods/active*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"ok":true,"mods":[]}'))
        page.add_init_script(SEED_INIT_SCRIPT)
        page.goto(URL, wait_until="load")
        page.wait_for_function(
            "() => !!(window.Aria && Aria.__toolbar && Aria.__toolbar.controls && Aria.__toolbar.controls().length > 0)",
            timeout=30000,
        )
        page.wait_for_timeout(1500)
        page.evaluate("""() => {
            ['welcomeOverlay', 'ariaOobeOverlay', 'performanceDialog'].forEach(id => {
                const e = document.getElementById(id); if (e) { e.classList.remove('visible'); e.style.display = 'none'; }
            });
            document.querySelectorAll('.aria-dialog-overlay').forEach(e => e.remove());
        }""")

        # 1. 即使存在历史旧偏好，舞台右上角也严格只显示 desktopLyricsBtn + openViewModeBtn
        state = page.evaluate("""() => {
            const host = document.querySelector('.top-action-buttons');
            const kids = Array.from(host.children);
            const shownIds = kids.filter(e => e.getBoundingClientRect().width > 0).map(e => e.id);
            const hiddenIds = kids.filter(e => e.classList.contains('tb-ctl-hidden')).map(e => e.id);
            return {
                slimBodyClass: document.body.classList.contains('aria-ws-slim-tb'),
                shownIds,
                hiddenCount: hiddenIds.length,
                apiLayoutHidden: Aria.__toolbar.layout().hidden,
            };
        }""")
        check("slim-class-always-on", state["slimBodyClass"], state)
        check("only-two-top-buttons-visible", state["shownIds"] == EXPECTED, state["shownIds"])
        check("legacy-prefs-ignored", state["hiddenCount"] >= 10 and "desktopLyricsBtn" not in state["apiLayoutHidden"], state)

        # 2. 旧 API hide/show 不得改变固定布局
        page.evaluate("() => { Aria.__toolbar.hide('desktopLyricsBtn'); Aria.__toolbar.show('openSettingsBtn'); }")
        page.wait_for_timeout(150)
        after_api = page.evaluate("() => Array.from(document.querySelectorAll('.top-action-buttons > *')).filter(e => e.getBoundingClientRect().width > 0).map(e => e.id)")
        check("api-calls-keep-locked-pair", after_api == EXPECTED, after_api)

        # 3. 设置 → 界面 中不再出现「自定义工具栏」卡片
        page.evaluate("() => { document.getElementById('openSettingsBtn')?.click(); }")
        page.wait_for_timeout(300)
        page.evaluate("() => { window.switchSettingsTab && window.switchSettingsTab('interface'); }")
        page.wait_for_timeout(300)
        settings_chk = page.evaluate("""() => ({
            hasGroup: !!document.getElementById('toolbarSettingsGroup'),
            hasText: (document.getElementById('settingsBody')?.innerText || '').includes('自定义工具栏'),
        })""")
        check("no-toolbar-settings-card", not settings_chk["hasGroup"] and not settings_chk["hasText"], settings_chk)
        page.evaluate("() => { document.getElementById('settingsOverlay')?.classList.remove('visible'); }")

        # 4. 舞台控制面板「设备」页不再有「自定义右上角栏」按钮
        page.evaluate("() => { Aria.stagePanel && Aria.stagePanel.open('devices'); }")
        page.wait_for_timeout(250)
        has_panel_btn = page.evaluate("() => !!document.querySelector('#ariaStagePanel [data-a4-act=\"customize-toolbar\"]')")
        check("no-panel-customize-button", not has_panel_btn, has_panel_btn)
        page.evaluate("() => { Aria.stagePanel && Aria.stagePanel.close(); }")

        # 5. 窄屏 680px 下右上角保持紧凑双键胶囊，不压左导轨
        page.set_viewport_size({"width": 680, "height": 900})
        page.wait_for_timeout(200)
        narrow = page.evaluate("""() => {
            const top = document.querySelector('.top-action-buttons').getBoundingClientRect();
            const rail = document.getElementById('ariaWsRail').getBoundingClientRect();
            const shown = Array.from(document.querySelectorAll('.top-action-buttons > *')).filter(e => e.getBoundingClientRect().width > 0).map(e => e.id);
            return { topLeft: Math.round(top.left), railRight: Math.round(rail.right), topW: Math.round(top.width), shown };
        }""")
        check("narrow-pill-clear-of-rail", narrow["topLeft"] > narrow["railRight"] and narrow["shown"] == EXPECTED, narrow)

        # 6. 桌面歌词窗口无顶栏：静默缺席不报错
        page.goto(LYRICS_URL, wait_until="load")
        page.wait_for_timeout(1500)
        lyrics = page.evaluate("""() => ({
            hasBar: !!document.querySelector('.top-action-buttons'),
            hasGroup: !!document.getElementById('toolbarSettingsGroup'),
            hiddenLeftover: document.querySelectorAll('.tb-ctl-hidden').length,
        })""")
        check("lyrics-window-has-no-top-bar", not lyrics["hasBar"], lyrics)
        check("lyrics-window-noop", not lyrics["hasGroup"] and lyrics["hiddenLeftover"] == 0, lyrics)

        check("no-page-errors", not errors, errors[:3])
        browser.close()

    failed = [r for r in RESULTS if not r[1]]
    print("\n==== %d/%d passed ====" % (len(RESULTS) - len(failed), len(RESULTS)))
    for n, _, d in failed:
        print("  FAILED %s  %s" % (n, d))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
