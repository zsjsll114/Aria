# -*- coding: utf-8 -*-
"""selfhost_service lifecycle / status_all contract tests."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from copy import deepcopy
import os
import threading
import sys
import unittest
from unittest.mock import patch

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import selfhost_service as sh  # noqa: E402


class TestSelfhostLifecycle(unittest.TestCase):
    def setUp(self):
        self._orig_persist = sh._persist_login
        self._orig_save_cfg = sh._save_service_config
        self._orig_cfg = {k: dict(v) for k, v in sh._SERVICE_CONFIG.items()}
        sh._persist_login = lambda: None
        sh._save_service_config = lambda: None
        self._saved = {}
        for name, svc in sh._STATE.items():
            self._saved[name] = (
                svc.proc, svc.alive, svc.starting, svc.err,
                svc.cookie, svc.tmp, svc.uid, svc.nickname, svc.vip,
            )
            svc.proc = None
            svc.alive = False
            svc.starting = False
            svc.err = ''
            svc.cookie = ''
            svc.tmp = ''
            svc.uid = ''
            svc.nickname = ''
            svc.vip = ''
        sh._LG_CACHE.clear()

    def tearDown(self):
        sh._persist_login = self._orig_persist
        sh._save_service_config = self._orig_save_cfg
        for k, v in self._orig_cfg.items():
            sh._SERVICE_CONFIG[k] = v
        for name, vals in self._saved.items():
            svc = sh._STATE[name]
            (svc.proc, svc.alive, svc.starting, svc.err,
             svc.cookie, svc.tmp, svc.uid, svc.nickname, svc.vip) = vals
        sh._LG_CACHE.clear()

    def test_start_service_unknown_or_missing_dir(self):
        self.assertFalse(sh.start_service('unknown')['ok'])
        with patch('selfhost_service.os.path.isdir', return_value=False):
            r = sh.start_service('netease')
            self.assertFalse(r['ok'])
            self.assertIn('缺少源码目录', r['err'])

    def test_start_service_restart_calls_stop_and_ensure_running(self):
        stopped = []
        with patch('selfhost_service.os.path.isdir', return_value=True), \
             patch('selfhost_service.stop_service', side_effect=lambda n: stopped.append(n)), \
             patch('selfhost_service.ensure_running', return_value=True):
            r = sh.start_service('netease', restart=True)
        self.assertTrue(r['ok'])
        self.assertTrue(r['alive'])
        self.assertEqual(r['port'], 3201)
        self.assertEqual(stopped, ['netease'])

    def test_status_all_surfaces_port_error_and_nickname(self):
        sh._STATE['qq'].err = '未检测到 Node.js'
        sh._STATE['qq'].alive = False
        sh._STATE['netease'].alive = True
        sh._STATE['netease'].cookie = 'MUSIC_U=abc'
        sh._STATE['netease'].uid = '1001'
        sh._STATE['netease'].nickname = '云音乐达人'
        sh._STATE['netease'].vip = 'vip'
        sh._LG_CACHE['netease'] = {'at': 9e12, 'ok': True}
        with patch('selfhost_service.os.path.isdir', return_value=True), \
             patch('selfhost_service._probe_alive', side_effect=lambda n: n == 'netease'), \
             patch('selfhost_service._ensure_running_async') as mock_spawn, \
             patch('selfhost_service._exposed_cached', return_value=False):
            st = sh.status_all()
        self.assertEqual(st['qq']['port'], 3200)
        self.assertEqual(st['qq']['error'], '未检测到 Node.js')
        self.assertEqual(st['netease']['port'], 3201)
        self.assertEqual(st['netease']['nickname'], '云音乐达人')
        self.assertEqual(st['netease']['vip'], 'vip')
        self.assertNotIn('qishui', st)
        # qq already has err and should NOT spin-spawn while errored
        spawned_names = [call.args[0] for call in mock_spawn.call_args_list]
        self.assertNotIn('qq', spawned_names)
        self.assertIn('config', st['qq'])
        self.assertIn('config', st['kugou'])

    def test_normalize_qq_uid_and_service_config_updates(self):
        self.assertEqual(sh._normalize_qq_uid('o00123456'), '123456')
        self.assertEqual(sh._normalize_qq_uid('O000'), '0')
        self.assertEqual(sh._normalize_qq_uid(' 98765 '), '98765')
        self.assertEqual(sh._normalize_qq_uid(''), '')

        self.assertFalse(sh.set_service_config('invalid', {})['ok'])
        r_kg = sh.set_service_config('kugou', {'platform': 'standard', 'proxy': ' http://127.0.0.1:7890 '})
        self.assertTrue(r_kg['ok'])
        self.assertEqual(r_kg['config']['platform'], 'standard')
        self.assertEqual(r_kg['config']['proxy'], 'http://127.0.0.1:7890')

        r_qq = sh.set_service_config('qq', {'fallbackMode': False, 'useGlobalCookie': True})
        self.assertTrue(r_qq['ok'])
        self.assertFalse(r_qq['config']['fallbackMode'])
        self.assertTrue(r_qq['config']['useGlobalCookie'])
        self.assertEqual(sh.get_service_config('qq'), r_qq['config'])


class _FakeProc:
    def __init__(self, code=None):
        self.code = code

    def poll(self):
        return self.code


class TestSingleflight(unittest.TestCase):
    """只使用隔离的平台配置、假进程和探针；事件指定顺序，不靠 sleep 碰时间。"""

    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        mock = stack.enter_context
        mock(patch.object(sh, '_STATE', {k: sh._Service(v.base) for k, v in sh._STATE.items()}))
        mock(patch.object(sh, '_SERVICES', deepcopy(sh._SERVICES)))
        mock(patch.object(sh, '_SERVICE_CONFIG', deepcopy(sh._DEFAULT_SERVICE_CONFIG)))
        mock(patch.object(sh, '_EXPOSE_CACHE', {}))
        mock(patch.object(sh, '_save_service_config'))
        mock(patch.object(sh, '_find_node', return_value='node'))
        mock(patch.object(sh, '_exposed_cached', return_value=False))
        mock(patch.object(sh.os.path, 'isdir', return_value=True))
        mock(patch.object(sh.os.path, 'isfile', return_value=True))
        mock(patch.dict(os.environ, {'ARIA_VENDOR_HOST': '127.0.0.1'}, clear=True))
        self.available = mock(patch.object(sh.port_utils, 'is_port_available', return_value=True))
        self.select_port = mock(patch.object(sh.port_utils, 'find_available_port'))
        self.spawn = mock(patch.object(sh.subprocess, 'Popen', side_effect=lambda *a, **kw: _FakeProc()))
        self.kill = mock(patch.object(sh, '_kill_proc_tree'))
        self.probe = mock(patch.object(sh, '_probe_alive', return_value=True))
        self.svc = sh._STATE['qq']
        self.entered, self.release = threading.Event(), threading.Event()
        self.pool = ThreadPoolExecutor(max_workers=6)
        self.workers = []

    def tearDown(self):
        self.release.set()
        for thread in self.workers:
            thread.join(3)
        self.pool.shutdown()

    def _block(self):
        self.entered.set()
        if not self.release.wait(5):
            raise AssertionError('未释放模拟进程')

    def _block_first_probe(self, name):
        if name == 'qq' and not self.entered.is_set():
            self._block()
        return True

    def _join_callers(self, count):
        # 等到所有跟随者已拿到这轮事件，再让启动者返回。
        event = self.svc.flight.done
        wait = event.wait
        joined = threading.Barrier(count + 1, timeout=3)

        def observing_wait(timeout):
            joined.wait()
            return wait(timeout)

        with patch.object(event, 'wait', side_effect=observing_wait):
            callers = [self.pool.submit(sh.ensure_running, 'qq') for _ in range(count)]
            joined.wait()
        return callers

    def test_warmup_and_three_callers_share_one_spawn_and_warm_probe(self):
        self.probe.side_effect = self._block_first_probe
        thread = sh._ensure_running_async('qq')
        self.workers.append(thread)
        self.assertTrue(self.entered.wait(3))
        callers = self._join_callers(3)
        self.assertIsNone(sh._ensure_running_async('qq'))
        self.assertTrue(self.svc.starting)
        with patch.object(sh, '_START_WAIT', 0):
            self.assertFalse(sh.ensure_running('qq'), '等待超时不能杀掉启动者或另起进程')
        self.assertTrue(self.svc.starting)
        self.release.set()
        self.assertEqual([c.result(timeout=3) for c in callers], [True] * 3)
        thread.join(3)
        self.assertFalse(thread.is_alive())
        self.assertFalse(self.svc.starting)
        self.assertTrue(sh.ensure_running('qq'))
        self.assertEqual(self.probe.call_count, 2)
        self.spawn.assert_called_once()
        self.kill.assert_not_called()

    def test_disable_wakes_followers_and_stale_health_cannot_revive(self):
        self.probe.side_effect = self._block_first_probe
        owner = self.pool.submit(sh.ensure_running, 'qq')
        self.assertTrue(self.entered.wait(3))
        waiter, = self._join_callers(1)
        old = self.svc.proc
        self.assertFalse(sh.set_platform_enabled('qq', False)['enabled'])
        self.assertFalse(waiter.result(timeout=3))
        self.assertFalse(sh.ensure_running('qq'))
        self.assertIsNone(sh._ensure_running_async('qq'))
        self.assertFalse(sh.start_service('qq', restart=True)['ok'])
        self.release.set()
        self.assertFalse(owner.result(timeout=3))
        self.assertIsNone(self.svc.proc)
        self.assertFalse(self.svc.alive or self.svc.starting)
        self.assertEqual(self.svc.err, '')
        self.kill.assert_called_once_with(old)
        self.spawn.assert_called_once()
        self.assertTrue(sh.set_platform_enabled('qq', True)['alive'])

    def test_manual_restart_supersedes_blocked_probe(self):
        self.probe.side_effect = self._block_first_probe
        owner = self.pool.submit(sh.ensure_running, 'qq')
        self.assertTrue(self.entered.wait(3))
        old = self.svc.proc
        self.assertTrue(sh.start_service('qq', restart=True)['ok'])
        new = self.svc.proc
        self.assertIsNot(old, new)
        self.release.set()
        self.assertFalse(owner.result(timeout=3))
        self.assertIs(self.svc.proc, new)
        self.assertEqual((self.svc.alive, self.svc.starting, self.svc.err), (True, False, ''))
        self.assertEqual(self.spawn.call_count, 2)
        self.kill.assert_called_once_with(old)

    def test_shutdown_during_spawn_reaps_only_owned_processes_other_platform_not_blocked(self):
        late = _FakeProc()

        def spawn(*args, **kwargs):
            if kwargs['env']['PORT'] == '3200':
                self._block()
                return late
            return _FakeProc()

        self.spawn.side_effect = spawn
        old = self.pool.submit(sh.ensure_running, 'qq')
        self.assertTrue(self.entered.wait(3))
        self.assertTrue(self.pool.submit(sh.ensure_running, 'kugou').result(timeout=3))
        other = sh._STATE['kugou'].proc
        self.pool.submit(sh.shutdown_all).result(timeout=3)
        self.release.set()
        self.assertFalse(old.result(timeout=3))
        self.assertCountEqual([c.args[0] for c in self.kill.call_args_list], [other, late])
        self.assertTrue(all(not (s.alive or s.proc or s.starting) for s in sh._STATE.values()))

    def test_spawn_failure_shared_then_manual_retry(self):
        def fail(*args, **kwargs):
            self._block()
            raise OSError('fixture failure')

        self.spawn.side_effect = fail
        owner = self.pool.submit(sh.ensure_running, 'qq')
        self.assertTrue(self.entered.wait(3))
        callers = self._join_callers(3)
        self.release.set()
        self.assertEqual([c.result(timeout=3) for c in [owner, *callers]], [False] * 4)
        self.spawn.assert_called_once()
        self.assertIn('fixture failure', self.svc.err)
        self.assertFalse(self.svc.starting)
        self.spawn.side_effect = None
        self.spawn.return_value = _FakeProc()
        self.assertTrue(sh.start_service('qq')['ok'])
        self.assertEqual(self.svc.err, '')

    def test_timeout_and_early_exit_release_flight(self):
        self.probe.return_value = False
        with patch.object(sh, '_START_WAIT', 0):
            self.assertFalse(sh.ensure_running('qq'))
        self.assertIn('超时', self.svc.err)
        self.assertFalse(self.svc.starting)
        self.spawn.side_effect = [_FakeProc(code=7), _FakeProc()]
        self.assertFalse(sh.ensure_running('qq'))
        self.assertIn('code=7', self.svc.err)
        self.assertFalse(self.svc.starting)
        self.probe.return_value = True
        self.assertTrue(sh.ensure_running('qq'))

    def test_slow_vendor_ready_after_timeout_is_reused_not_killed(self):
        with patch.object(sh, '_START_WAIT', 0):
            self.assertFalse(sh.ensure_running('qq'))
        warming = self.svc.proc
        self.assertIsNotNone(warming)
        self.assertTrue(sh.ensure_running('qq'))
        self.assertIs(self.svc.proc, warming)
        self.spawn.assert_called_once()
        self.kill.assert_not_called()

    def test_dead_child_does_not_look_ready_from_port_probe_alone(self):
        self.spawn.side_effect = [_FakeProc(code=1)]
        self.probe.return_value = True
        self.assertFalse(sh.ensure_running('qq'))
        self.assertIn('code=1', self.svc.err)

    def test_status_probe_started_before_stop_cannot_revive_or_relaunch(self):
        for name in ('kugou', 'netease'):
            sh._SERVICE_CONFIG[name]['enabled'] = False
        self.svc.proc, self.svc.alive = _FakeProc(), True
        self.probe.side_effect = self._block_first_probe
        status = self.pool.submit(sh.status_all)
        self.assertTrue(self.entered.wait(3))
        sh.stop_service('qq')
        self.release.set()
        self.assertFalse(status.result(timeout=3)['qq']['alive'])
        self.assertFalse(self.svc.alive or self.svc.starting)
        self.spawn.assert_not_called()

    def test_stop_before_background_dispatch_and_thread_failure(self):
        with patch.object(sh.threading, 'Thread') as thread:
            sh._ensure_running_async('qq')
            kwargs = thread.call_args.kwargs
            sh.stop_service('qq')
            self.assertFalse(kwargs['target'](*kwargs['args']))
            self.spawn.assert_not_called()
            thread.return_value.start.side_effect = RuntimeError('dispatch failure')
            self.assertIsNone(sh._ensure_running_async('qq'))
            self.assertFalse(self.svc.starting)
            self.assertIn('dispatch failure', self.svc.err)
        self.assertTrue(sh.ensure_running('qq'))

    def test_parallel_fallback_ports_reserved_once_and_loopback_guard_retained(self):
        same_candidate = threading.Barrier(2, timeout=3)

        def choose(port, host, max_offset, exclude):
            self.assertEqual(host, '127.0.0.1')
            self.assertEqual(max_offset, 99)
            self.assertNotIn(port, exclude)
            if 3218 in exclude:
                return 3219, 'fallback'
            same_candidate.wait()
            return 3218, 'fallback'

        self.available.return_value = False
        self.select_port.side_effect = choose
        self.probe.side_effect = lambda name: sh._STATE[name].proc is not None
        calls = [self.pool.submit(sh.ensure_running, n) for n in ('qq', 'netease')]
        self.assertTrue(all(c.result(timeout=4) for c in calls))
        self.assertEqual({sh._SERVICES[n]['port'] for n in ('qq', 'netease')}, {3218, 3219})
        for call in self.spawn.call_args_list:
            env = call.kwargs['env']
            name = 'qq' if call.kwargs['cwd'] == sh._SERVICES['qq']['dir'] else 'netease'
            self.assertEqual(env['PORT'], str(sh._SERVICES[name]['port']))
            self.assertEqual(sh._STATE[name].base, 'http://127.0.0.1:' + env['PORT'])
            self.assertIn('--require ../../scripts/vendor-loopback-guard.cjs', env['NODE_OPTIONS'])


if __name__ == '__main__':
    unittest.main()
