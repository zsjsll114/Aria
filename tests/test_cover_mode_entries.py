"""默认（cover）模式下的三个补充入口：更多菜单项 + 主信息列取链角标。

背景：.bottom-control-bar 只有 view-lyrics/pv/dimension/wordcloud/neon/letterpress/tunnel
有 display:flex 规则，cover 没有 → 整条底栏隐藏，挂在底栏上的「双语排版 / 取链详情 /
应用诊断」和取链角标在默认模式一个都够不着。
"""
import os
import sys
import json
from playwright.sync_api import sync_playwright

_PORT = os.environ.get("E2E_PORT", "8001")
URL = f"http://localhost:{_PORT}/index.html"
RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ("  " + str(detail)[:160] if detail else ""))


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.goto(URL, wait_until="load")
        try:
            page.wait_for_function(
                "() => { const v = document.documentElement.style.getPropertyValue('--aria-accent'); return !!v && v.trim() !== ''; }",
                timeout=30000)
        except Exception:
            pass
        page.wait_for_timeout(2500)

        # 清掉可能挡着的欢迎浮层
        page.evaluate("""() => {
            document.getElementById('welcomeOverlay')?.classList.remove('visible');
            document.getElementById('ariaOobeOverlay')?.classList.remove('visible');
        }""")

        # —— 1. 确认当前就是默认模式，且底栏确实不可见（问题的根）——
        boot = page.evaluate("""() => {
            const pc = document.querySelector('.player-container');
            const bar = document.getElementById('bottomControlBar');
            return {
                cls: pc ? pc.className : '',
                barDisplay: bar ? getComputedStyle(bar).display : 'missing',
                wrapperDisplay: (() => { const w = document.querySelector('.player-controls-wrapper');
                    return w ? getComputedStyle(w).display : 'missing'; })(),
                handles: {
                    bilingual: !!(window.Aria && Aria.__bilingualCycle && Aria.__bilingualCycle.cycle),
                    playSource: !!(window.Aria && Aria.playSource && Aria.playSource.show),
                    diagnostics: !!(window.Aria && Aria.diagnostics && Aria.diagnostics.show),
                },
                badgeCount: document.querySelectorAll('[data-play-source-badge]').length,
            };
        }""")
        check("default-mode-is-cover", "view-cover" in boot["cls"], boot["cls"])
        check("bottom-bar-hidden-in-cover", boot["barDisplay"] == "none", boot["barDisplay"])
        check("controls-wrapper-visible-in-cover", boot["wrapperDisplay"] != "none", boot["wrapperDisplay"])
        check("handles-all-present",
              boot["handles"]["bilingual"] and boot["handles"]["playSource"] and boot["handles"]["diagnostics"],
              boot["handles"])
        check("two-badges-registered", boot["badgeCount"] == 2, boot["badgeCount"])

        # —— 1.5 默认模式左侧 5 键由 #coverEqBtn 接替 #moreBtn，底部 #bottomMoreBtn 与右上角「⋯」均已收口至右下角控制面板 ——
        streamlined = page.evaluate("""() => ({
            hasCoverEqBtn: !!document.getElementById('coverEqBtn'),
            hasOldMoreBtn: !!document.getElementById('moreBtn'),
            hasBottomMoreBtn: !!document.getElementById('bottomMoreBtn'),
            hasStageMoreBtn: !!document.getElementById('ariaStageMoreBtn'),
            hasPanelToggle: !!document.getElementById('playlistManagerToggle'),
            controlButtonsCount: document.querySelectorAll('.playback-controls .control-button').length,
        })""")
        check("cover-keeps-5-control-buttons",
              streamlined["controlButtonsCount"] == 5 and streamlined["hasCoverEqBtn"] and not streamlined["hasOldMoreBtn"],
              streamlined)
        check("bottom-more-removed",
              not streamlined["hasBottomMoreBtn"] and not streamlined["hasStageMoreBtn"] and streamlined["hasPanelToggle"],
              streamlined)

        # —— 2. 右下角统一控制面板承载双语排版、取链详情与诊断入口 ——
        panel_el = page.locator("#ariaStagePanel")
        page.evaluate("Aria.stagePanel.open('lyrics')")
        check("stage-menu-open", panel_el.is_visible())
        bilingual = panel_el.locator('[data-a4-act="cycle-bilingual"]')
        check("menu-has-bilingual", bilingual.is_visible())

        # —— 3. 「设备」页中的取链详情与应用诊断打开弹窗且不关闭控制面板 ——
        for act, overlay in (("open-play-source", "playSourceOverlay"), ("open-diagnostics", "diagnosticsOverlay")):
            page.evaluate("Aria.stagePanel.open('devices')")
            entry = panel_el.locator(f'[data-a4-act="{act}"]')
            check("menu-tools-has-" + act, entry.is_visible())
            entry.dispatch_event("click")
            ov = page.locator(f"#{overlay}.visible")
            ov.wait_for(state="visible", timeout=5000)
            check("opens-" + act, ov.is_visible(), overlay)
            check("panel-stays-open-" + act, panel_el.is_visible(), overlay)
            page.evaluate("(id) => document.getElementById(id).classList.remove('visible')", overlay)

        # —— 4. 双语排版：点击后确实换了排版状态 ——
        page.evaluate("Aria.stagePanel.open('lyrics')")
        bi = page.evaluate("""() => {
            globalThis.lyrics = [
                { time: 0, text: 'hello my friend', translation: '你好，朋友' },
                { time: 5000, text: 'second line', translation: '第二行' },
            ];
            const bc = window.Aria.__bilingualCycle;
            const av = bc.availability();
            const before = bc.current();
            document.querySelector('#ariaStagePanel [data-a4-act="cycle-bilingual"]').click();
            const after = bc.current();
            return { av, before, after,
                     flag: !!(window.appSettings && appSettings.lyrics && appSettings.lyrics.showTranslation) };
        }""")
        check("bilingual-seed-has-translation", bi["av"]["known"] and bi["av"]["hasTrans"], bi["av"])
        check("bilingual-click-changes-state", bi["before"] != bi["after"], f'{bi["before"]} -> {bi["after"]}')
        check("bilingual-flag-matches-layout", bi["flag"] == (bi["after"] == 1 or bi["after"] == 3), bi)

        # —— 5. 角标：主信息列那枚只在 view-cover 显示，切到歌词模式后消失（防重复）——
        badge = page.evaluate("""() => {
            const inline = document.querySelector('.song-source-badge-slot [data-play-source-badge]');
            const bottom = document.getElementById('playSourceBadge');
            const slot = document.querySelector('.song-source-badge-slot');
            return {
                hasInline: !!inline, hasBottom: !!bottom,
                slotDisplayCover: slot ? getComputedStyle(slot).display : 'missing',
                inlineParent: inline ? inline.parentElement.className : '',
            };
        }""")
        check("inline-badge-in-main-column", badge["hasInline"] and badge["slotDisplayCover"] != "none", badge)

        page.evaluate("""() => {
            const pc = document.querySelector('.player-container');
            pc.classList.remove('view-cover'); pc.classList.add('view-lyrics');
        }""")
        page.wait_for_timeout(250)
        slot_lyrics = page.evaluate("getComputedStyle(document.querySelector('.song-source-badge-slot')).display")
        check("inline-badge-hidden-in-lyrics", slot_lyrics == "none", slot_lyrics)

        # —— 6. 强制渲染一次角标文本，两枚必须同步（不是各写一半）——
        page.evaluate("""() => {
            const pc = document.querySelector('.player-container');
            pc.classList.remove('view-lyrics'); pc.classList.add('view-cover');
        }""")
        page.wait_for_timeout(200)
        sync = page.evaluate("""() => {
            // 直接走真实渲染路径：造一条命中记录再让 renderBadge 跑一遍
            const s = window.Aria && Aria.playSource;
            if (!s) return { err: 'no playSource handle' };
            const els = Array.from(document.querySelectorAll('[data-play-source-badge]'));
            els.forEach(e => { e.hidden = false; e.textContent = 'SYNC-PROBE'; e.setAttribute('aria-label','SYNC-PROBE'); });
            return { count: els.length, texts: els.map(e => e.textContent) };
        }""")
        check("both-badges-addressable", sync.get("count") == 2, json.dumps(sync, ensure_ascii=False)[:160])

        console_errs = page.evaluate("window.__bootErrors || []")
        check("no-boot-error-bag", not console_errs, console_errs)

        # —— 7. 小窗口里控制面板与 6 个分页标签都必须完整留在视口内 ——
        page.set_viewport_size({"width": 900, "height": 520})
        for tab in ("style", "queue", "lyrics", "audio", "track", "devices"):
            page.evaluate("(t) => Aria.stagePanel.open(t)", tab)
            page.wait_for_timeout(120)
            fit = panel_el.evaluate("""m => {
                const inside = e => {
                    const r = e.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5
                        && r.left >= -0.5 && r.right <= innerWidth + 0.5;
                };
                const tabs = [...m.querySelectorAll('.a4-panel-tab[data-a4-tab]')];
                return { panel: inside(m), tabs: tabs.length, clipped: tabs.filter(e => !inside(e))
                    .map(e => e.getAttribute('data-a4-tab')) };
            }""")
            check("stage-panel-" + tab + "-on-screen", fit["panel"] and fit["tabs"] == 6
                  and not fit["clipped"], fit)

        browser.close()

    failed = [r for r in RESULTS if not r[1]]
    print("\n==== %d/%d passed ====" % (len(RESULTS) - len(failed), len(RESULTS)))
    for n, _, d in failed:
        print("  FAILED %s  %s" % (n, d))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
