# -*- coding: utf-8 -*-
"""tests/python/test_agg_and_qq_resolver.py — 聚合跨源筛选 & QQ 官方自动兜底单测"""
import json
import os
import sys
import threading
import time
import unittest
from collections import OrderedDict
from unittest.mock import Mock, patch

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


class TestQQCacheRecheck(unittest.TestCase):
    """缓存旧链接的预检不占全局锁，迟到的结果不能覆盖同曲强制刷新。"""
    mid = 'SYNTHETIC01234'
    key = mid + '|320'

    def setUp(self):
        for name, replacement in (('_CACHE', OrderedDict()), ('_CACHE_LOCK', threading.Lock()),
                                  ('_RESOLVE_INFLIGHT', {}),
                                  ('_plans_for', lambda *args: [])):
            ctx = patch.object(qq_resolver, name, replacement)
            ctx.start()
            self.addCleanup(ctx.stop)
        network = patch('qq_resolver.urllib.request.urlopen', side_effect=AssertionError('offline'))
        blocked = network.start()
        self.addCleanup(network.stop)
        self.addCleanup(blocked.assert_not_called)

    @staticmethod
    def result(label):
        return dict(ok=True, url='https://audio.invalid/' + label, provider='fake',
                    quality='320', ext='mp3')

    def put(self, age=301, key=None, label='old'):
        now = time.time()
        hit = (now - age + qq_resolver._CACHE_TTL, now - age, self.result(label))
        qq_resolver._CACHE[key or self.key] = hit
        return hit

    def resolve(self, **kw):
        return qq_resolver.resolve(self.mid, quality=' 320 ', **kw)

    def clock(self):
        # 仅替换解析器的时间源，不影响线程同步原语。
        ctx = patch.object(qq_resolver, 'time', wraps=time)
        clock = ctx.start()
        self.addCleanup(ctx.stop)
        clock.monotonic.return_value = 0.0
        return clock

    def test_probe_charged_to_total_and_late_winner_discarded(self):
        clock = self.clock()
        self.put()

        def probe(url, **kwargs):
            clock.monotonic.return_value = 2.0
            return False

        def race(items, dur, deadline_s):
            self.assertAlmostEqual(deadline_s, 2.8)
            clock.monotonic.return_value = 4.8
            return self.result('late'), [], None

        plans = [('race', [('fake', None)])] * 2
        with patch.object(qq_resolver, '_probe_light', side_effect=probe), \
                patch.object(qq_resolver, '_plans_for', return_value=plans), \
                patch.object(qq_resolver, '_race', side_effect=race) as run:
            out = self.resolve()
        run.assert_called_once()
        self.assertFalse(out['ok'])
        self.assertEqual(out['elapsed_ms'], 4800)
        self.assertNotIn(self.key, qq_resolver._CACHE)
        self.assertFalse(qq_resolver._RESOLVE_INFLIGHT)

    def test_late_cached_success_cannot_extend_ttl(self):
        clock = self.clock()
        old = self.put()

        def probe(url, **kwargs):
            clock.monotonic.return_value = 4.81
            return True

        with patch.object(qq_resolver, '_probe_light', side_effect=probe), \
                patch.object(qq_resolver, '_plans_for') as plans:
            self.assertFalse(self.resolve()['ok'])
        plans.assert_not_called()
        self.assertIs(qq_resolver._CACHE[self.key], old)

    def test_shared_timeout_or_late_signal_never_retries(self):
        clock = self.clock()
        for signaled, finish in [(False, 0.1), (True, 4.8)]:
            clock.monotonic.return_value = 0.0
            event = Mock()
            owner = {'event': event, 'result': self.result('late')}
            qq_resolver._RESOLVE_INFLIGHT[self.key] = owner

            def wait(timeout):
                self.assertAlmostEqual(timeout, 4.8)
                clock.monotonic.return_value = finish
                return signaled

            event.wait.side_effect = wait
            with patch.object(qq_resolver, '_resolve_uncached') as retry:
                out = self.resolve()
            retry.assert_not_called()
            self.assertFalse(out['ok'])
            self.assertTrue(out['coalesced'])
            self.assertIs(qq_resolver._RESOLVE_INFLIGHT[self.key], owner)

    def test_validation_has_no_timeout_floor_or_late_health_credit(self):
        clock = self.clock()

        def validate(url, dur, timeout):
            clock.monotonic.return_value = 0.125
            return {'ok': True, 'ext': 'mp3', 'dur': 180}

        with patch.object(qq_resolver, 'validate_url', side_effect=validate) as check, \
                patch.object(qq_resolver, '_health_record') as record:
            winner, tried, trial = qq_resolver._race(
                [('fake', lambda: ('https://audio.invalid/a', '320'))], 180, 0.125)
        self.assertEqual(check.call_args.kwargs['timeout'], 0.125)
        self.assertIsNone(winner)
        self.assertIsNone(trial)
        self.assertEqual(tried[0]['err'], 'deadline_exceeded')
        record.assert_not_called()

    def test_queued_probe_expires_without_starting_another_round(self):
        clock = self.clock()
        old = self.put()
        pool = Mock()
        pending = pool.submit.return_value

        def expire(futures, timeout):
            self.assertEqual(futures, [pending])
            self.assertAlmostEqual(timeout, 4.8)
            clock.monotonic.return_value = 4.8
            return set(), set(futures)

        with patch.object(qq_resolver, '_CHECK_POOL', pool), \
                patch.object(qq_resolver, 'wait', side_effect=expire), \
                patch.object(qq_resolver, '_probe_light') as probe, \
                patch.object(qq_resolver, '_plans_for') as plans:
            self.assertFalse(self.resolve()['ok'])
            pending.cancel.assert_called_once()
            # 即使取消时线程已接手，过期任务也不能发起请求。
            pool.submit.call_args.args[0]()
            probe.assert_not_called()
            plans.assert_not_called()
        self.assertIs(qq_resolver._CACHE[self.key], old)

    def test_recheck_outside_lock_and_reuse_without_reprobing(self):
        before = self.put()

        def probe(url):
            self.assertEqual(url, before[2]['url'])
            # 旧代码在此持锁并随后重复取锁；先检测再返回，回归时不会卡住测试进程。
            self.assertTrue(qq_resolver._CACHE_LOCK.acquire(blocking=False))
            qq_resolver._CACHE_LOCK.release()
            return True

        with patch.object(qq_resolver, '_probe_light', side_effect=probe) as check:
            first = self.resolve()
            self.assertTrue(first['cached'] and first['freshened'])
            first['url'] = 'mutated'
            second = self.resolve()
            self.assertEqual(second['url'], before[2]['url'])
            self.assertNotIn('freshened', second)
            check.assert_called_once()
        self.assertGreater(qq_resolver._CACHE[self.key][0], before[0])

    def test_failed_probe_and_expired_hit_leave_other_quality_intact(self):
        self.put()
        other = self.put(age=0, key=self.mid + '|flac', label='other')
        with patch.object(qq_resolver, '_probe_light', return_value=False) as check:
            self.assertFalse(self.resolve()['ok'])
            self.assertNotIn(self.key, qq_resolver._CACHE)
            self.put(age=qq_resolver._CACHE_TTL + 1)
            self.assertFalse(self.resolve()['ok'])
            self.assertNotIn(self.key, qq_resolver._CACHE)
            self.assertIs(qq_resolver._CACHE[self.mid + '|flac'], other)
            check.assert_called_once()

    def test_pending_probe_allows_other_tracks_and_respects_forced_refresh(self):
        other_mid = 'OTHERTRACK1234'
        self.put(age=0, key=other_mid + '|320', label='other')
        for valid in (True, False):
            with self.subTest(old_probe=valid):
                self.put()
                entered = threading.Event()
                release = threading.Event()
                replies = []

                def probe(url):
                    entered.set()
                    return release.wait(4) and valid

                def work():
                    replies.append(self.resolve())

                with patch.object(qq_resolver, '_probe_light', side_effect=probe), \
                        patch.object(qq_resolver, '_plans_for', return_value=[('race', [('fake', None)])]), \
                        patch.object(qq_resolver, '_race', return_value=(self.result('new'), [], None)) as race:
                    thread = threading.Thread(target=work, daemon=True)
                    thread.start()
                    try:
                        self.assertTrue(entered.wait(2))
                        self.assertFalse(qq_resolver._CACHE_LOCK.locked())
                        other = qq_resolver.resolve(other_mid, quality='320')
                        self.assertEqual(other['url'], self.result('other')['url'])
                        refreshed = self.resolve(skip_cache=True)
                        replacement = qq_resolver._CACHE[self.key]
                        self.assertEqual(refreshed['url'], self.result('new')['url'])
                        self.assertEqual(self.resolve()['url'], refreshed['url'])
                    finally:
                        release.set()
                        thread.join(2)
                    self.assertFalse(thread.is_alive())
                    self.assertEqual(replies[0]['url'], refreshed['url'])
                    self.assertIs(qq_resolver._CACHE[self.key], replacement)
                    race.assert_called_once()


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

    def test_agg_distinguishes_artist_tokens_and_editions(self):
        tracks = [
            {'name': 'Sun', 'artist': 'The Shorelines'},
            {'name': 'Sun', 'artist': 'The Day'},
            {'name': 'Sun (Live)', 'artist': 'The Shore'},
            {'name': 'Sun (Oslo Live)', 'artist': 'The Shore'},
            {'name': 'Sun (Acoustic)', 'artist': 'The Shore'},
            {'name': 'Sun', 'artist': 'The Shore / Ava'},
        ]
        self.assertEqual(agg_resolver._pick_best(tracks, 'Sun', 'The Shore'), [tracks[5]])
        self.assertEqual(agg_resolver._pick_best(tracks, 'Sun (Live)', 'The Shore'), [tracks[2]])
        self.assertEqual(agg_resolver._pick_best(tracks, 'Sun (Paris Live)', 'The Shore'), [])

    def test_agg_duration_guard_and_lyric_provenance(self):
        song = {'name': 'Synthetic duration', 'artist': 'Ava', 'id': '4401'}
        with patch.object(agg_resolver, '_CACHE', {}), \
                patch.object(agg_resolver, '_SOURCES', ('kuwo',)), \
                patch.object(agg_resolver, '_search', return_value=[song]), \
                patch.object(agg_resolver, '_url', return_value='https://audio.example/synthetic'), \
                patch.object(agg_resolver, '_validate', return_value={'ok': True, 'duration': 202}):
            self.assertFalse(agg_resolver.resolve_same_song(song['name'], song['artist'], 230)['ok'])
            hit = agg_resolver.resolve_same_song(song['name'], song['artist'], 200)
            self.assertTrue(hit['ok'])
            self.assertEqual((hit['source'], hit['song_id']), ('kuwo', song['id']))

    def test_qq_official_matches_songmid_not_position(self):
        mid = 'TEST1234XYZ567'
        rows = [{'songmid': 'OTHERSONG12345', 'purl': 'wrong.m4a'}, {'songmid': mid, 'purl': 'right.m4a'}]
        reply = {'req_0': {'data': {'midurlinfo': rows}}}
        with patch('qq_resolver.urllib.request.urlopen', return_value=_FakeResp(reply)):
            url, _ = qq_resolver._p_official(mid, '', '', 'm4a')
            self.assertTrue(url.endswith('/right.m4a'))
        rows.pop()
        with patch('qq_resolver.urllib.request.urlopen', return_value=_FakeResp(reply)):
            with self.assertRaises(qq_resolver._NotFoundError):
                qq_resolver._p_official(mid, '', '', 'm4a')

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

    def test_race_passes_remaining_deadline_and_splits_timing(self):
        captured = {}

        def fake_fetch():
            time.sleep(0.04)
            return ('https://audio.example/test.mp3', '320')

        def fake_validate(url, expect_dur, timeout=2.8):
            captured['timeout'] = timeout
            time.sleep(0.05)
            return {'ok': True, 'ext': 'mp3', 'dur': 180}

        with patch.object(qq_resolver, 'validate_url', side_effect=fake_validate):
            winner, tried, _ = qq_resolver._race([('vkeys:q8', fake_fetch)], 180, deadline_s=0.4)

        self.assertIsNotNone(winner)
        self.assertLessEqual(captured['timeout'], 0.4)
        self.assertEqual(len(tried), 1)
        self.assertIn('fetch_ms', tried[0])
        self.assertIn('validate_ms', tried[0])
        self.assertGreaterEqual(tried[0]['validate_ms'], 30)
        self.assertEqual(tried[0]['ms'], tried[0]['fetch_ms'] + tried[0]['validate_ms'])

    def test_resolve_coalesces_concurrent_requests(self):
        mid = 'COALESCE123456'
        entered = threading.Event()
        release = threading.Event()
        calls = 0
        lock = threading.Lock()

        def fake_race(items, dur, deadline_s=3.5):
            nonlocal calls
            with lock:
                calls += 1
            entered.set()
            release.wait(2.0)
            return ({'url': 'https://audio.example/coalesced.mp3', 'provider': 'fake',
                     'quality': '320', 'ext': 'mp3', 'duration': 200}, [], None)

        out = []
        with patch.object(qq_resolver, '_CACHE', OrderedDict()), \
             patch.object(qq_resolver, '_CACHE_LOCK', threading.Lock()), \
             patch.object(qq_resolver, '_RESOLVE_INFLIGHT', {}), \
             patch.object(qq_resolver, '_plans_for', return_value=[('race', [('fake', None)])]), \
             patch.object(qq_resolver, '_race', side_effect=fake_race):
            def run():
                out.append(qq_resolver.resolve(mid, quality='320'))
            threads = [threading.Thread(target=run) for _ in range(3)]
            for t in threads:
                t.start()
            self.assertTrue(entered.wait(2.0))
            time.sleep(0.05)
            release.set()
            for t in threads:
                t.join(2.0)

        self.assertEqual(calls, 1)
        self.assertEqual(len(out), 3)
        self.assertTrue(all(x.get('ok') and x.get('url') == 'https://audio.example/coalesced.mp3' for x in out))
        self.assertEqual(sum(1 for x in out if x.get('coalesced')), 2)


if __name__ == '__main__':
    unittest.main(verbosity=2)
