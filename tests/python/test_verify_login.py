# -*- coding: utf-8 -*-
"""tests/python/test_verify_login.py — 登录态失效校验单测

用 unittest.mock.patch 注入 proxy_request 假响应（不碰网络），覆盖
selfhost_service._verify_login 三平台判定：
  - 酷狗：/user/detail 无 data.nickname → 失效
  - QQ：c6.y.qq.com 返回 code!=0 → 失效
  - 网易云：profile 无 userId → 失效
  - 校验异常 → 保守 True（网络/风控异常不判掉线）
运行：python -m unittest tests.python.test_verify_login -v
"""
import os
import sys
import threading
import time
import unittest
from unittest.mock import patch

PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, PROJECT_DIR)

import selfhost_service  # noqa: E402


class TestVerifyLogin(unittest.TestCase):
    def setUp(self):
        selfhost_service._LG_CACHE.clear()
        selfhost_service._NET_PR['at'] = 0.0

    # ---------- 酷狗 ----------
    def test_kugou_valid_nickname_true(self):
        with patch('selfhost_service.proxy_request',
                   return_value=(200, {'data': {'nickname': '老用户'}}, None)):
            self.assertTrue(selfhost_service._verify_login('kugou'))

    def test_kugou_missing_nickname_false(self):
        """token 失效时 /user/detail 无 data.nickname（签到代码同判据）"""
        with patch('selfhost_service.proxy_request',
                   return_value=(200, {'data': {}}, None)):
            self.assertFalse(selfhost_service._verify_login('kugou'))

    # ---------- QQ ----------
    def test_qq_code_zero_true(self):
        with patch('selfhost_service._resolve_uid', return_value='123',
                   ), patch('selfhost_service.proxy_request',
                            return_value=(200, {'response': {'code': 0}}, None)):
            self.assertTrue(selfhost_service._verify_login('qq'))

    def test_qq_code_nonzero_false(self):
        """未登录时 c6.y.qq.com 返回 code != 0"""
        with patch('selfhost_service._resolve_uid', return_value='123',
                   ), patch('selfhost_service.proxy_request',
                            return_value=(200, {'response': {'code': 400}}, None)):
            self.assertFalse(selfhost_service._verify_login('qq'))

    def test_qq_no_uid_false(self):
        with patch('selfhost_service._resolve_uid', return_value='',
                   ), patch('selfhost_service.proxy_request') as fake:
            self.assertFalse(selfhost_service._verify_login('qq'))
            fake.assert_not_called()

    # ---------- 网易云 ----------
    def test_netease_profile_userid_true(self):
        with patch('selfhost_service.proxy_request',
                   return_value=(200, {'profile': {'userId': 999}}, None)):
            self.assertTrue(selfhost_service._verify_login('netease'))

    def test_netease_no_profile_false(self):
        with patch('selfhost_service.proxy_request',
                   return_value=(200, {'profile': {}}, None)):
            self.assertFalse(selfhost_service._verify_login('netease'))

    # ---------- 异常与缓存 ----------
    def test_exception_conservative_true(self):
        """校验抛异常（网络/风控）→ 保守返回 True，等下次 TTL 再验"""
        with patch('selfhost_service.proxy_request', side_effect=OSError('boom')):
            self.assertTrue(selfhost_service._verify_login('netease'))

    def test_result_is_cached(self):
        """校验结果写入 _LG_CACHE，TTL 内重复调用不再打接口"""
        with patch('selfhost_service.proxy_request',
                   return_value=(200, {'data': {'nickname': 'x'}}, None)) as fake:
            self.assertTrue(selfhost_service._verify_login('kugou'))
            self.assertTrue(selfhost_service._verify_login('kugou'))
            fake.assert_called_once()  # 第二次命中缓存

    def test_cache_expires_then_recheck(self):
        """TTL 过期后重新真实校验"""
        with patch('selfhost_service.proxy_request',
                   return_value=(200, {'data': {'nickname': 'x'}}, None)) as fake:
            self.assertTrue(selfhost_service._verify_login('kugou'))
            rec = selfhost_service._LG_CACHE.get('kugou')
            self.assertIsNotNone(rec)
            rec['at'] = time.time() - 10 ** 9  # 强制过期
            self.assertTrue(selfhost_service._verify_login('kugou'))
            self.assertEqual(fake.call_count, 2)

    def test_qq_502_fallback_to_vipinfo_and_short_fail_ttl(self):
        """c6.y.qq.com 502 时回退 getVipInfo，若仍有效不误判掉线；明确失效用短负缓存 TTL。"""
        with patch('selfhost_service._resolve_uid', return_value='12345'):
            with patch('selfhost_service.proxy_request', side_effect=[
                (502, {'error': 'c6 blocked'}, b''),
                (200, {'response': {'req_1': {'code': 0}}}, b''),
            ]):
                self.assertTrue(selfhost_service._verify_login('qq'))

        selfhost_service._LG_CACHE.clear()
        with patch('selfhost_service._resolve_uid', return_value='12345'), \
             patch('selfhost_service.proxy_request', return_value=(200, {'response': {'code': 400}}, b'')) as fake:
            self.assertFalse(selfhost_service._verify_login('qq'))
            rec = selfhost_service._LG_CACHE.get('qq')
            self.assertIsNotNone(rec)
            # 超过 _LOGIN_FAIL_TTL (120s) 但远小于 1800s 时即可重验
            rec['at'] = time.time() - (selfhost_service._LOGIN_FAIL_TTL + 5)
            self.assertFalse(selfhost_service._verify_login('qq'))
            self.assertEqual(fake.call_count, 2)

    def test_concurrent_verify_login_coalesces_singleflight(self):
        """并发同平台同会话的 _verify_login 只发起一次上游校验。"""
        calls = 0
        call_lock = threading.Lock()
        entered = threading.Event()
        release = threading.Event()

        def fake_proxy(*args, **kwargs):
            nonlocal calls
            with call_lock:
                calls += 1
            entered.set()
            release.wait(2.0)
            return (200, {'data': {'nickname': '并发用户'}}, None)

        results = []
        errors = []

        def worker():
            try:
                results.append(selfhost_service._verify_login('kugou'))
            except Exception as ex:
                errors.append(ex)

        with patch('selfhost_service.proxy_request', side_effect=fake_proxy):
            threads = [threading.Thread(target=worker) for _ in range(3)]
            for t in threads:
                t.start()
            self.assertTrue(entered.wait(2.0))
            time.sleep(0.05)
            release.set()
            for t in threads:
                t.join(2.0)

        self.assertEqual(errors, [])
        self.assertEqual(results, [True, True, True])
        self.assertEqual(calls, 1)

    def test_verify_login_nonblocking_returns_snapshot_and_refreshes_async(self):
        """status_all 轮询路径调用 _verify_login_nonblocking 时绝不阻塞等待上游超时。"""
        entered = threading.Event()
        release = threading.Event()
        calls = 0

        def slow_proxy(*args, **kwargs):
            nonlocal calls
            calls += 1
            entered.set()
            release.wait(2.0)
            return (200, {'data': {'nickname': '异步用户'}}, None)

        svc = selfhost_service._STATE['kugou']
        orig_cookie = svc.cookie
        svc.cookie = 'token=abc'
        try:
            with patch('selfhost_service.proxy_request', side_effect=slow_proxy):
                t0 = time.monotonic()
                snap1 = selfhost_service._verify_login_nonblocking('kugou')
                elapsed_ms = (time.monotonic() - t0) * 1000
                self.assertTrue(snap1)
                self.assertLess(elapsed_ms, 80, f'非阻塞校验竟耗时 {elapsed_ms:.1f}ms')
                self.assertTrue(entered.wait(1.0))
                # 第二次并发轮询不应再起第二个后台刷新线程
                self.assertTrue(selfhost_service._verify_login_nonblocking('kugou'))
                release.set()
                time.sleep(0.05)
            self.assertEqual(calls, 1)
        finally:
            release.set()
            svc.cookie = orig_cookie


if __name__ == '__main__':
    unittest.main(verbosity=2)