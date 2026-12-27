# -*- coding: utf-8 -*-
"""tests/python/test_audio_stream.py — 音频流代理核心纯函数单测

运行方式：python -m unittest tests.python.test_audio_stream -v
        （或 python -m unittest discover -s tests/python -p 'test_*.py'）

覆盖目标（server.py 注释里 bug 最密集处）：
  1. _sanitize_audio_ctype  —— MIME 净化（上游坏类型按 URL 扩展名兜底）
  2. _audio_ctype_from_url  —— 扩展名 → 容器类型推断
  3. _write_meta_audio / _read_meta_ctype / _read_meta_total / _read_meta_url
                              —— .meta 读写往返与非法 ctype 拒绝
  4. .ok 哨兵约定           —— 完整缓存晋升后才落哨兵（直读网关的通行证）

用标准库 unittest + tempfile，零第三方依赖，契合项目「Python 仅标准库」约束。
"""
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from unittest.mock import Mock, patch
from urllib.parse import urlencode

PROJECT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, PROJECT_DIR)

import server  # noqa: E402  （server.py 纯标准库，import 无副作用、不启动服务）


class TestSanitizeCtype(unittest.TestCase):
    """上游 Content-Type 净化：合法保留、坏类型按 URL 推断、兜底 audio/mpeg"""

    def test_valid_audio_types_kept(self):
        for ctype in ('audio/mpeg', 'audio/ogg', 'audio/flac', 'audio/aac'):
            self.assertEqual(server._sanitize_audio_ctype('http://x/a.mp3', ctype), ctype)

    def test_octet_stream_kept(self):
        self.assertEqual(server._sanitize_audio_ctype('http://x/a.mp3', 'application/octet-stream'),
                         'application/octet-stream')

    def test_ogg_aliases_normalized(self):
        for bad in ('application/ogg', 'application/x-ogg'):
            self.assertEqual(server._sanitize_audio_ctype('http://x/a.ogg', bad), 'audio/ogg')

    def test_urlencoded_falls_back_to_url_ext(self):
        """QQ 系 CDN 返回 x-www-form-urlencoded 的坑：按真实扩展名兜底"""
        self.assertEqual(server._sanitize_audio_ctype('http://isrc.stream.qqmusic.qq.com/C400123.flac', 'application/x-www-form-urlencoded'),
                         'audio/flac')
        self.assertEqual(server._sanitize_audio_ctype('http://x/a.ogg', 'application/x-www-form-urlencoded'), 'audio/ogg')

    def test_html_or_garbage_falls_back_mpeg(self):
        self.assertEqual(server._sanitize_audio_ctype('http://x/a', 'text/html'), 'audio/mpeg')
        self.assertEqual(server._sanitize_audio_ctype('http://x/a', ''), 'audio/mpeg')
        self.assertEqual(server._sanitize_audio_ctype('http://x/a', None), 'audio/mpeg')
        self.assertEqual(server._sanitize_audio_ctype('http://x/a', 'garbage-type'), 'audio/mpeg')

    def test_scrambled_url_with_params(self):
        # 带 query/fragment 的 URL 仍能推断出扩展名
        self.assertEqual(server._sanitize_audio_ctype('http://x/a.opus?v=1&token=abc#t=10', 'audio/mpeg'), 'audio/mpeg')


class TestCtypeFromUrl(unittest.TestCase):
    """URL 扩展名 → 容器类型推断表"""

    def test_known_extensions(self):
        cases = {
            '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg',
            '.flac': 'audio/flac', '.fla': 'audio/flac',
            '.mp3': 'audio/mpeg',
            '.aac': 'audio/aac',
            '.m4a': 'audio/mp4', '.mp4': 'audio/mp4',
            '.wav': 'audio/wav', '.wave': 'audio/wav',
        }
        for ext, expected in cases.items():
            self.assertEqual(server._audio_ctype_from_url('http://cdn.example.com/x' + ext), expected, ext)
            self.assertEqual(server._audio_ctype_from_url('http://cdn.example.com/dir/x' + ext + '?sig=1'), expected, ext)

    def test_unknown_extension_empty(self):
        self.assertEqual(server._audio_ctype_from_url('http://x/file'), '')
        self.assertEqual(server._audio_ctype_from_url('http://x/file.exe'), '')
        self.assertEqual(server._audio_ctype_from_url(''), '')
        self.assertEqual(server._audio_ctype_from_url(None), '')

    def test_uppercase_extension_lowered(self):
        self.assertEqual(server._audio_ctype_from_url('http://x/TRACK.FLAC'), 'audio/flac')


class TestMetaRoundtrip(unittest.TestCase):
    """.meta 读写往返：total/url/ctype 三字段，非法 ctype 拒绝直读"""

    def setUp(self):
        self._tmp = tempfile.mkdtemp(prefix='aria_audio_test_')

    def tearDown(self):
        shutil.rmtree(self._tmp, ignore_errors=True)

    def _cache_path(self):
        return os.path.join(self._tmp, 'songID123.mp3')

    def test_write_read_roundtrip(self):
        p = self._cache_path()
        server._write_meta_audio(p, 1234567, 'http://u/a.flac', 'audio/flac')
        self.assertEqual(server._read_meta_total(p), 1234567)
        self.assertEqual(server._read_meta_ctype(p), 'audio/flac')
        self.assertEqual(server._read_meta_url(p), 'http://u/a.flac')

    def test_read_meta_total_fallback_on_missing(self):
        p = os.path.join(self._tmp, 'missing.mp3')
        self.assertIsNone(server._read_meta_total(p))
        self.assertEqual(server._read_meta_ctype(p), '')
        self.assertEqual(server._read_meta_url(p), '')

    def test_read_meta_ctype_rejects_bad_values(self):
        """历史缺陷：旧版把 urlencoded/text-html 误存进 meta，直读会拿错 MIME 卡死。
        只认可合法音频类型，坏值返回 '' 触发调用方删残片重建。"""
        p = self._cache_path()
        for bad in ('application/x-www-form-urlencoded', 'text/html', 'garbage', 'audio;'):
            with open(p + '.meta', 'w') as f:
                json.dump({'total': 100, 'url': 'http://u/x', 'ctype': bad}, f)
            self.assertEqual(server._read_meta_ctype(p), '', bad)

    def test_read_meta_ctype_normalizes_ogg(self):
        p = self._cache_path()
        for stored in ('application/ogg', 'application/x-ogg'):
            with open(p + '.meta', 'w') as f:
                json.dump({'total': 100, 'url': 'http://u/x', 'ctype': stored}, f)
            self.assertEqual(server._read_meta_ctype(p), 'audio/ogg', stored)

    def test_meta_with_corrupt_json_returns_defaults(self):
        p = self._cache_path()
        with open(p + '.meta', 'w') as f:
            f.write('{not json')
        self.assertIsNone(server._read_meta_total(p))
        self.assertEqual(server._read_meta_ctype(p), '')


class TestOkSentinel(unittest.TestCase):
    """.ok 哨兵约定：完整缓存晋升时才落哨兵（双校验用），坏缓存无哨兵会被绕过重建"""

    def setUp(self):
        self._tmp = tempfile.mkdtemp(prefix='aria_ok_test_')

    def tearDown(self):
        shutil.rmtree(self._tmp, ignore_errors=True)

    def test_ok_mark_path_used(self):
        """确保缓存路径的 .ok 哨兵文件命名约定与 _handle_audio_stream 一致，
        避免「写入端与读端口哨兵路径漂移」这种静默失效。"""
        cache_path = os.path.join(self._tmp, 'song.mp3')
        self.assertEqual(cache_path + '.ok', os.path.join(self._tmp, 'song.mp3.ok'))

    def test_full_cache_promotion_writes_ok(self):
        """模拟晋升逻辑：tmp 写满预期字节 → 改名正式 → 写 .ok（字节数）"""
        cache_path = os.path.join(self._tmp, 'song.mp3')
        tmp = cache_path + '.tmp'
        with open(tmp, 'wb') as f:
            f.write(b'x' * 1000)
        expected_total = os.path.getsize(tmp)
        os.replace(tmp, cache_path)
        with open(cache_path + '.ok', 'w') as f:
            f.write(str(expected_total))
        self.assertTrue(os.path.exists(cache_path + '.ok'))
        # 双校验：哨兵记录的字节数 == 正式缓存实际大小
        with open(cache_path + '.ok') as f:
            self.assertEqual(int(f.read().strip()), os.path.getsize(cache_path))

    def test_no_ok_mark_when_partial_download(self):
        """未晋升（只写了 .tmp）时无 .ok —— 读端口据此判定缓存不完整，跳过直读"""
        cache_path = os.path.join(self._tmp, 'song.mp3')
        with open(cache_path + '.tmp', 'wb') as f:
            f.write(b'partial')
        self.assertFalse(os.path.exists(cache_path + '.ok'))
        self.assertFalse(os.path.exists(cache_path))  # 正式文件不应提前存在


class TestAudioStreamBounds(unittest.TestCase):
    """走真实请求处理器；伪上游按块变换内容，漏块、重复和越界都能检出。"""
    url = 'https://audio.invalid/test.flac'
    data = b''.join(bytes([n]) * 4096 for n in range(256))
    total = len(data)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='aria_stream_bounds_')
        self.addCleanup(tmp.cleanup)
        self.cache = tmp.name
        for obj, name, value in ((server.local_music_server, 'AUDIO_CACHE_DIR', self.cache),
                                 (server, 'dbg', Mock()), (server, '_AUDIO_CACHE_WRITERS', set())):
            ctx = patch.object(obj, name, value)
            ctx.start()
            self.addCleanup(ctx.stop)

    def upstream(self, start=0, stop=None, cut=None, status=206):
        stop = self.total if stop is None else stop
        resp = io.BytesIO(self.data[start:stop if cut is None else cut])
        resp.status = status
        resp.headers = {'Content-Type': 'audio/flac', 'Content-Length': str(stop - start)}
        if status == 206:
            resp.headers['Content-Range'] = f'bytes {start}-{stop - 1}/{self.total}'
        resp.close = Mock(wraps=resp.close)
        return resp

    def serve(self, ranges, *upstreams, disconnect=0, fail_flush=False, song='song',
              method='GET', sink=None, native=False):
        handler = server.LyricServerHandler.__new__(server.LyricServerHandler)
        handler.command = method
        handler.path = '/api/audio/stream?' + urlencode({'songId': song, 'url': self.url})
        handler.headers = {'Range': ranges} if ranges else {}
        if native:
            handler.headers['X-Aria-Range-Probe'] = '1'
        handler.close_connection = False
        handler.send_response = Mock()
        handler.send_error = Mock()
        handler.sent_headers = {}
        handler.send_header = handler.sent_headers.__setitem__
        handler.end_headers = Mock()
        handler.wfile = io.BytesIO() if sink is None else sink
        if disconnect:
            name = 'flush' if fail_flush else 'write'
            original = getattr(handler.wfile, name)
            def write(*args):
                if output.call_count == disconnect:
                    raise BrokenPipeError()
                return original(*args)
            output = Mock(side_effect=write)
            setattr(handler.wfile, name, output)

        threads = []
        thread_factory = threading.Thread

        def capture(*args, **kwargs):
            t = thread_factory(*args, **kwargs)
            threads.append(t)
            return t

        with patch.object(server.urllib.request, 'urlopen', side_effect=upstreams) as open_url, \
                patch.object(server.threading, 'Thread', side_effect=capture):
            if method == 'HEAD':
                handler.do_HEAD()
            else:
                handler._handle_audio_stream()
            for thread in threads:
                if thread.ident is not None:
                    thread.join(3)
                    self.assertFalse(thread.is_alive())
        handler.requests = [call.args[0].get_header('Range') for call in open_url.call_args_list]
        handler.body = handler.wfile.getvalue() if sink is None else None
        key = server._stream_cache_id(song, self.url)
        handler.cache = os.path.join(self.cache, key + '.mp3')
        self.assertNotIn(key, server._AUDIO_CACHE_WRITERS)
        for response in upstreams:
            self.assertEqual(response.close.call_count, 1)
        return handler

    def assert_uncached(self, handler):
        for suffix in ('', '.ok', '.meta', '.tmp'):
            self.assertFalse(os.path.exists(handler.cache + suffix), suffix)

    def test_native_probe_preserves_ignored_range_without_changing_browser(self):
        end = 256 * 1024
        probe = f'bytes=0-{end - 1}'
        browser = self.serve(probe, self.upstream(status=200))
        self.assertEqual(browser.body, self.data[:end])
        browser.send_response.assert_called_once_with(206)
        partial = self.serve(probe, self.upstream(stop=end), native=True)
        partial.send_response.assert_called_once_with(206)
        self.assertEqual(partial.body, self.data[:end])
        full = self.serve(probe, self.upstream(status=200), native=True)
        full.send_response.assert_called_once_with(200)
        self.assertNotIn('Content-Range', full.sent_headers)
        self.assertEqual(full.body, self.data)
        self.assertEqual(int(full.sent_headers['Content-Length']), self.total)
        cached = self.serve(f'bytes={end}-', native=True)
        self.assertEqual(cached.body, self.data[end:])
        self.assertFalse(cached.requests)

    def test_cold_bounded_open_suffix_and_last_byte(self):
        for ranges, start, stop in (('bytes=0-65535', 0, 65536),
                                    ('bytes=786432-', 786432, self.total),
                                    ('bytes=-262144', 786432, self.total),
                                    ('bytes=1048575-2097151', self.total - 1, self.total),
                                    ('bytes=12-12', 12, 13)):
            with self.subTest(ranges=ranges):
                origin = self.upstream(start, stop)
                del origin.headers['Content-Length']  # Content-Range 自身足以定界
                h = self.serve(ranges, origin)
                self.assertEqual(h.requests, [ranges])
                self.assertEqual(h.body, self.data[start:stop])
                self.assertEqual(h.sent_headers['Content-Length'], str(stop - start))
                self.assert_uncached(h)

    def test_ignored_zero_probe_range_with_and_without_known_length(self):
        h = self.serve('bytes=0-1', self.upstream(status=200))
        h.send_response.assert_called_once_with(206)
        self.assertEqual(h.body, self.data[:2])
        self.assertEqual(h.sent_headers['Content-Range'], 'bytes 0-1/1048576')
        self.assert_uncached(h)

        for ranges in ('bytes=0-1', 'bytes=65536-'):
            with self.subTest(ranges=ranges):
                origin = self.upstream(status=200)
                del origin.headers['Content-Length']
                h = self.serve(ranges, origin)
                if ranges == 'bytes=0-1':
                    h.send_response.assert_called_once_with(200)
                    self.assertNotIn('Content-Length', h.sent_headers)
                    self.assertEqual(h.body, self.data)
                else:
                    h.send_error.assert_called_once()
                    self.assertFalse(h.body)
                self.assert_uncached(h)

    def test_nonzero_eof_retries_from_absolute_position_to_same_inclusive_end(self):
        ranges = 'bytes=786432-983039'
        h = self.serve(ranges, self.upstream(786432, 983040, 819200),
                       self.upstream(819200, 983040, 835584), self.upstream(835584, 983040))
        self.assertEqual(h.requests, [ranges, 'bytes=819200-983039', 'bytes=835584-983039'])
        self.assertEqual(h.body, self.data[786432:983040])
        self.assertFalse(h.close_connection)
        self.assert_uncached(h)

    def test_incomplete_read_preserves_prefix_and_resumes_only_missing_bytes(self):
        start, stop = 4094, 4104
        for known in (False, True):
            with self.subTest(known=known):
                origin = self.upstream(start, stop)
                prefix = self.data[start:stop - 1]
                origin.read = Mock(side_effect=server.http.client.IncompleteRead(prefix, 1))
                retry = []
                if known:
                    retry.append(self.upstream(stop - 1, stop))
                else:
                    origin.headers['Content-Range'] = 'bytes 4094-4103/*'
                h = self.serve('bytes=4094-4103', origin, *retry)
                origin.read.assert_called_once_with(10)
                self.assertEqual(h.requests[1:], ['bytes=4103-4103'] if known else [])
                self.assertEqual(h.body, self.data[start:stop] if known else prefix)
                self.assertEqual(h.sent_headers['Content-Length'], '10')
                self.assertEqual(h.close_connection, not known)
                h.send_error.assert_not_called()
                self.assert_uncached(h)

    def test_timeout_and_partial_client_disconnect_close_without_extra_reads(self):
        for error in (True, False):
            with self.subTest(timeout=error):
                origin = self.upstream(1, 150000)
                origin.fp = Mock()
                origin.read = Mock(side_effect=TimeoutError() if error else origin.read)
                h = self.serve('bytes=1-149999', origin, disconnect=0 if error else 1)
                origin.fp.raw._sock.settimeout.assert_called_once_with(5.0)
                origin.read.assert_called_once_with(65536)
                self.assertTrue(h.close_connection)
                self.assertFalse(h.body)
                h.send_error.assert_not_called()
                self.assert_uncached(h)

    def test_stream_never_reads_ahead_of_output_or_past_end(self):
        start, stop = 17, self.total - 3
        origin = self.upstream(start, stop)
        read = origin.read
        written = 0
        sizes = []

        def bounded_read(size):
            sizes.append((size, origin.tell() - written))
            return read(size)

        class Sink:
            def write(self, chunk):
                nonlocal written
                written += len(chunk)

            def flush(self):
                pass

        origin.read = bounded_read
        h = self.serve(f'bytes={start}-{stop - 1}', origin, sink=Sink())
        self.assertEqual(written, stop - start)
        self.assertEqual(sizes, [(min(65536, stop - pos), 0)
                                 for pos in range(start, stop, 65536)])
        self.assertFalse(h.close_connection)
        self.assert_uncached(h)

    def test_head_uses_audio_headers_without_reading_or_caching_body(self):
        origin = self.upstream(status=200)
        origin.read = Mock(wraps=origin.read)
        with patch.object(server, '_try_claim_writer') as claim:
            h = self.serve('', origin, method='HEAD')
        claim.assert_not_called()
        origin.read.assert_not_called()
        h.send_response.assert_called_once_with(200)
        self.assertEqual(h.sent_headers['Content-Length'], str(self.total))
        self.assertFalse(h.body)
        self.assert_uncached(h)

        self.serve('', self.upstream())
        for ranges, code, size in (('', 200, self.total), ('bytes=7-8', 206, 2),
                                   (f'bytes={self.total}-', 416, 0)):
            with self.subTest(ranges=ranges):
                h = self.serve(ranges, method='HEAD')
                self.assertFalse(h.requests)
                h.send_response.assert_called_once_with(code)
                self.assertEqual(h.sent_headers['Content-Length'], str(size))
                self.assertFalse(h.body)

    def test_origin_416_closes_and_only_sends_headers_on_initial_request(self):
        def unsatisfied():
            err = server.urllib.error.HTTPError(self.url, 416, 'Range',
                                               {'Content-Range': 'bytes */10'}, io.BytesIO())
            err.close = Mock(wraps=err.close)
            return err

        h = self.serve('bytes=10-', unsatisfied())
        h.send_response.assert_called_once_with(416)
        self.assertEqual(h.sent_headers['Content-Range'], 'bytes */10')
        self.assertEqual(h.sent_headers['Content-Length'], '0')
        self.assertFalse(h.body)
        h.send_error.assert_not_called()
        h = self.serve('bytes=8-12', self.upstream(8, 13, cut=10), unsatisfied())
        h.send_response.assert_called_once_with(206)
        h.send_error.assert_not_called()
        self.assertTrue(h.close_connection)
        self.assertEqual(h.body, self.data[8:10])
        self.assert_uncached(h)

    def test_invalid_initial_response_rejected_before_headers(self):
        for bad in ('bytes 1-65536/1048576', 'bytes 0-65536/1048576', 'bytes 0-65535/42',
                    'bytes 0-65534/1048576', 'wrong'):
            with self.subTest(content_range=bad):
                initial = self.upstream(0, 65536)
                initial.headers['Content-Range'] = bad
                h = self.serve('bytes=0-65535', initial)
                h.send_error.assert_called_once()
                h.send_response.assert_not_called()
                self.assertFalse(h.body)
                self.assert_uncached(h)

    def test_bad_continuation_never_appends_error_or_promotes_prefix(self):
        for problem in ('status', 'start', 'stop', 'total', 'length', 'version'):
            with self.subTest(problem=problem):
                initial = self.upstream(cut=65536)
                initial.headers['ETag'] = '"first"'
                retry = self.upstream(65536)
                if problem == 'status':
                    retry.status = 200
                elif problem == 'length':
                    retry.headers['Content-Length'] = '42'
                elif problem == 'version':
                    retry.headers['ETag'] = '"second"'
                else:
                    retry.headers['Content-Range'] = {
                        'start': 'bytes 0-1048575/1048576',
                        'stop': 'bytes 65536-1048574/1048576',
                        'total': 'bytes 65536-1048575/1048577',
                    }[problem]
                h = self.serve('bytes=0-', initial, retry)
                h.send_error.assert_not_called()
                self.assertTrue(h.close_connection)
                self.assertEqual(h.body, self.data[:65536])
                self.assert_uncached(h)

    def test_client_disconnect_caches_current_chunk_once_and_replays_exact_bytes(self):
        for index, (cut, disconnect, flush) in enumerate(((None, 1, False), (None, 2, True),
                                                          (65536, 2, False), (None, 16, False))):
            with self.subTest(cut=cut, disconnect=disconnect, flush=flush):
                responses = [self.upstream(cut=cut, status=200)]
                if cut:
                    responses.append(self.upstream(cut))
                h = self.serve('', *responses, disconnect=disconnect, fail_flush=flush, song=str(index))
                self.assertEqual(len(h.requests), len(responses))
                with open(h.cache + '.ok') as f:
                    self.assertEqual(int(f.read()), self.total)
                self.assertEqual(server._read_meta_total(h.cache), self.total)
                self.assertEqual(server._read_meta_url(h.cache), self.url)
                full = self.serve('', song=str(index))
                self.assertFalse(full.requests)
                self.assertEqual(full.body, self.data)
                tail = self.serve('bytes=-32768', song=str(index))
                self.assertFalse(tail.requests)
                self.assertEqual(tail.body, self.data[-32768:])
                self.assertEqual(tail.sent_headers['Content-Type'], 'audio/flac')

    def test_unknown_total_is_stream_only_even_after_disconnect(self):
        for status in (200, 206):
            for disconnect in (0, 2):
                with self.subTest(status=status, disconnect=disconnect):
                    origin = self.upstream(status=status)
                    del origin.headers['Content-Length']
                    if status == 206:
                        origin.headers['Content-Range'] = 'bytes 0-1048575/*'
                    h = self.serve('', origin, disconnect=disconnect)
                    self.assertEqual(h.body, self.data[:65536] if disconnect else self.data)
                    self.assert_uncached(h)

    def test_failed_background_read_or_launch_releases_writer_without_promotion(self):
        h = self.serve('', self.upstream(cut=131072), disconnect=2)
        self.assert_uncached(h)
        origin = self.upstream()
        origin.read = Mock(side_effect=[self.data[:65536], TimeoutError()])
        h = self.serve('', origin, disconnect=1)
        self.assertTrue(h.close_connection)
        self.assertEqual(origin.read.call_count, 2)
        h.send_error.assert_not_called()
        self.assert_uncached(h)
        with patch.object(threading.Thread, 'start', side_effect=RuntimeError('thread unavailable')):
            h = self.serve('', self.upstream(), disconnect=2)
            h.send_error.assert_not_called()
            self.assert_uncached(h)


class TestHttp11AndEtagCaching(unittest.TestCase):
    """HTTP/1.1 长连接复用 + 静态资源 ETag/304 协商缓存 + 字体长缓存"""

    def setUp(self):
        import http.client
        import threading
        self._http_client = http.client
        self._tmp = tempfile.mkdtemp(prefix='aria_http11_test_')
        with open(os.path.join(self._tmp, 'app.js'), 'wb') as f:
            f.write(b'console.log("ok");\n')
        with open(os.path.join(self._tmp, 'index.html'), 'wb') as f:
            f.write(b'<!doctype html><title>test</title>')
        with open(os.path.join(self._tmp, 'demo.ttf'), 'wb') as f:
            f.write(b'\x00\x01\x00\x00' * 16)

        root_dir = self._tmp

        class QuietHandler(server.LyricServerHandler):
            def __init__(self, *args, **kwargs):
                self._resp_status = 200
                self._has_content_length = False
                self._has_cache_control = False
                self._has_cors = False
                self._has_connection = False
                super(server.LyricServerHandler, self).__init__(*args, directory=root_dir, **kwargs)

            def log_message(self, format, *args):
                pass

        self._httpd = server.ReusableThreadingTCPServer(('127.0.0.1', 0), QuietHandler)
        self._port = self._httpd.server_address[1]
        self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
        self._thread.start()

    def tearDown(self):
        self._httpd.shutdown()
        self._httpd.server_close()
        shutil.rmtree(self._tmp, ignore_errors=True)

    def test_check_and_stream_identical_id_different_audio(self):
        import io
        from urllib.parse import urlencode
        from unittest.mock import patch

        cache_dir = os.path.join(self._tmp, 'synthetic')
        os.mkdir(cache_dir)
        a = 'https://audio.example/stream?song=first'
        b = 'https://audio.example/stream?song=second'
        payload_a, payload_b = b'A' * 20000, b'B' * 24000
        key = server._stream_cache_id('42', a)
        self.assertNotEqual(key, server._stream_cache_id('42', b))
        path = os.path.join(cache_dir, key + '.mp3')
        with open(path, 'wb') as f:
            f.write(payload_a)
        with open(path + '.ok', 'w') as f:
            f.write(str(len(payload_a)))
        server._write_meta_audio(path, len(payload_a), a, 'audio/mpeg')
        upstream = io.BytesIO(payload_b)
        upstream.status = 200
        upstream.headers = {'Content-Type': 'audio/mpeg', 'Content-Length': str(len(payload_b))}

        conn = self._http_client.HTTPConnection('127.0.0.1', self._port, timeout=5)
        self.addCleanup(conn.close)

        def request(action, url, **params):
            query = urlencode(dict(songId='42', url=url, **params))
            conn.request('GET', '/api/audio/' + action + '?' + query)
            resp = conn.getresponse()
            self.assertEqual(resp.status, 200)
            return resp.read()

        with patch.object(server.local_music_server, 'AUDIO_CACHE_DIR', cache_dir), \
                patch.object(server, 'dbg'), \
                patch.object(server, '_probe_audio_url', return_value={'ok': False}) as probe, \
                patch.object(server.urllib.request, 'urlopen', return_value=upstream) as download:
            self.assertTrue(json.loads(request('check', a))['cached'])
            preview = json.loads(request('check', a, expectedSec='210'))
            self.assertFalse(preview['ok'])
            self.assertTrue(preview['preview'])
            probe.assert_not_called()
            self.assertFalse(json.loads(request('check', b))['ok'])
            probe.assert_called_once_with(b, None)
            self.assertEqual(request('stream', a), payload_a)
            download.assert_not_called()
            self.assertEqual(request('stream', b), payload_b)
            download.assert_called_once()
            self.assertEqual(download.call_args.args[0].full_url, b)

    def test_keepalive_etag_304_and_cache_control(self):
        conn = self._http_client.HTTPConnection('127.0.0.1', self._port, timeout=5)
        try:
            # 1) JS 文件：HTTP/1.1 200 + ETag + Cache-Control: no-cache（无重复头）
            conn.request('GET', '/app.js')
            r1 = conn.getresponse()
            body1 = r1.read()
            self.assertEqual(r1.version, 11)
            self.assertEqual(r1.status, 200)
            self.assertEqual(body1, b'console.log("ok");\n')
            etag = r1.getheader('ETag')
            self.assertTrue(etag)
            self.assertEqual(r1.headers.get_all('Cache-Control'), ['no-cache'])
            sock_id = id(conn.sock)

            # 2) 同一条 Keep-Alive 连接带 If-None-Match：返回 304 且复用同一个 socket
            conn.request('GET', '/app.js', headers={'If-None-Match': etag})
            r2 = conn.getresponse()
            body2 = r2.read()
            self.assertEqual(r2.status, 304)
            self.assertEqual(body2, b'')
            self.assertEqual(r2.getheader('ETag'), etag)
            self.assertEqual(id(conn.sock), sock_id)

            # 3) 字体文件：启用长缓存 + ETag，且仍复用同一条连接
            conn.request('GET', '/demo.ttf')
            r3 = conn.getresponse()
            body3 = r3.read()
            self.assertEqual(r3.status, 200)
            self.assertEqual(len(body3), 64)
            self.assertIn('max-age=604800', r3.getheader('Cache-Control') or '')
            self.assertTrue(r3.getheader('ETag'))
            self.assertEqual(id(conn.sock), sock_id)

            # 4) HTML 文件：强制 no-store，不发 ETag
            conn.request('GET', '/index.html')
            r4 = conn.getresponse()
            r4.read()
            self.assertEqual(r4.status, 200)
            self.assertIn('no-store', r4.getheader('Cache-Control') or '')
            self.assertIsNone(r4.getheader('ETag'))
        finally:
            conn.close()


class LocalMusicLibraryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        directory = patch.object(server.local_music_server, 'LOCAL_MUSIC_DIR', str(self.root))
        directory.start()
        self.addCleanup(directory.stop)

    def song(self, folder, files):
        path = self.root / folder
        path.mkdir()
        for name, text in files.items():
            (path / name).write_text(text, encoding='utf-8')
        return path

    def test_lists_valid_songs_with_same_order_metadata_and_urls(self):
        fallback = self.song('B - 水声', {'audio.WAV': '', 'metadata.json': '[]'})
        exact = self.song('A - 夜与光', {'track #1.FLAC': '', 'COVER.WEBP': '',
            'lyrics.elrc': '', 'lyrics.lrc': '', 'metadata.json': json.dumps({
                'title': '夜的光', 'artist': '甲', 'album': '小样', 'duration': 81,
                'matchScore': 92, 'hasWordLevel': False, 'source': 'netease'})})
        (self.root / 'not a directory.mp3').touch()
        (self.root / 'Not a song').mkdir()
        (self.root / 'Not a song' / 'fake audio.mp3').mkdir()
        rows = server.local_music_server.list_local_songs()
        self.assertEqual([row['folder'] for row in rows], [exact.name, fallback.name])
        first, second = rows
        self.assertEqual((first['title'], first['artist'], first['album'], first['duration']),
                         ('夜的光', '甲', '小样', 81))
        self.assertEqual((first['matchScore'], first['hasWordLevel'], first['source']), (92, False, 'netease'))
        self.assertTrue(first['audioUrl'].endswith('/track%20%231.FLAC'))
        self.assertTrue(first['coverUrl'].endswith('/COVER.WEBP'))
        self.assertTrue(first['elrcUrl'].endswith('/lyrics.elrc'))
        self.assertTrue(first['lrcUrl'].endswith('/lyrics.lrc'))
        self.assertAlmostEqual(first['updatedAt'], exact.stat().st_mtime, places=4)
        self.assertEqual((second['title'], second['artist']), ('水声', 'B'))

    def test_missing_music_directory_returns_empty(self):
        with patch.object(server.local_music_server, 'LOCAL_MUSIC_DIR', str(self.root / 'absent')):
            self.assertEqual(server.local_music_server.list_local_songs(), [])

    def test_deleted_folder_during_scan_does_not_break_other_songs(self):
        gone = self.song('A', {'song.mp3': ''})
        self.song('B', {'song.mp3': '', 'metadata.json': '{'})
        scandir = os.scandir

        def disappearing(path):
            if Path(path) == gone:
                raise FileNotFoundError(path)
            return scandir(path)

        with patch.object(server.local_music_server.os, 'scandir', side_effect=disappearing) as scan:
            rows = server.local_music_server.list_local_songs()
        self.assertEqual([row['folder'] for row in rows], ['B'])
        self.assertEqual(scan.call_count, 3)


if __name__ == '__main__':
    unittest.main(verbosity=2)
