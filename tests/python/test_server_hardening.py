"""Offline HTTP, vendor, process and persistence regressions for Wave 1A."""
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from copy import deepcopy
from email.message import Message
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch
import urllib.error
import urllib.request
from urllib.parse import quote, parse_qs, urlsplit

import port_utils
import selfhost_service as sh
import server


class Response(io.BytesIO):
    def __init__(self, data=b'{}', status=200, **headers):
        super().__init__(data)
        self.status = status
        self.headers = Message()
        for name, value in headers.items():
            self.headers[name.replace('_', '-')] = value

    def getcode(self):
        return self.status


class Offline(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.tmp = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.stub = stack.enter_context
        self.stub(patch('socket.getaddrinfo', side_effect=AssertionError('unexpected network')))
        self.stub(patch.object(sh, '_STATE', {k: sh._Service(v.base) for k, v in sh._STATE.items()}))
        self.stub(patch.object(sh, '_SERVICE_CONFIG', deepcopy(sh._DEFAULT_SERVICE_CONFIG)))
        self.stub(patch.object(sh, '_SERVICES', deepcopy(sh._SERVICES)))
        self.stub(patch.object(sh, '_LG_CACHE', {}))
        self.stub(patch.object(sh, '_NET_PR', dict(at=0, ok=False, uid='')))
        self.stub(patch.object(sh, '_PERSIST_PATH', str(self.tmp / 'sessions.json')))
        self.stub(patch.object(sh, '_CONFIG_PERSIST_PATH', str(self.tmp / 'settings.json')))


class TestHTTP(Offline):
    def setUp(self):
        super().setUp()
        self.web = self.tmp / 'web'
        self.web.mkdir()
        self.stub(patch.object(server, 'DIRECTORY', str(self.web)))
        self.stub(patch.object(server, 'dbg'))
        self.open = self.stub(patch.object(server._HTTP, 'open', side_effect=AssertionError('unexpected HTTP')))
        self.logs = self.stub(patch('sys.stderr', new_callable=io.StringIO))

    def request(self, path, method='GET', headers='', body=b'', address='127.0.0.1'):
        # 运行标准库真实解析器，不启动监听端口或后台线程。
        wire = (f'{method} {path} HTTP/1.1\r\nHost: localhost:8001\r\n'
                f'Connection: close\r\n{headers}\r\n').encode() + body
        response = bytearray()
        sock = Mock()
        sock.makefile.return_value = io.BytesIO(wire)
        sock.sendall.side_effect = response.extend
        server.LyricServerHandler(sock, (address, 1234), Mock())
        head, sep, payload = bytes(response).partition(b'\r\n\r\n')
        self.assertTrue(sep)
        self.assertNotIn(b'HTTP/1.1 ', payload)
        lines = head.decode('latin-1').split('\r\n')
        self.headers = dict(line.split(': ', 1) for line in lines[1:])
        if method != 'HEAD':
            self.assertEqual(int(self.headers.get('Content-Length', len(payload))), len(payload))
        else:
            self.assertFalse(payload)
        return int(lines[0].split()[1]), payload

    def post(self, path, data):
        return self.request(path, 'POST', f'Content-Length: {len(data)}\r\n', data)

    def test_asset_traversal_and_windows_aliases(self):
        for fragment in ('../', '%2e%2e/', '..%5c', '%5c%5chost/', '%00', 'c%3a/', 'file:stream',
                         'a\\..\\', 'NUL.', 'aux.txt', '..%20/', '%2fhost/'):
            for method in ('GET', 'HEAD'):
                with self.subTest(fragment=fragment, method=method):
                    self.assertEqual(self.request('/' + fragment + 'x', method)[0], 403)
        for prefix in ('/local_music/', '/api/ai-audio/stems/', '/icons/'):
            self.assertEqual(self.request(prefix + 'a/..%5cx')[0], 403)

    def test_link_escape_including_implicit_directory_index(self):
        outside = self.tmp / 'outside'
        outside.write_bytes(b'forbidden')
        resolve = os.path.realpath
        for name, url in [('alias', '/alias'), ('index.html', '/')]:
            # Windows 机器未必授予创建符号链接权限，模拟系统解析后的最终路径。
            def real(path):
                return str(outside) if Path(path).name == name else resolve(path)
            with patch.object(os.path, 'realpath', side_effect=real):
                self.assertEqual(self.request(url)[0], 403)
                self.assertEqual(self.request(url, 'HEAD')[0], 403)

    def test_static_range_and_cache_headers(self):
        (self.web / 'a b.js').write_bytes(b'hello')
        self.assertEqual(self.request('/a%20b.js?x=1', headers='Range: bytes=1-3\r\n'), (206, b'ell'))
        self.assertEqual(self.headers['Cache-Control'], 'no-cache')
        self.assertEqual(self.headers['Access-Control-Allow-Origin'], '*')
        self.assertEqual(self.request('/a%20b.js', headers='If-None-Match: ' + self.headers['ETag'] + '\r\n')[0], 304)
        self.assertEqual(self.request('/a%20b.js', 'HEAD')[0], 200)
        self.assertEqual(self.request('/a%20b.js', headers='Range: bytes=0-1,2-3\r\n')[0], 416)

    def test_file_growth_does_not_overrun_framing(self):
        (self.web / 'x.js').write_bytes(b'abc')
        with patch('builtins.open', return_value=io.BytesIO(b'abcdef')):
            self.assertEqual(self.request('/x.js'), (200, b'abc'))

    def test_local_write_and_delete_paths(self):
        music = server.local_music_server
        with patch.object(music, 'LOCAL_MUSIC_DIR', str(self.tmp)), \
                patch.object(music, 'FONT_DIR', str(self.tmp)), \
                patch.object(music, 'handle_delete_song') as delete, \
                patch.object(music, 'handle_save_song') as save, \
                patch.object(music, 'handle_upload_custom_lrc') as lyrics, \
                patch.object(music, 'handle_delete_font') as font:
            for path, key in [('local-music/delete', 'folder'), ('local-music/save', 'tempFolder'),
                              ('local-music/upload-custom-lrc', 'folder'), ('font/delete', 'fileName')]:
                for name in ('..', '.', '../x', 'C:\\x', '\\\\host\\path', 'x:y', 'x\x00'):
                    status, _ = self.post('/api/' + path, json.dumps({key: name}).encode())
                    self.assertIn(status, (400, 403))
            for handler in (delete, save, lyrics, font):
                handler.assert_not_called()

    def test_local_cover_uses_bounded_download_or_skips(self):
        music = server.local_music_server
        with patch.object(music, 'LOCAL_MUSIC_DIR', str(self.tmp)), \
                patch.object(music, 'handle_save_song', return_value={'success': True}) as save:
            self.open.side_effect = [Response(b'abc'), Response(Content_Length='99999999')]
            for url, content in [('https://example/x', 'YWJj'), ('https://example/y', None), ('file:///x', None)]:
                payload = json.dumps(dict(tempFolder='web', coverUrl=url)).encode()
                self.assertEqual(self.post('/api/local-music/save', payload)[0], 200)
                data = save.call_args.args[0]
                self.assertNotIn('coverUrl', data)
                self.assertEqual(data.get('coverBase64'), content)
            self.assertEqual(self.open.call_count, 2)

    def test_reject_bad_framing_before_mutation(self):
        with patch.object(server.local_music_server, 'save_user_config') as save:
            for header, expected in [
                ('', 411), ('Content-Length: 0', 400), ('Content-Length: -1', 400),
                ('Content-Length: +2', 400), ('Content-Length: 1e3', 400),
                ('Content-Length: 2\r\nContent-Length: 2', 400),
                ('Transfer-Encoding: chunked', 400), ('Content-Length: 9', 400),
                (f'Content-Length: {server._MAX_BODY + 1}', 413),
            ]:
                with self.subTest(header=header):
                    status, data = self.request('/api/config/save', 'POST', header + '\r\n', b'{}')
                    self.assertEqual(status, expected)
                    self.assertIn('error', json.loads(data))
            save.assert_not_called()
        for method in ('GET', 'HEAD', 'OPTIONS'):
            self.assertEqual(self.request('/proxy', method, 'Content-Length: 1\r\n')[0], 400)

    def test_bad_json_never_clears_splash_or_reaches_login(self):
        with patch.object(server.os, 'remove') as remove, patch.object(sh, 'set_service_config') as save:
            for path in ('/api/mods/splash', '/api/selfhost/qq/config', '/api/ai-audio/transcribe',
                         '/api/local-music/delete', '/api/remote/cmd'):
                for payload in (b'[1]', b'null', b'"s"', b'{', b'\xff', b'{"a":NaN}', b'{"a":1e500}', b'[' * 1200):
                    self.assertEqual(self.post(path, payload)[0], 400)
            remove.assert_not_called()
            save.assert_not_called()
        self.assertEqual(self.post('/api/selfhost/qq/check', b'{"key":[1]}')[0], 400)
        self.assertEqual(self.post('/api/selfhost/qq/config', b'{"config":[]}')[0], 400)
        self.assertEqual(self.post('/api/remote/cmd', b' ' * 4097)[0], 413)

    def test_valid_bodyless_and_delegated_requests(self):
        with patch.object(sh, 'logout', return_value={'ok': True}):
            self.assertEqual(self.post('/api/selfhost/qq/logout', b'')[0], 200)
        with patch.object(server.remote_bus, 'push_cmd', return_value=2) as push:
            self.assertEqual(self.post('/api/remote/cmd', b'{"cmd":"play"}')[0], 200)
            push.assert_called_once_with('play', None, '127.0.0.1')

    def test_api_failure_sanitized_and_nonfinite_duration(self):
        with patch.object(server.qq_resolver, 'resolve', side_effect=RuntimeError('private')) as resolve:
            status, data = self.request('/api/qq/resolve?mid=private&dur=inf')
            self.assertEqual(status, 500)
            self.assertIsNone(resolve.call_args.kwargs['dur'])
            self.assertNotIn(b'private', data)
            self.assertNotIn('private', self.logs.getvalue())

    def test_proxy_and_audio_validation(self):
        for url in ('file:///x', 'ftp://x', 'https://', 'http://a:99999', 'http://[bad',
                    'http://a\\x', 'http://a\r\nX:x', 'https://a@b'):
            for prefix in ('/proxy?url=', '/api/audio/stream?songId=1&url=', '/api/audio/check?url='):
                status, data = self.request(prefix + quote(url))
                self.assertIn(status, (200, 400))
                self.assertFalse(json.loads(data).get('ok'))
        for origin in ('http://localhost.example', 'http://127.0.0.12', 'http://localhost:8001@foo',
                       'http://localhost:8001\r\nOrigin: http://other'):
            self.assertEqual(self.request('/proxy?url=https://x', headers=f'Origin: {origin}\r\n')[0], 403)
        self.request('/api/audio/check?url=https://x&referer=a%0d%0aB')
        self.assertEqual(self.request('/api/audio/stream?url=https://x&songId=x', headers='Range: bad\r\n')[0], 400)
        self.open.assert_not_called()

    def test_proxy_bounds_and_error_cleanup(self):
        with patch.object(server, '_MAX_BODY', 4):
            for headers in ({}, {'Content_Length': '6'}, {'Content_Length': '-3'},
                            {'Content_Length': 'abc'}, {'Content_Type': 'text/html\r\nBad: 1'},
                            {'Content_Length': '4'}, {'Content_Length': '2', 'Transfer_Encoding': 'chunked'}):
                response = Response(b'12345' if not headers else b'12', **headers)
                self.open.side_effect = [response]
                status, data = self.request('/proxy?url=https://x')
                self.assertEqual(status, 502)
                self.assertIn('error', json.loads(data))
                self.assertTrue(response.closed)
        self.open.side_effect = [TimeoutError('private')]
        status, data = self.request('/proxy?url=https://x?private')
        self.assertEqual(status, 502)
        self.assertNotIn(b'private', data)
        self.assertNotIn('private', self.logs.getvalue())

    def test_proxy_success_and_amll_404(self):
        fp = Response()
        self.open.side_effect = [Response(b'123'), urllib.error.HTTPError('https://x', 404, 'missing', {}, fp)]
        self.assertEqual(self.request('/proxy?url=https://x', headers='Origin: http://localhost:8001\r\n'), (200, b'123'))
        self.assertIn('sandbox', self.headers['Content-Security-Policy'])
        self.assertEqual(self.request('/proxy?url=https://x'), (200, b''))
        self.assertEqual(self.headers['X-Proxy-Status'], '404')
        self.assertTrue(fp.closed)

    def test_redirects_bounded_and_strip_private_headers(self):
        handler = server._HttpRedirect()
        handler.parent = Mock()
        req = urllib.request.Request('https://x/a', headers={'Cookie': 'private', 'Range': 'bytes=0-'})
        req.timeout = 1
        for location in ('file:///x', 'ftp://x', 'http://x', 'https://x\r\nZ: 1', ''):
            fp = Response()
            with self.assertRaises(ValueError):
                handler.http_error_302(req, fp, 302, '', {'Location': location})
            self.assertTrue(fp.closed)
        handler.http_error_302(req, Response(), 302, '', {'Location': 'https://other/x'})
        redirected = handler.parent.open.call_args.args[0]
        self.assertNotIn('Cookie', redirected.headers)
        self.assertEqual(redirected.get_header('Range'), 'bytes=0-')
        req._hops = 5
        with self.assertRaises(ValueError):
            handler.http_error_302(req, Response(), 302, '', {'Location': '/loop'})

    def test_audio_bounds_and_local_forwarding(self):
        response = Response(b'aa', Content_Length='2')
        self.open.side_effect = [response]
        with patch.object(server, '_MAX_AUDIO', 1):
            self.assertEqual(self.request('/api/audio/stream?url=https://x&songId=s')[0], 502)
        self.assertTrue(response.closed)
        with patch.object(server, '_ensure_ai_audio_worker', return_value=True), \
                patch.object(port_utils._LOCAL_OPENER, 'open', return_value=Response()) as post:
            self.assertEqual(self.post('/api/ai-audio/transcribe', b'{}'), (200, b'{}'))
            self.assertEqual(post.call_args.args[0].data, b'{}')

    def test_retry_flag_reaches_qq_resolver_only_when_requested(self):
        with patch.object(server.qq_resolver, 'resolve', return_value={'ok': False}) as resolve:
            for suffix, skip in (('', False), ('&skip_cache=0', False), ('&skip_cache=1', True)):
                status, _ = self.request('/api/qq/resolve?mid=sample&dur=180&q=flac' + suffix)
                self.assertEqual(status, 200)
                resolve.assert_called_with('sample', dur=180, quality='flac', skip_cache=skip)

    def test_audio_worker_uses_requesting_server_port_even_when_reused(self):
        with patch.object(server, 'PORT', 8023), patch.object(server, '_AI_AUDIO_PORT', 18101), \
                patch.object(server, '_ensure_ai_audio_worker', return_value=True), \
                patch.object(port_utils._LOCAL_OPENER, 'open', side_effect=lambda *a, **kw: Response()) as send:
            for src in ('/proxy?url=x%26y', 'https://audio.invalid/test', 'http://localhost:8023/test'):
                request = dict(audioUrl=src, filename='sample.flac')
                self.assertEqual(self.post('/api/ai-audio/align', json.dumps(request).encode())[0], 200)
                req = send.call_args.args[0]
                self.assertEqual(req.full_url, 'http://127.0.0.1:18101/align')
                if src.startswith('/'):
                    request['audioUrl'] = 'http://127.0.0.1:8023' + src
                self.assertEqual(json.loads(req.data), request)

    def test_spawn_passes_bound_main_and_worker_ports(self):
        with patch.object(server, 'PORT', 8023), patch.object(server, '_AI_AUDIO_PORT', 18090), \
                patch.object(server, '_AI_AUDIO_PROC', None), patch.object(server, '_SIDECAR_EXIT', threading.Event()), \
                patch.object(port_utils, 'probe_local_http', side_effect=[False, True]), \
                patch.object(port_utils, 'find_available_port', return_value=(18101, 'fallback')), \
                patch.object(server.os.path, 'isfile', return_value=True), patch.object(subprocess, 'Popen') as spawn:
            self.assertTrue(server._ensure_ai_audio_worker(False))
            env = spawn.call_args.kwargs['env']
            self.assertEqual((env['ARIA_PORT'], env['ARIA_AI_AUDIO_PORT']), ('8023', '18101'))
            version = json.loads(self.request('/api/version')[1])
            self.assertEqual((version['port'], version['ai_audio_port']), (8023, 18101))

    def test_vendor_query_only_decoded_once(self):
        with patch.object(sh, 'proxy_drop_in', return_value=(200, {}, b'{}')) as proxy:
            self.request('/api/selfhost/qq/proxy?path=%2Fx%3Fa%3Db%2526c')
            self.assertEqual(proxy.call_args.args[2], '/x?a=b%26c')

    def test_rank_cache_threaded_eviction_and_expiry(self):
        cls = server.LyricServerHandler
        with patch.object(cls, '_RANK_CACHE', OrderedDict()), patch.object(cls, '_RANK_MAX', 5), \
                patch.object(cls, '_RANK_BYTES', 12), ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda i: cls._rank_cache(str(i), b'xxxx'), range(80)))
            self.assertEqual(len(cls._RANK_CACHE), 3)
            for i in range(10):
                cls._rank_cache(str(i), b'x')
            self.assertEqual(len(cls._RANK_CACHE), 5)
            self.assertEqual(cls._rank_cache('9')[1], b'x')
            with patch.object(cls, '_RANK_CACHE_TTL', 0):
                self.assertIsNone(cls._rank_cache('9'))
                self.assertFalse(cls._RANK_CACHE)

    def test_shutdown_is_local_and_exact(self):
        with patch.object(server.threading, 'Thread') as start:
            self.assertEqual(self.request('/api/shutdown', address='192.0.2.1')[0], 403)
            self.assertEqual(self.request('/api/shutdown', headers='Sec-Fetch-Site: cross-site\r\n')[0], 403)
            self.assertEqual(self.request('/api/shutdown-other')[0], 404)
            start.assert_not_called()

    def test_packaged_worker_does_not_launch_server_exe(self):
        with patch.object(server.sys, 'frozen', True, create=True), \
                patch.object(port_utils, 'probe_local_http', return_value=False) as probe, \
                patch.object(port_utils, 'find_available_port', return_value=(18090, 'free')), \
                patch.object(server.os.path, 'isfile', side_effect=lambda p: p.endswith('ai_audio_worker.py')), \
                patch.object(server, '_AI_AUDIO_PORT', 18090), patch.object(subprocess, 'Popen') as spawn:
            self.assertFalse(server._ensure_ai_audio_worker(False))
            self.assertIn('aria-ai-audio-worker', probe.call_args.args)
            spawn.assert_not_called()

    def test_only_owned_sidecars_are_stopped(self):
        with patch.object(port_utils, 'probe_local_http') as probe, \
                patch.object(server, '_SHAZAM_PROC', 'one'), patch.object(server, '_AI_AUDIO_PROC', 'two'), \
                patch.object(server, '_SIDECAR_EXIT', threading.Event()), patch.object(sh, '_kill_proc_tree') as kill:
            server._shutdown_server_process()
            probe.assert_not_called()
            self.assertEqual([c.args[0] for c in kill.call_args_list], ['one', 'two'])
            self.assertTrue(server._SIDECAR_EXIT.is_set())
            self.assertIsNone(server._AI_AUDIO_PROC)
            self.assertIsNone(server._SHAZAM_PROC)


class TestSessions(Offline):
    def test_failed_replace_preserves_previous_and_removes_temporary(self):
        path = Path(sh._PERSIST_PATH)
        sh.set_cookie('qq', 'uin=7')
        previous = path.read_bytes()
        with patch.object(sh.os, 'replace', side_effect=PermissionError) as replace:
            sh.logout('qq')
            self.assertEqual(Path(replace.call_args.args[0]).parent, path.parent)
        self.assertEqual(path.read_bytes(), previous)
        self.assertEqual(list(self.tmp.iterdir()), [path])
        with patch.object(sh.json, 'dump', side_effect=OSError):
            self.assertFalse(sh._persist_login())
        self.assertEqual(list(self.tmp.iterdir()), [path])

    def test_concurrent_persistence(self):
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda i: sh.set_cookie('qq', f'uin={i}'), range(1, 17)))
        record = json.loads(Path(sh._PERSIST_PATH).read_text())['qq']
        self.assertEqual(record['cookie'], 'uin=' + record['uid'])
        self.assertEqual(record['uid'], sh._STATE['qq'].uid)
        self.assertEqual(len(list(self.tmp.iterdir())), 1)
        sh.set_service_config('qq', {'fallbackMode': False})
        self.assertFalse(json.loads(Path(sh._CONFIG_PERSIST_PATH).read_text())['qq']['fallbackMode'])

    def test_corrupt_and_mixed_login_records(self):
        path = Path(sh._PERSIST_PATH)
        sh._STATE['qq'].cookie = 'uin=9'
        for bad in (b'{"qq":', b'[]', b'\xff'):
            path.write_bytes(bad)
            sh._restore_login()
            self.assertEqual(path.read_bytes(), bad)
            self.assertEqual(sh._STATE['qq'].cookie, 'uin=9')
        path.write_text(json.dumps({'kugou': [1], 'qq': {'cookie': {}, 'uid': 9},
                                    'netease': {'cookie': 'test=a; Path=/; Secure', 'uid': '7'}}))
        sh._restore_login()
        self.assertEqual(sh._STATE['qq'].cookie, 'uin=9')
        self.assertEqual(sh._STATE['qq'].uid, '9')
        self.assertEqual(sh._STATE['netease'].cookie, 'test=a')
        self.assertFalse(sh.set_cookie('qq', 'a=b\r\nx:y')['ok'])
        self.assertEqual(sh._STATE['qq'].cookie, 'uin=9')

    def test_logout_during_uid_and_profile_lookup(self):
        def delayed(*args):
            sh.logout('netease')
            return 200, {'profile': {'userId': 42, 'nickname': 'previous'}}, b''
        with patch.object(sh, 'proxy_request', side_effect=delayed):
            svc = sh._STATE['netease']
            svc.cookie = 'test=a'
            self.assertEqual(sh._fetch_netease_uid('netease'), '')
            self.assertEqual(svc.uid, '')
            svc.cookie = 'test=b'
            self.assertFalse(sh._verify_login('netease'))
            self.assertFalse(svc.nickname)
            self.assertNotIn('netease', sh._LG_CACHE)

    def test_stale_login_and_negative_cache(self):
        svc = sh._STATE['netease']
        session = svc.session
        sh.logout('netease')
        self.assertFalse(sh._commit_login('netease', 'test=a', '7', session))
        svc.cookie = 'test=b'
        with patch.object(sh, '_fetch_netease_uid', return_value='') as fetch:
            self.assertEqual(sh._resolve_uid('netease'), '')
            self.assertEqual(sh._resolve_uid('netease'), '')
            fetch.assert_called_once()
        with patch.object(sh, 'proxy_request', return_value=(503, {}, b'')):
            self.assertTrue(sh._verify_login('netease'))
            self.assertNotIn('netease', sh._LG_CACHE)

    def test_failed_checkin_dispatch_does_not_latch(self):
        with patch.object(sh, '_CHECKIN', dict(sh._CHECKIN)), patch.object(sh.threading, 'Thread') as thread:
            sh._STATE['kugou'].cookie = 'token=test;userid=7'
            thread.return_value.start.side_effect = RuntimeError('private')
            self.assertFalse(sh.start_kugou_checkin()['ok'])
            status = sh.kugou_checkin_status()
            self.assertFalse(status['running'])
            self.assertTrue(status['done'])
            self.assertNotIn('private', str(status))

    def test_status_does_not_mix_sessions_during_slow_probe(self):
        svc = sh._STATE['qq']
        svc.alive, svc.cookie, svc.uid = True, 'uin=9', '9'
        def stop_during_probe(name):
            sh.logout(name)
            sh.stop_service(name)
            return True
        with patch.object(sh.os.path, 'isdir', return_value=True), \
                patch.object(sh, '_EXPOSE_CACHE', {}), patch.object(sh, '_ensure_running_async'), \
                patch.object(sh, '_state_is_ok', return_value=True), patch.object(sh, '_verify_login', return_value=True), \
                patch.object(sh, '_exposed_cached', side_effect=stop_during_probe):
            state = sh.status_all()['qq']
        self.assertFalse(state['alive'] or state['exposed'] or state['loggedIn'] or state['uid'])

    def test_late_qr_cannot_restore_temporary_session(self):
        def after_logout(name, *args):
            sh.logout(name)
            return 200, {'data': {'qrcode': 'example'}}, b'', ['example=1']
        with patch.object(sh, '_proxy_raw', side_effect=after_logout):
            sh._get_qr_kugou('kugou')
        self.assertFalse(sh._STATE['kugou'].tmp)


class TestVendor(Offline):
    def setUp(self):
        super().setUp()
        self.running = self.stub(patch.object(sh, 'ensure_running', return_value=True))
        self.open = self.stub(patch.object(sh._LOCAL_OPENER, 'open'))
        self.stub(patch.object(sh, '_now_ms', return_value=1234567890123))

    def test_timestamp_query_fragment_and_encoding(self):
        for name in sh._STATE:
            sh._STATE[name].cookie = 'test=local'
            self.open.side_effect = [Response(), Response()]
            sh.proxy_drop_in(name, 'GET', '/test?a=中文%26b#fragment')
            url = self.open.call_args.args[0].full_url
            query = parse_qs(urlsplit(url).query)
            self.assertEqual(query['_t'], ['1234567890123'])
            self.assertEqual(query['a'], ['中文&b'])
            self.assertNotIn('#', url)
            sh.proxy_drop_in(name, 'GET', '/test?_t=7#old')
            self.assertEqual(parse_qs(urlsplit(self.open.call_args.args[0].full_url).query)['_t'], ['7'])
        self.assertEqual(sh._timestamped('/x?a=1#f'), '/x?a=1&_t=1234567890123#f')

    def test_invalid_vendor_route_or_header(self):
        for path in ('@x/', 'https://x/', '//x', '/\\x', '/x\r\nbad'):
            self.assertEqual(sh.proxy_drop_in('qq', 'GET', path)[0], 400)
        self.running.assert_not_called()
        self.assertEqual(sh.proxy_request('qq', 'GET', '/', headers={'Cookie': 'x\r\n bad'})[0], 400)
        self.open.assert_not_called()

    def test_vendor_error_and_non_json_contract(self):
        sh._STATE['qq'].cookie = 'test=private'
        error = Response(b'private')
        bad = Response(b'aa', Content_Length='-1')
        self.open.side_effect = [TimeoutError('private'), ConnectionResetError('private'),
                                 urllib.error.HTTPError('http://local', 503, 'private', {}, error),
                                 bad, Response(b'plain'), Response(b'{"response":{"code":0}}')]
        for status in (502, 502, 503, 502):
            result = sh.proxy_drop_in('qq', 'GET', '/x?key=private')
            self.assertEqual(result[0], status)
            self.assertIn('error', result[1])
            self.assertNotIn('private', str(result))
        self.assertTrue(error.closed and bad.closed)
        self.assertEqual(sh.proxy_drop_in('qq', 'GET', '/x'), (200, 'plain', b'plain'))
        self.assertEqual(sh.proxy_drop_in('qq', 'GET', '/x')[1]['response']['code'], 0)

    def test_dead_child_retries_get_only_once(self):
        sh._STATE['qq'].proc = Mock()
        sh._STATE['qq'].proc.poll.return_value = 1
        self.open.side_effect = ConnectionResetError()
        self.assertEqual(sh.proxy_drop_in('qq', 'GET', '/x')[0], 502)
        self.assertEqual(self.open.call_count, 2)
        self.assertEqual(sh.proxy_drop_in('qq', 'POST', '/x', {})[0], 502)
        self.assertEqual(self.open.call_count, 3)

    def test_vendor_json_errors_preserve_safe_fields(self):
        self.open.side_effect = [Response(b'{"code":502,"message":"busy"}', 502),
                                 Response(b'{"error":"token=private"}', 400)]
        status, parsed, raw = sh.proxy_drop_in('qq', 'GET', '/x')
        self.assertEqual(status, 502)
        self.assertEqual(parsed, json.loads(raw))
        self.assertEqual(parsed['message'], 'busy')
        self.assertNotIn('private', str(sh.proxy_drop_in('qq', 'GET', '/x')))

    def test_final_shutdown_blocks_new_starts_and_waits_outside_lock(self):
        with patch.object(sh, '_EXITING', False), patch.object(sh, '_EXPOSE_CACHE', {}):
            svc = sh._STATE['qq']
            flight, owner = sh._claim_start('qq')
            self.assertTrue(owner)
            sh._finish_start('qq', flight, 'token=private')
            self.assertNotIn('private', svc.err)
            svc.transition = Mock()
            svc.transition.wait.side_effect = lambda timeout: self.assertFalse(sh._STATE_LOCK.locked())
            sh.shutdown_all(final=True)
            svc.transition.wait.assert_called_once()
            self.assertEqual(sh._claim_start('qq'), (None, False))

    def test_probe_accepts_404_closes_error_and_rejects_redirect(self):
        fp = Response()
        self.open.side_effect = urllib.error.HTTPError('http://local', 404, '', {}, fp)
        self.assertTrue(sh._probe_alive('qq'))
        self.assertTrue(fp.closed)
        for opener in (sh._LOCAL_OPENER, port_utils._LOCAL_OPENER):
            guard = next(h for h in opener.handlers if isinstance(h, port_utils.NoRedirect))
            fp = Response()
            with self.assertRaises(urllib.error.URLError):
                guard.http_error_301(None, fp, 301, '', {'Location': 'https://other'})
            self.assertTrue(fp.closed)

    def test_guard_preserves_preloads_and_heap_setting(self):
        opts = '--require "C:/Program Files/test.js" --max_old_space_size=144'
        with patch.dict(os.environ, {'NODE_OPTIONS': opts}, clear=True), \
                patch.object(sh.subprocess, 'Popen') as spawn:
            sh._spawn_vendor('kugou', 'node')
            env = spawn.call_args.kwargs['env']
            self.assertEqual(env['NODE_OPTIONS'], '--require ../../scripts/vendor-loopback-guard.cjs ' + opts)
            with patch.object(sh.os.path, 'isfile', return_value=False), self.assertRaises(FileNotFoundError):
                sh._spawn_vendor('kugou', 'node')
            spawn.assert_called_once()

    def test_windows_taskkill_timeout_falls_back_and_reaps(self):
        proc = Mock(pid=123)
        proc.poll.return_value = None
        proc.wait.side_effect = [subprocess.TimeoutExpired('node', 2), 0]
        with patch.object(sh.os, 'name', 'nt'), patch.object(sh.subprocess, 'run', side_effect=OSError) as run:
            sh._kill_proc_tree(proc)
        self.assertIn('/T', run.call_args.args[0])
        self.assertGreater(run.call_args.kwargs['timeout'], 0)
        proc.terminate.assert_called_once()
        proc.kill.assert_called_once()
        self.assertEqual(proc.wait.call_count, 2)

    def test_busy_port_even_when_http_root_is_healthy(self):
        flight = sh._STATE['qq'].flight = sh._StartFlight()
        with patch.object(port_utils, 'is_port_available', return_value=False), \
                patch.object(port_utils, 'find_available_port', return_value=(3218, 'fallback')), \
                patch.object(sh, '_probe_alive', return_value=True):
            sh._select_vendor_port('qq', flight)
        self.assertEqual(sh._STATE['qq'].base, 'http://127.0.0.1:3218')

    def test_exposure_result_not_cached_for_replaced_child(self):
        svc = sh._STATE['qq']
        svc.proc = Mock(pid=1)
        with patch.object(sh, '_EXPOSE_CACHE', {}), \
                patch.object(sh, 'probe_vendor_exposed', side_effect=lambda _: setattr(svc, 'proc', Mock(pid=2))):
            sh._exposed_cached('qq')
            self.assertNotIn('qq', sh._EXPOSE_CACHE)


class TestPortBoundaries(unittest.TestCase):
    def test_invalid_ports_never_probed(self):
        with patch.object(port_utils, '_tcp_listening_on_loopback') as probe:
            for port in (None, False, -1, 0, 65536, 2.5, 'bad'):
                self.assertFalse(port_utils.is_port_available(port))
                with self.assertRaises(ValueError):
                    port_utils.find_available_port(port, is_ours=lambda _: True)
            probe.assert_not_called()

    def test_zero_negative_and_upper_bound(self):
        with patch.object(port_utils, 'is_port_available', return_value=False) as check:
            for port, offset in ((65535, 5), (8001, 0)):
                with self.assertRaises(RuntimeError):
                    port_utils.find_available_port(port, max_offset=offset)
            self.assertEqual(check.call_count, 2)
            with self.assertRaises(ValueError):
                port_utils.find_available_port(8001, max_offset=-1)

    def test_probe_paths_and_http_errors(self):
        fp = Response()
        with patch.object(port_utils._LOCAL_OPENER, 'open',
                          side_effect=urllib.error.HTTPError('http://local', 500, '', {}, fp)) as request:
            self.assertFalse(port_utils.probe_local_http(8001, '@example.org'))
            request.assert_not_called()
            self.assertFalse(port_utils.probe_local_http(8001))
            self.assertTrue(fp.closed)


if __name__ == '__main__':
    unittest.main()
