# -*- coding: utf-8 -*-
"""tests/python/test_agg_and_qq_resolver.py — 聚合跨源筛选 & QQ 官方自动兜底单测"""
import json
import os
import sys
import unittest
from unittest.mock import patch

PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, PROJECT_DIR)

import agg_resolver  # noqa: E402
import qq_resolver   # noqa: E402


class _FakeResp:
    def __init__(self, obj):
        self._raw = json.dumps(obj).encode('utf-8')

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class TestAggAndQQResolver(unittest.TestCase):
    def test_agg_pick_best_rejects_wrong_singer_and_substrings(self):
        items = [
            {'id': '1', 'name': '十年人间', 'artist': '陈奕迅'},
            {'id': '2', 'name': '十年 (DJ版)', 'artist': '陈奕迅'},
            {'id': '3', 'name': '十年', 'artist': '某翻唱'},
            {'id': '4', 'name': '十年', 'artist': '陈奕迅'},
        ]
        picked = agg_resolver._pick_best(items, '十年', '陈奕迅')
        self.assertEqual([x['id'] for x in picked], ['4'])

        # 歌手完全不匹配时必须返回空，绝不能带 artist_mismatch 误选别人
        self.assertEqual(
            agg_resolver._pick_best([{'id': '9', 'name': '晴天', 'artist': '王二'}], '晴天', '周杰伦'),
            [],
        )

    def test_qq_official_auto_filename_uses_canonical_stream(self):
        captured = {}

        def fake_urlopen(req, timeout=10):
            captured['body'] = json.loads(req.data.decode('utf-8'))
            return _FakeResp({
                'req_0': {
                    'data': {
                        'midurlinfo': [{'purl': 'C400003Qui1q2u1Zho.m4a?guid=1&vkey=abc'}]
                    }
                }
            })

        with patch('qq_resolver.urllib.request.urlopen', side_effect=fake_urlopen):
            url, label = qq_resolver._p_official('0039MnYb0qxYhV', '', '', 'm4a')

        self.assertEqual(label, 'm4a')
        self.assertTrue(url.startswith('https://isure.stream.qqmusic.qq.com/C400003Qui1q2u1Zho.m4a'))
        self.assertNotIn('filename', captured['body']['req_0']['param'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
