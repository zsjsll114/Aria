#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""tests/python/test_port_utils.py — 端口占用自动检测与无冲突顺延单元测试"""

import socket
import unittest

import port_utils


def _bind_blocker():
    """绑定一个随机空闲回环端口并持续监听，模拟第三方软件占用端口。"""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(('127.0.0.1', 0))
    s.listen(1)
    port = s.getsockname()[1]
    return s, port


class TestPortUtils(unittest.TestCase):
    def test_free_port_returns_preferred(self):
        # 先借一个临时端口并立刻释放，拿到一个大概率空闲的端口
        s, p = _bind_blocker()
        s.close()
        chosen, status = port_utils.find_available_port(p, max_offset=20)
        self.assertEqual(chosen, p)
        self.assertEqual(status, 'free')

    def test_occupied_by_third_party_falls_back_to_next_free(self):
        blocker, busy_port = _bind_blocker()
        try:
            self.assertFalse(port_utils.is_port_available(busy_port))
            chosen, status = port_utils.find_available_port(
                busy_port, max_offset=20, is_ours=lambda _p: False
            )
            self.assertEqual(status, 'fallback')
            self.assertGreater(chosen, busy_port)
            self.assertTrue(port_utils.is_port_available(chosen))
        finally:
            blocker.close()

    def test_occupied_by_ours_keeps_preferred(self):
        blocker, busy_port = _bind_blocker()
        try:
            chosen, status = port_utils.find_available_port(
                busy_port, max_offset=20, is_ours=lambda p: p == busy_port
            )
            self.assertEqual(chosen, busy_port)
            self.assertEqual(status, 'ours')
        finally:
            blocker.close()

    def test_exclude_set_skips_reserved_sibling_ports(self):
        blocker, busy_port = _bind_blocker()
        try:
            excluded = {busy_port + 1, busy_port + 2}
            chosen, status = port_utils.find_available_port(
                busy_port, max_offset=20, exclude=excluded, is_ours=lambda _p: False
            )
            self.assertEqual(status, 'fallback')
            self.assertNotIn(chosen, excluded)
            self.assertGreaterEqual(chosen, busy_port + 3)
        finally:
            blocker.close()

    def test_user_config_corrupt_recovers_from_bak(self):
        import os
        import tempfile
        import local_music_server

        with tempfile.TemporaryDirectory() as td:
            orig_cfg = local_music_server.USER_CONFIG_FILE
            try:
                cfg_path = os.path.join(td, 'user_config.json')
                local_music_server.USER_CONFIG_FILE = cfg_path
                local_music_server.save_user_config({'playlists': [{'id': 'p1', 'name': 'Saved'}], 'favorites': []})
                local_music_server.save_user_config({'playlists': [{'id': 'p1', 'name': 'SavedV2'}], 'favorites': [{'id': 'f1'}]})
                # 模拟断电导致主配置文件损坏
                with open(cfg_path, 'w', encoding='utf-8') as f:
                    f.write('{corrupted_json')
                recovered = local_music_server.load_user_config()
                self.assertTrue(len(recovered.get('playlists', [])) >= 1)
                corrupt_files = [n for n in os.listdir(td) if '.corrupt.' in n]
                self.assertEqual(len(corrupt_files), 1)
            finally:
                local_music_server.USER_CONFIG_FILE = orig_cfg


if __name__ == '__main__':
    unittest.main()
