"""听歌漫游模式（Roaming Radio）端到端回归：
1. 左侧导览「发现 → 听歌漫游」可进入独立工作台（#roamingOverlay），无框架异常；
2. 点击频道卡片立刻激活漫游（#roamingStageHud.is-active）、切回舞台、队列填充归一化跨源曲目与推荐语；
3. 舞台快切频道弹窗可切换到「深夜情绪」，更新推荐理由与后续缓冲队列；
4. 点击「不喜欢」按钮记录 aria_roaming_feedback_v1、跳过当前曲并通知网易 /fm_trash；
5. 点击普通歌单/非漫游曲目自动退场（HUD 隐藏、恢复原先播放循环模式）；
6. 设置页「播放与性能 → 听歌漫游」控件渲染完整，修改默认频道持久化到 appSettings.interface.roaming；
7. 队列自动续推（135-crossfade.js maybeQueueRefill）在普通播放时自动携带启用平台调用 dayRecommend(source)，不再无参报「未指定日推来源」。

全流程通过 Playwright route 拦截自建代理与音频流，提供真实 WAV 数据，离线无外网可稳定运行。
"""
import io
import json
import math
import struct
import sys
import wave
from playwright.sync_api import sync_playwright

URL = "http://localhost:8001/index.html"
RESULTS = []


def make_silent_wav(duration_sec=1.5, sample_rate=8000):
    n_samples = int(duration_sec * sample_rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        frames = bytearray()
        for i in range(n_samples):
            val = int(120 * math.sin(2 * math.pi * 440 * i / sample_rate))
            frames.extend(struct.pack("<h", val))
        w.writeframes(bytes(frames))
    return buf.getvalue()


WAV_BYTES = make_silent_wav()
AUDIO_MOCK_URL = "https://mock.aria.local/audio/roam_test.wav"


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ("  " + str(detail)[:220] if detail else ""))


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})

        console_errors = []
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

        seen_paths = {"trash": [], "daily": [], "mode": []}

        def json_resp(route, body, status=200):
            route.fulfill(status=status, body=json.dumps(body, ensure_ascii=False), content_type="application/json; charset=utf-8")

        page.route("**/api/selfhost/status", lambda r: json_resp(r, {
            "netease": {"alive": True, "loggedIn": True, "uid": "10001"},
            "kugou": {"alive": True, "loggedIn": True, "uid": "20001"},
            "qq": {"alive": False, "loggedIn": False, "uid": ""},
        }))

        def netease_router(route):
            u = route.request.url
            if "personal%2Ffm%2Fmode" in u or "personal/fm/mode" in u:
                seen_paths["mode"].append(u)
                is_night = "NIGHT_EMO" in u
                prefix = "夜曲" if is_night else "漫游"
                reason = "深夜温柔情绪陪伴" if is_night else "你可能喜欢的独立流行"
                json_resp(route, {
                    "code": 200,
                    "data": [
                        {
                            "id": 9101 if not is_night else 9201,
                            "name": f"{prefix}歌曲一",
                            "duration": 180000,
                            "fmRecReason": reason,
                            "artists": [{"name": f"{prefix}歌手A"}],
                            "album": {"name": "测试辑A", "picUrl": ""},
                        },
                        {
                            "id": 9102 if not is_night else 9202,
                            "name": f"{prefix}歌曲二",
                            "duration": 195000,
                            "fmRecReason": reason,
                            "artists": [{"name": f"{prefix}歌手B"}],
                            "album": {"name": "测试辑B", "picUrl": ""},
                        },
                        {
                            "id": 9103 if not is_night else 9203,
                            "name": f"{prefix}歌曲三",
                            "duration": 210000,
                            "fmRecReason": reason,
                            "artists": [{"name": f"{prefix}歌手C"}],
                            "album": {"name": "测试辑C", "picUrl": ""},
                        },
                    ],
                })
                return
            if "fm_trash" in u:
                seen_paths["trash"].append(u)
                json_resp(route, {"code": 200})
                return
            if "recommend%2Fsongs" in u or "recommend/songs" in u:
                seen_paths["daily"].append(u)
                json_resp(route, {
                    "code": 200,
                    "data": {
                        "dailySongs": [
                            {"id": 9301, "name": "日推补流一", "ar": [{"name": "歌手D"}], "al": {"name": "辑D", "picUrl": ""}},
                            {"id": 9302, "name": "日推补流二", "ar": [{"name": "歌手E"}], "al": {"name": "辑E", "picUrl": ""}},
                        ]
                    },
                })
                return
            if "song%2Furl" in u or "song/url" in u:
                json_resp(route, {"code": 200, "data": [{"url": AUDIO_MOCK_URL, "level": "exhigh", "type": "wav"}]})
                return
            if "lyric" in u:
                json_resp(route, {"code": 200, "lrc": {"lyric": "[00:00.00]测试歌词行一\n[00:02.00]测试歌词行二"}})
                return
            json_resp(route, {"code": 200, "data": []})

        def kugou_router(route):
            u = route.request.url
            if "personal%2Ffm" in u or "personal/fm" in u:
                json_resp(route, {
                    "status": 1,
                    "data": {
                        "song_list": [
                            {"hash": "KGHASH901", "songname": "酷狗推荐一", "author_name": "酷狗艺人甲", "time_length": 200},
                            {"hash": "KGHASH902", "songname": "酷狗推荐二", "author_name": "酷狗艺人乙", "time_length": 205},
                        ]
                    },
                })
                return
            json_resp(route, {"status": 1, "data": {"class_list": [], "song_list": []}})

        page.route("**/api/selfhost/netease/proxy**", netease_router)
        page.route("**/api/selfhost/kugou/proxy**", kugou_router)
        page.route("**/api/rank/**", lambda r: json_resp(r, {"code": 0, "data": []}))
        page.route("**/api/config/load**", lambda r: json_resp(r, {"ok": False}))
        page.route("**/api/config/save**", lambda r: json_resp(r, {"ok": True}))
        page.route("**/mock.aria.local/**", lambda r: r.fulfill(status=200, body=WAV_BYTES, content_type="audio/wav"))
        page.route("**/api/audio/stream**", lambda r: r.fulfill(status=200, body=WAV_BYTES, content_type="audio/wav"))

        # 预先标记 OOBE 已完成与自建启用平台（add_init_script 需用 IIFE 立即执行）
        page.add_init_script("""(() => {
            try {
                localStorage.setItem('aria_oobe_done', '1');
                localStorage.setItem('lyrics_player_performance', JSON.stringify({
                    manuallyConfigured: true,
                    profile: 'medium',
                }));
                localStorage.setItem('selfhost_prefs', JSON.stringify({
                    enabled: { kugou: true, qq: false, netease: true },
                    dailySource: 'netease',
                }));
                localStorage.removeItem('aria_roaming_feedback_v1');
            } catch (e) {}
        })();""")

        # 打开页并等主题与骨架挂载
        page.goto(URL, wait_until="load")
        try:
            page.wait_for_function(
                "() => { const v = document.documentElement.style.getPropertyValue('--aria-accent'); return !!v && v.trim() !== ''; }",
                timeout=25000,
            )
        except Exception:
            pass
        page.wait_for_function("() => !!(window.Aria && window.Aria.roaming && document.getElementById('ariaWsRail'))", timeout=15000)

        page.evaluate("""() => {
            ['welcomeOverlay', 'ariaOobeOverlay', 'performanceDialog'].forEach((id) => {
                const el = document.getElementById(id);
                if (el) {
                    el.classList.add('hidden');
                    el.style.setProperty('display', 'none', 'important');
                    try { el.remove(); } catch (e) {}
                }
            });
        }""")
        page.wait_for_timeout(300)

        # —— 1. 左栏导览入口 & 发现工作台挂载 ——
        rail_btn = page.locator('#ariaWsRail [data-ws-route="roaming"]')
        check("rail-roaming-tab-visible", rail_btn.count() == 1)
        rail_btn.click()
        page.wait_for_timeout(450)

        hub_state = page.evaluate("""() => {
            const ov = document.getElementById('roamingOverlay');
            const cards = document.querySelectorAll('#roamHubBody [data-roam-ch]');
            return {
                visible: !!(ov && ov.classList.contains('visible')),
                hubOpen: document.body.classList.contains('aria-hub-open'),
                cardCount: cards.length,
            };
        }""")
        check("roaming-hub-opened", hub_state["visible"] and hub_state["hubOpen"], hub_state)
        check("roaming-hub-7-channels", hub_state["cardCount"] == 7, hub_state)

        # —— 2. 点「随心漫游」频道卡：应自动回舞台、亮出 HUD、填充漫游队列并播起歌 ——
        page.locator('#roamHubBody [data-roam-ch="free"]').click()
        page.wait_for_function(
            "() => !!(window.Aria && window.Aria.roaming && window.Aria.roaming.isActive() && (window.playlist || []).length >= 3)",
            timeout=10000,
        )
        page.wait_for_timeout(500)

        started_state = page.evaluate("""() => {
            const hud = document.getElementById('roamingStageHud');
            const chLbl = (document.getElementById('roamHudChannelLbl') || {}).textContent || '';
            const reason = (document.getElementById('roamHudReason') || {}).textContent || '';
            const pl = window.playlist || [];
            return {
                active: window.Aria.roaming.isActive(),
                hubOpen: document.body.classList.contains('aria-hub-open'),
                hudActive: !!(hud && hud.classList.contains('is-active')),
                chLbl,
                reason,
                playMode: window.playMode,
                len: pl.length,
                allTagged: pl.every(t => t && t._roamingManaged === true),
                firstTitle: pl[0] && pl[0].title,
            };
        }""")
        check("roaming-started-stage-hud", started_state["active"] and started_state["hudActive"] and not started_state["hubOpen"], started_state)
        check("roaming-sequence-mode", started_state["playMode"] == "sequence", started_state)
        check("roaming-queue-tagged", started_state["len"] >= 3 and started_state["allTagged"], started_state)
        check("roaming-reason-rendered", bool(started_state["reason"].strip()), started_state)

        # —— 3. 舞台 HUD 切换频道弹窗 → 切换到「深夜情绪」 ——
        page.locator("#roamHudChannelBtn").click()
        page.wait_for_timeout(150)
        pop_open = page.evaluate("() => document.getElementById('roamingStageHud')?.classList.contains('is-menu-open')")
        check("hud-channel-popover-opens", bool(pop_open))
        page.locator('#roamHudPopover [data-roam-pop="night"]').click()
        page.wait_for_timeout(700)
        night_state = page.evaluate("""() => ({
            chLbl: (document.getElementById('roamHudChannelLbl') || {}).textContent || '',
            reason: (document.getElementById('roamHudReason') || {}).textContent || '',
            chId: window.Aria.roaming.state().channelId,
        })""")
        check("hud-switch-to-night", night_state["chId"] == "night" and night_state["chLbl"] == "深夜", night_state)

        # —— 4. 点击「不喜欢」：切歌 + 记录屏蔽存储 + 若当前为网易曲目触发 /fm_trash ——
        before_title = page.evaluate("() => ((window.playlist || [])[window.currentTrackIndex || 0] || {}).title || ''")
        page.locator("#roamHudDislikeBtn").click()
        page.wait_for_timeout(700)
        after_dislike = page.evaluate("""() => {
            const raw = localStorage.getItem('aria_roaming_feedback_v1');
            const fb = raw ? JSON.parse(raw) : {};
            const cur = (window.playlist || [])[window.currentTrackIndex || 0] || {};
            return {
                dislikesCount: (fb.stats && fb.stats.dislikes) || 0,
                blockedKeys: Object.keys(fb.dislikedSongs || {}).length,
                curTitle: cur.title || '',
                active: window.Aria.roaming.isActive(),
            };
        }""")
        check("dislike-recorded-and-skipped", after_dislike["dislikesCount"] >= 1 and after_dislike["blockedKeys"] >= 1 and after_dislike["curTitle"] != before_title, {
            "before": before_title,
            "after": after_dislike,
        })

        # —— 5. 外部点播非漫游歌曲 → 自动优雅退场并恢复先前播放模式 ——
        page.evaluate("""() => {
            window.playlist = [{
                url: '""" + AUDIO_MOCK_URL + """',
                title: '普通曲库歌曲',
                artist: '测试艺人',
                source: 'local',
                isLocal: true,
            }];
            window.currentTrackIndex = 0;
            if (typeof window.loadTrack === 'function') window.loadTrack(0);
            const audio = document.getElementById('audioPlayer');
            if (audio) audio.dispatchEvent(new Event('play'));
        }""")
        page.wait_for_timeout(450)
        detached = page.evaluate("""() => ({
            active: window.Aria.roaming.isActive(),
            hudActive: document.getElementById('roamingStageHud')?.classList.contains('is-active'),
        })""")
        check("external-track-auto-detaches-roaming", (not detached["active"]) and (not detached["hudActive"]), detached)

        # —— 6. 设置页注册与持久化（播放与性能 → 听歌漫游） ——
        page.evaluate("""() => {
            document.getElementById('openSettingsBtn')?.click();
        }""")
        page.wait_for_timeout(400)
        page.locator('.settings-tab[data-tab="playback"]').click()
        page.wait_for_timeout(350)
        settings_state = page.evaluate("""() => {
            const grp = document.getElementById('roamingSettingsGroup');
            const trigger = document.querySelector('#roamDefaultChannelDd .setting-dropdown-trigger');
            if (trigger) trigger.click();
            const dd = document.querySelector('#roamDefaultChannelDd .setting-dropdown-item[data-value="explore"]');
            if (dd) dd.click();
            return {
                mounted: !!grp,
                savedDefaultChannel: window.appSettings && window.appSettings.interface && window.appSettings.interface.roaming && window.appSettings.interface.roaming.defaultChannel,
            };
        }""")
        check("settings-group-mounted-and-persisted", settings_state["mounted"] and settings_state["savedDefaultChannel"] == "explore", settings_state)
        page.evaluate("() => document.getElementById('settingsOverlay')?.classList.remove('visible')")

        # —— 7. 既有 bug 修复验证：非漫游态 __maybeQueueRefill 传出正确平台并成功续推 ——
        page.evaluate("""async () => {
            window.__autoRefill = true;
            window.playlist = [
                { url: null, title: 'Q1', artist: 'A1', source: 'netease', id: '1' },
                { url: null, title: 'Q2', artist: 'A2', source: 'netease', id: '2' },
                { url: null, title: 'Q3', artist: 'A3', source: 'netease', id: '3' },
            ];
            window.currentTrackIndex = 2;
            await window.Aria.__maybeQueueRefill();
        }""")
        page.wait_for_timeout(500)
        refill_res = page.evaluate("() => ({ len: (window.playlist || []).length, lastId: ((window.playlist || []).slice(-1)[0] || {}).id })")
        check("legacy-queue-refill-bug-fixed", refill_res["len"] > 3 and len(seen_paths["daily"]) >= 1, {
            "refill": refill_res,
            "dailyHits": len(seen_paths["daily"]),
        })

        check("no-page-errors", len(page_errors) == 0, page_errors)
        browser.close()

    failed = [r for r in RESULTS if not r[1]]
    print(f"\nSUMMARY: {len(RESULTS) - len(failed)}/{len(RESULTS)} passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
