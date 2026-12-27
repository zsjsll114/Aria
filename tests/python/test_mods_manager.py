"""mods_manager.py 单元测试：静态 CSS 安全审查、Zip-Slip 防护、SHA-256 校验、L2+ 布局与脚本模组、启停/参数/导出与零服务器目录。"""
import base64
import hashlib
import io
import json
import os
import tempfile
import unittest
import zipfile
from unittest import mock

import mods_manager


def _make_zip(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
        for name, content in files.items():
            zf.writestr(name, content if isinstance(content, bytes) else content.encode('utf-8'))
    return buf.getvalue()


def _install_demo_visualizer(mod_id, mode_id, name):
    z = _make_zip({
        'manifest.json': json.dumps({
            'ariaMod': 1,
            'id': mod_id,
            'name': name,
            'version': '1.0.0',
            'author': 'Unit Test',
            'kind': 'visualizer',
            'visualizer': {
                'modeId': mode_id,
                'label': name,
                'entry': 'visualizer.html',
                'settingsSchema': [
                    {'key': 'density', 'label': '密度', 'type': 'range', 'min': 10, 'max': 200, 'default': 80},
                ],
            },
        }),
        'visualizer.html': '<!doctype html><html><body><canvas id="c"></canvas></body></html>',
    })
    return mods_manager.install_local_file(f'{mod_id}.aria-mod.zip', base64.b64encode(z).decode('ascii'))


def _install_demo_appearance(mod_id, name, accent='#ff9900'):
    z = _make_zip({
        'manifest.json': json.dumps({
            'ariaMod': 1,
            'id': mod_id,
            'name': name,
            'version': '1.0.0',
            'author': 'Unit Test',
            'kind': 'appearance',
            'tokens': {'--aria-accent': accent},
            'styles': ['theme.css'],
        }),
        'theme.css': '.mm-card { border-radius: 12px; }',
    })
    return mods_manager.install_local_file(f'{mod_id}.aria-mod.zip', base64.b64encode(z).decode('ascii'))


class TestModsManager(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_inst = mods_manager.INSTALLED_MODS_DIR
        self._orig_state = mods_manager.STATE_PATH
        self._orig_cat_cache = mods_manager.CATALOG_CACHE_PATH
        mods_manager.INSTALLED_MODS_DIR = os.path.join(self._tmp.name, 'mods_installed')
        mods_manager.STATE_PATH = os.path.join(self._tmp.name, 'mods_state.json')
        mods_manager.CATALOG_CACHE_PATH = os.path.join(self._tmp.name, 'mods_catalog_cache.json')
        mods_manager._CATALOG_CACHE['data'] = None

    def tearDown(self):
        mods_manager.INSTALLED_MODS_DIR = self._orig_inst
        mods_manager.STATE_PATH = self._orig_state
        mods_manager.CATALOG_CACHE_PATH = self._orig_cat_cache
        mods_manager._CATALOG_CACHE['data'] = None
        self._tmp.cleanup()

    def test_validate_css_safety_blocks_exfil_and_allows_safe_css(self):
        ok, errs = mods_manager.validate_css_safety('.hp-card { border-radius: 6px; color: var(--aria-accent); }')
        self.assertTrue(ok)
        self.assertEqual(errs, [])

        bad_cases = [
            '@import url("https://evil.example/a.css");',
            '.x { background: url(https://evil.example/track.png); }',
            '.x { background: url(//evil.example/track.png); }',
            '.x { width: expression(alert(1)); }',
            '.x { background: url(javascript:alert(1)); }',
            '.x { background: url(data:text/html;base64,PHNjcmlwdD4=); }',
        ]
        for css in bad_cases:
            ok2, errs2 = mods_manager.validate_css_safety(css)
            self.assertFalse(ok2, f'Expected rejection for: {css}')
            self.assertTrue(len(errs2) > 0)

    def test_curated_flagship_mods_and_catalog_load_cleanly(self):
        res = mods_manager.list_mods()
        self.assertTrue(res['ok'])
        by_id = {m['id']: m for m in res['mods']}
        self.assertIn('google-material-ui', by_id)
        self.assertIn('ios26-liquid-glass', by_id)
        self.assertIn('aria-original-ui', by_id)
        self.assertIn('google-minimal', by_id)

        # 默认未开启其他外观模组时，原生外观模组自动标记为生效中
        orig = by_id['aria-original-ui']
        self.assertTrue(orig['nativeBaseline'])
        self.assertTrue(orig['enabled'])

        # 旗舰 Google Material 3 & iOS 26 Liquid Glass 均具备 L2+ 布局重构、受管脚本与可调参数
        for flagship_id in ('google-material-ui', 'ios26-liquid-glass'):
            m = by_id[flagship_id]
            self.assertFalse(m['enabled'])
            self.assertEqual(m['tier'], 'L2+')
            self.assertTrue(m['hasLayout'])
            self.assertTrue(m['hasScript'])
            self.assertGreaterEqual(len(m['settingsSchema']), 5)
            self.assertEqual(m['cssErrors'], [])

        # 官方目录走「宁精勿滥」精选路线（含 Folia 社区提取的 Tempera & Verse 默认开启）
        # 离线模拟：远程官方源不可达时仍能回退 builtin-starter 并返回完整 5 个内置模组
        with mock.patch.object(mods_manager.urllib.request, 'urlopen', side_effect=OSError('offline')):
            cat = mods_manager.fetch_catalog(force=True)
        self.assertTrue(cat['ok'])
        reg_ids = {r['id'] for r in cat['registries']}
        self.assertIn('builtin-starter', reg_ids)
        self.assertIn('aria-compound-official', reg_ids)
        cat_ids = {m['id'] for m in cat['mods']}
        self.assertIn('google-material-ui', cat_ids)
        self.assertIn('ios26-liquid-glass', cat_ids)
        self.assertIn('aria-original-ui', cat_ids)
        self.assertIn('folia-tempera', cat_ids)
        self.assertIn('folia-verse', cat_ids)

        # Folia 提取模组：默认开启、标明来源、支持独立启停且不污染 L3-A 沙箱视觉器列表
        for fid, expect_mode in (('folia-tempera', 'tempera'), ('folia-verse', 'pv')):
            fm = by_id[fid]
            self.assertTrue(fm['defaultEnabled'])
            self.assertTrue(fm['enabled'])
            self.assertEqual(fm['kind'], 'visualizer')
            self.assertIn('Folia', fm['name'])
            self.assertIn('Folia', fm['description'])
            self.assertEqual(fm['visualizer']['modeId'], expect_mode)

        r_off = mods_manager.toggle_mod('folia-tempera', False)
        self.assertTrue(r_off['ok'])
        bv_off = {b['id']: b['enabled'] for b in r_off['bundle']['builtinVisualizers']}
        self.assertFalse(bv_off['folia-tempera'])
        self.assertTrue(bv_off['folia-verse'])

        r_on = mods_manager.toggle_mod('folia-tempera', True)
        self.assertTrue(r_on['ok'])
        bv_on = {b['id']: b['enabled'] for b in r_on['bundle']['builtinVisualizers']}
        self.assertTrue(bv_on['folia-tempera'])

    def test_material_ui_l2plus_settings_and_original_ui_restore_preserves_visualizers(self):
        # 安装一个临时 L3-A 歌词视觉器用于验证跨层共存
        r_vis = _install_demo_visualizer('unit-vis-star', 'mod_unit_star', 'Unit Star')
        self.assertTrue(r_vis['ok'])
        mods_manager.toggle_mod('unit-vis-star', True)

        # 开启旗舰 Google Material 3 Expressive（L2+：含 css / script / layout / settings）
        r_mat = mods_manager.toggle_mod('google-material-ui', True)
        self.assertTrue(r_mat['ok'])
        self.assertEqual([m['id'] for m in r_mat['bundle']['appearanceMods']], ['google-material-ui'])
        app_payload = r_mat['bundle']['appearanceMods'][0]
        self.assertTrue(app_payload['css'])
        self.assertTrue(app_payload['script'])
        self.assertEqual(app_payload['layout']['railMode'], 'm3-drawer')
        self.assertEqual(app_payload['settings']['scheme'], 'dynamic-dark')
        self.assertEqual(app_payload['settings']['motionScheme'], 'expressive')
        self.assertEqual(app_payload['settings']['artworkShape'], 'cookie-12')
        self.assertEqual(app_payload['settings']['toolbarStyle'], 'vibrant')
        self.assertTrue(app_payload['settings']['wavyProgress'])
        self.assertEqual({v['modeId'] for v in r_mat['bundle']['visualizers']}, {'mod_unit_star'})

        # 实时切换 Material 3 Expressive 外观参数（浅色模式 + 88px M3 Rail + 四叶草封面）
        r_cfg = mods_manager.update_mod_settings('google-material-ui', {
            'scheme': 'light',
            'railLayout': 'm3-rail',
            'bottomDock': 'docked',
            'artworkShape': 'clover',
            'motionScheme': 'standard',
        })
        self.assertTrue(r_cfg['ok'])
        app_payload2 = r_cfg['bundle']['appearanceMods'][0]
        self.assertEqual(app_payload2['settings']['scheme'], 'light')
        self.assertEqual(app_payload2['settings']['railLayout'], 'm3-rail')
        self.assertEqual(app_payload2['settings']['bottomDock'], 'docked')
        self.assertEqual(app_payload2['settings']['artworkShape'], 'clover')
        self.assertEqual(app_payload2['settings']['motionScheme'], 'standard')

        by_id = {m['id']: m for m in mods_manager.list_mods()['mods']}
        self.assertTrue(by_id['google-material-ui']['enabled'])
        self.assertFalse(by_id['aria-original-ui']['enabled'])

        # 切换到旗舰 iOS 26 Liquid Glass：互斥替换 Material 3，并可热调色系与悬浮导轨形态
        r_ios = mods_manager.toggle_mod('ios26-liquid-glass', True)
        self.assertTrue(r_ios['ok'])
        self.assertEqual([m['id'] for m in r_ios['bundle']['appearanceMods']], ['ios26-liquid-glass'])
        ios_p = r_ios['bundle']['appearanceMods'][0]
        self.assertEqual(ios_p['layout']['railMode'], 'floating-sidebar')
        self.assertEqual(ios_p['layout']['bottomBarStyle'], 'apple-pill')
        r_ios_cfg = mods_manager.update_mod_settings('ios26-liquid-glass', {
            'glassTone': 'apple-light',
            'opticsLevel': 'prism',
            'railStyle': 'floating-rail',
            'bottomDock': 'glass-dock',
        })
        self.assertTrue(r_ios_cfg['ok'])
        ios_p2 = r_ios_cfg['bundle']['appearanceMods'][0]
        self.assertEqual(ios_p2['settings']['glassTone'], 'apple-light')
        self.assertEqual(ios_p2['settings']['opticsLevel'], 'prism')
        self.assertEqual(ios_p2['settings']['railStyle'], 'floating-rail')

        # 切换到「Aria 原生液态玻璃」模组：清空 L2/L2+ 覆盖但完整保留 L3-A 歌词视觉器
        r_orig = mods_manager.toggle_mod('aria-original-ui', True)
        self.assertTrue(r_orig['ok'])
        self.assertEqual(r_orig['bundle']['appearanceMods'], [])
        self.assertEqual({v['modeId'] for v in r_orig['bundle']['visualizers']}, {'mod_unit_star'})
        by_id2 = {m['id']: m for m in mods_manager.list_mods()['mods']}
        self.assertFalse(by_id2['google-material-ui']['enabled'])
        self.assertFalse(by_id2['ios26-liquid-glass']['enabled'])
        self.assertTrue(by_id2['aria-original-ui']['enabled'])

    def test_toggle_appearance_exclusivity_and_visualizer_coexistence(self):
        self.assertTrue(_install_demo_appearance('unit-theme-a', 'Unit Theme A', '#38bdf8')['ok'])
        self.assertTrue(_install_demo_appearance('unit-theme-b', 'Unit Theme B', '#f472b6')['ok'])
        self.assertTrue(_install_demo_visualizer('unit-vis-a', 'mod_unit_a', 'Unit Vis A')['ok'])
        self.assertTrue(_install_demo_visualizer('unit-vis-b', 'mod_unit_b', 'Unit Vis B')['ok'])

        r1 = mods_manager.toggle_mod('unit-theme-a', True)
        self.assertTrue(r1['ok'])
        self.assertEqual([m['id'] for m in r1['bundle']['appearanceMods']], ['unit-theme-a'])

        # 启用第二个 L2 外观模组时自动互斥替换第一个，防止整页 CSS 互相冲突
        r2 = mods_manager.toggle_mod('unit-theme-b', True)
        self.assertTrue(r2['ok'])
        self.assertEqual([m['id'] for m in r2['bundle']['appearanceMods']], ['unit-theme-b'])

        # L3-A 沙箱歌词样式支持同时启用多个
        r3 = mods_manager.toggle_mod('unit-vis-a', True)
        r4 = mods_manager.toggle_mod('unit-vis-b', True)
        self.assertTrue(r3['ok'] and r4['ok'])
        vis_modes = {v['modeId'] for v in r4['bundle']['visualizers']}
        self.assertEqual(vis_modes, {'mod_unit_a', 'mod_unit_b'})

        # 调节 L3-A 声明式参数并生效
        sr = mods_manager.update_mod_settings('unit-vis-a', {'density': 150})
        self.assertTrue(sr['ok'])
        star_v = next(v for v in sr['bundle']['visualizers'] if v['id'] == 'unit-vis-a')
        self.assertEqual(star_v['settings']['density'], 150)

        # 安全模式一键重置清空全部启用态
        rr = mods_manager.safe_reset_all()
        self.assertTrue(rr['ok'])
        self.assertEqual(rr['bundle']['appearanceMods'], [])
        self.assertEqual(rr['bundle']['visualizers'], [])

    def test_install_local_zip_with_security_checks_and_uninstall(self):
        # 1. Zip-Slip 拦截
        evil_zip = _make_zip({
            '../escape.txt': 'bad',
            'manifest.json': json.dumps({'id': 'bad-mod', 'name': 'Bad'}),
        })
        r_evil = mods_manager.install_local_file('bad.aria-mod.zip', base64.b64encode(evil_zip).decode('ascii'))
        self.assertFalse(r_evil['ok'])
        self.assertIn('Zip-Slip', r_evil['err'])

        # 2. CSS 外链拦截（不落盘）
        bad_css_zip = _make_zip({
            'demo/manifest.json': json.dumps({
                'id': 'bad-css-mod',
                'name': 'Bad CSS',
                'kind': 'appearance',
                'styles': ['a.css'],
            }),
            'demo/a.css': 'body { background: url(https://tracker.invalid/px.png); }',
        })
        r_css = mods_manager.install_local_file('badcss.zip', base64.b64encode(bad_css_zip).decode('ascii'))
        self.assertFalse(r_css['ok'])
        self.assertFalse(os.path.exists(os.path.join(mods_manager.INSTALLED_MODS_DIR, 'bad-css-mod')))

        # 3. 声明不存在的 script 必须拦截
        bad_sc_zip = _make_zip({
            'manifest.json': json.dumps({
                'id': 'missing-script-mod',
                'name': 'Missing Script',
                'kind': 'appearance',
                'script': 'missing.js',
            }),
        })
        r_sc = mods_manager.install_local_file('badsc.zip', base64.b64encode(bad_sc_zip).decode('ascii'))
        self.assertFalse(r_sc['ok'])
        self.assertIn('交互脚本', r_sc['err'])

        # 4. 合法 L2+ 复合包安装（剥离外层目录）+ SHA-256 校验 + 导出 + 卸载
        good_zip = _make_zip({
            'repo-main/manifest.json': json.dumps({
                'ariaMod': 1,
                'id': 'unit-custom-mod',
                'name': 'Unit Custom Mod',
                'version': '2.0.0',
                'author': 'Tester',
                'kind': 'appearance',
                'tokens': {'--aria-accent': '#ff9900'},
                'layout': {'railMode': 'm3-rail', 'bottomBarStyle': 'floating-pill'},
                'styles': ['style.css'],
                'script': 'mod.js',
            }),
            'repo-main/style.css': '.mm-card { border-radius: 10px; }',
            'repo-main/mod.js': 'ctx.setAttr("data-aria-mod-custom", "1");',
        })
        r_ok = mods_manager.install_local_file('good.aria-mod.zip', base64.b64encode(good_zip).decode('ascii'))
        self.assertTrue(r_ok['ok'])
        self.assertEqual(r_ok['id'], 'unit-custom-mod')

        # 远程 SHA-256 不匹配必须拒收
        class _FakeResp:
            def __init__(self, b):
                self._b = b
            def read(self, n=-1):
                return self._b
            def __enter__(self):
                return self
            def __exit__(self, *a):
                return False

        with mock.patch('urllib.request.urlopen', return_value=_FakeResp(good_zip)):
            r_bad_sha = mods_manager.install_remote_mod('https://example.invalid/mod.zip', sha256='0' * 64)
            self.assertFalse(r_bad_sha['ok'])
            self.assertIn('SHA-256', r_bad_sha['err'])

            good_sha = hashlib.sha256(good_zip).hexdigest()
            r_good_remote = mods_manager.install_remote_mod('https://example.invalid/mod.zip', sha256=good_sha)
            self.assertTrue(r_good_remote['ok'])

        exp_bytes, exp_name = mods_manager.export_mod_zip_bytes('unit-custom-mod')
        self.assertTrue(exp_name.endswith('.aria-mod.zip'))
        self.assertTrue(exp_bytes.startswith(b'PK'))

        r_del = mods_manager.uninstall_mod('unit-custom-mod')
        self.assertTrue(r_del['ok'])
        self.assertNotIn('unit-custom-mod', mods_manager.scan_all_mods())

    def test_registry_management_add_toggle_remove(self):
        r_add = mods_manager.update_registries('add', {
            'name': 'Community GH',
            'url': 'https://example.github.io/aria-mods/registry.json',
        })
        self.assertTrue(r_add['ok'])
        added = next(r for r in r_add['registries'] if not r.get('builtin'))
        r_tog = mods_manager.update_registries('toggle', {'id': added['id'], 'enabled': False})
        self.assertTrue(r_tog['ok'])
        self.assertFalse(next(r for r in r_tog['registries'] if r['id'] == added['id'])['enabled'])
        r_rem = mods_manager.update_registries('remove', {'id': added['id']})
        self.assertTrue(r_rem['ok'])
        self.assertFalse(any(r['id'] == added['id'] for r in r_rem['registries']))

    def test_catalog_awesome_array_parsed_safely(self):
        fake_catalog = {
            'schemaVersion': 1,
            'registryName': 'Test Catalog',
            'mods': [],
            'awesome': [
                {'id': 'aria-player', 'name': 'Aria Repo', 'kind': 'tool', 'url': 'https://github.com/zsjsll114/Aria', 'tags': ['MIT']},
                {'id': 'evil-link', 'name': 'Bad', 'url': 'javascript:alert(1)'},
            ],
        }
        with mock.patch.object(mods_manager, '_load_single_registry', return_value=(fake_catalog, '')):
            res = mods_manager.fetch_catalog(force=True)
        self.assertTrue(res['ok'])
        self.assertIn('awesome', res)
        ids = [a['id'] for a in res['awesome']]
        self.assertEqual(ids, ['aria-player'])


if __name__ == '__main__':
    unittest.main()
