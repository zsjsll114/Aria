"""Offline HTTP regressions. No listening port, real installer or server shutdown."""
import gzip
import hashlib
import io
import json
import os
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.error
from collections import OrderedDict
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import Mock, patch

import server


class Response(io.BytesIO):
    def __init__(self, body, status=200, **headers):
        super().__init__(body)
        self.status = status
        self.headers = {'Content-Length': str(len(body)), **headers}


class OfflineHTTP(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.stub = stack.enter_context
        self.root = Path(self.stub(tempfile.TemporaryDirectory())).resolve()
        self.stub(patch.object(server, 'DIRECTORY', str(self.root)))
        self.stub(patch.object(server.LyricServerHandler, 'log_message'))
        self.shutdown = self.stub(patch.object(server.LyricServerHandler, '_shutdown_later'))
        self.network = self.stub(patch.object(server, '_open_http', side_effect=AssertionError('unexpected HTTP')))
        self.updates = self.root / 'cache' / 'updates'
        self.updater = server._Updater(str(self.updates))
        self.stub(patch.object(server, '_UPDATER', self.updater))
        self.stub(patch.object(server, '_EXTERNAL_FILES', OrderedDict()))
        self.stub(patch.object(server, '_EXTERNAL_PENDING', []))

    def request(self, path, method='GET', data=None, address='127.0.0.1', **headers):
        body = b'' if data is None else json.dumps(data).encode()
        lines = [f'{method} {path} HTTP/1.1', 'Host: localhost:8001', 'Connection: close',
                 f'Content-Length: {len(body)}']
        lines.extend(f'{k.replace("_", "-")}: {v}' for k, v in headers.items())
        sock = Mock()
        sock.makefile.return_value = io.BytesIO(('\r\n'.join(lines) + '\r\n\r\n').encode() + body)
        response = bytearray()
        sock.sendall.side_effect = response.extend
        server.LyricServerHandler(sock, (address, 12345), Mock())
        head, _, payload = bytes(response).partition(b'\r\n\r\n')
        status, *fields = head.decode('latin-1').split('\r\n')
        self.headers = dict(line.split(': ', 1) for line in fields)
        if method == 'HEAD':
            self.assertFalse(payload)
        else:
            self.assertEqual(len(payload), int(self.headers.get('Content-Length', 0)))
        return int(status.split()[1]), payload

    def api(self, *args, expected=200, **kwargs):
        status, body = self.request(*args, **kwargs)
        self.assertEqual(status, expected)
        return json.loads(body)


class TestStatic(OfflineHTTP):
    def lan_request(self, *args, **kwargs):
        return self.request(*args, address='192.0.2.10', **kwargs)

    def test_loopback_never_compresses(self):
        raw = b'x' * 4096
        (self.root / 'app.js').write_bytes(raw)
        with patch.object(server, '_gzip_asset', side_effect=AssertionError('loopback gzip')):
            for address in ('127.0.0.1', '::1'):
                self.assertEqual(self.request('/app.js', address=address, Accept_Encoding='gzip'), (200, raw))
                self.assertNotIn('Content-Encoding', self.headers)
                self.assertEqual(self.request('/app.js', 'HEAD', address=address, Accept_Encoding='gzip'), (200, b''))
                self.assertEqual(int(self.headers['Content-Length']), len(raw))

    def test_gzip_head_cache_and_revalidation(self):
        path = self.root / 'app.js'
        raw = b'a' * 2048
        path.write_bytes(raw)
        with patch.object(gzip, 'compress', wraps=gzip.compress) as compress:
            status, body = self.lan_request('/app.js', Accept_Encoding='br, GZip')
            self.assertEqual(status, 200)
            self.assertEqual(gzip.decompress(body), raw)
            self.assertEqual(self.headers['Content-Encoding'], 'gzip')
            self.assertEqual(self.headers['Vary'], 'Accept-Encoding')
            etag = self.headers['ETag']
            self.assertEqual(self.lan_request('/app.js', 'HEAD', Accept_Encoding='gzip'), (200, b''))
            self.assertEqual(int(self.headers['Content-Length']), len(body))
            compress.assert_called_once_with(raw, compresslevel=1)
            server._gzip_asset.cache_clear()
            self.assertEqual(self.lan_request('/app.js', If_None_Match=etag, Accept_Encoding='gzip'), (304, b''))
            self.assertEqual(compress.call_count, 1)
            self.lan_request('/app.js', Accept_Encoding='gzip')
            path.write_bytes(b'b' * 2048)
            os.utime(path, (time.time() + 2,) * 2)
            self.assertEqual(gzip.decompress(self.lan_request('/app.js', Accept_Encoding='gzip')[1]), path.read_bytes())
            self.assertEqual(compress.call_count, 3)

    def test_identity_range_fonts_and_size_limits(self):
        raw = b'a' * 2048
        for filename, size in [('a.css', 2047), ('a.html', 4194305), ('a.woff2', 2048), ('a.flac', 2048)]:
            (self.root / filename).write_bytes(b'x' * size)
            self.lan_request('/' + filename, 'HEAD', Accept_Encoding='gzip')
            self.assertNotIn('Content-Encoding', self.headers)
            self.assertEqual(self.headers['Accept-Ranges'], 'bytes')
        (self.root / 'a.svg').write_bytes(raw)
        for encoding in ('', 'br', 'gzip;q=0.0'):
            self.assertEqual(self.lan_request('/a.svg', Accept_Encoding=encoding), (200, raw))
        self.assertEqual(self.lan_request('/a.svg', Range='bytes=3-8', Accept_Encoding='gzip'), (206, raw[3:9]))
        self.assertNotIn('Content-Encoding', self.headers)
        self.assertEqual(self.headers['Accept-Ranges'], 'bytes')
        self.assertEqual(gzip.decompress(self.lan_request('/a.svg', Accept_Encoding='gzip')[1]), raw)


class TestExternal(OfflineHTTP):
    def test_local_only_before_body_or_token_parse(self):
        for method, path in [('POST', '/api/update/launch'), ('POST', '/api/local-music/open-external'),
                             ('GET', '/api/local-music/poll-external'), ('GET', '/api/local-music/external-file')]:
            self.api(path, method, address='192.0.2.7', expected=403)
            self.api(path, method, Origin='https://example.org', expected=403)
        self.shutdown.assert_not_called()

    def test_queue_drain_and_stream(self):
        audio = self.root / '测试 音频.FLAC'
        audio.write_bytes(b'0123456789')
        with patch.object(server, '_check_music_files', side_effect=AssertionError):
            item = self.api('/api/local-music/open-external', 'POST', {'path': str(audio)})['item']
        self.assertEqual(item['filename'], audio.name)
        self.assertEqual(item['name'], audio.stem)
        self.assertEqual(item['url'], '/api/local-music/external-file?token=' + item['token'])
        self.assertEqual(self.api('/api/local-music/poll-external')['items'], [item])
        self.assertEqual(self.api('/api/local-music/poll-external')['items'], [])
        self.assertEqual(self.request(item['url'], Range='bytes=2-4'), (206, b'234'))
        self.assertEqual(self.request(item['url'], 'HEAD'), (200, b''))
        audio.unlink()
        self.api(item['url'], expected=404)

    def test_invalid_files_and_bounded_tokens(self):
        text = self.root / 'a.txt'
        text.touch()
        audio = self.root / 'track.MP3'
        audio.mkdir()
        for path in (None, 1, 'relative.mp3', str(text), str(audio), str(self.root / 'missing.ogg')):
            self.assertFalse(self.api('/api/local-music/open-external', 'POST', {'path': path}, expected=400)['ok'])
        audio.rmdir()
        audio.touch()
        first, *rest = [server._queue_external(str(audio)) for _ in range(33)]
        self.api(first['url'], expected=404)
        self.api('/api/local-music/external-file', expected=404)
        self.assertEqual(self.api('/api/local-music/poll-external')['items'], rest)
        self.assertEqual(len(server._EXTERNAL_FILES), 32)


class TestUpdater(OfflineHTTP):
    exe = 'Aria-Setup-3.10.0-x64.exe'
    content = b'MZ0123456789'

    def release(self):
        return Response(json.dumps({
            'tag_name': 'v3.10.0', 'body': 'notes', 'published_at': '2026-12-01',
            'assets': [{'name': 'other.exe'}, {'name': 'Aria-Portable.zip'},
                       {'name': self.exe, 'size': len(self.content),
                        'digest': 'sha256:' + hashlib.sha256(self.content).hexdigest()},
                       {'name': 'Aria-Portable-Slim.zip'}],
        }).encode())

    def wait_for(self, status):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            state = self.updater.status()['download']
            if state['status'] != 'downloading':
                break
            time.sleep(0.01)
        self.assertEqual(state['status'], status)
        return state

    def test_addons_unknown_path(self):
        self.assertFalse(self.api('/api/addons/unknown', expected=404)['ok'])
        self.assertFalse(self.api('/api/addons/unknown', 'POST', expected=404)['ok'])

    def test_semver_cache_force_and_network_errors(self):
        self.assertLess(server._semver('1.0.0-rc.2'), server._semver('1.0.0-rc.11'))
        self.assertLess(server._semver('1.0.0-rc.11'), server._semver('1.0.0'))
        self.assertEqual(server._semver('v1.0.0+build'), server._semver('1.0.0'))
        self.assertEqual(self.api('/api/update/status')['download']['status'], 'idle')
        self.network.assert_not_called()
        self.network.side_effect = [self.release(), self.release(), OSError('offline')]
        data = self.api('/api/update/check')
        self.assertTrue(data['hasUpdate'])
        self.assertEqual(data['latestVersion'], '3.10.0')
        self.assertEqual(data['assets']['setupExe']['name'], self.exe)
        self.assertEqual(data['assets']['portableSlim']['name'], 'Aria-Portable-Slim.zip')
        self.assertEqual(self.network.call_args.kwargs['timeout'], 10)
        self.assertEqual(self.api('/api/update/check'), data)
        self.assertEqual(self.network.call_count, 1)
        self.api('/api/update/check?force=1')
        self.assertEqual(self.network.call_count, 2)
        with patch.object(server.time, 'monotonic', return_value=time.monotonic() + 901):
            failed = self.api('/api/update/check')
        self.assertFalse(failed['ok'])
        self.assertFalse(failed['hasUpdate'])
        self.assertIn('error', failed)

    def test_rate_limit_fallback(self):
        page = Response(b'')
        page.geturl = lambda: 'https://github.com/example/Aria/releases/tag/v3.2.1'
        self.network.side_effect = [urllib.error.HTTPError('https://example.org', 429, '', {}, None), page]
        result = self.api('/api/update/check')
        self.assertTrue(result['ok'])
        self.assertEqual(result['latestVersion'], '3.2.1')
        self.assertEqual(result['assets']['setupExe']['name'], 'Aria-Setup-3.2.1-x64.exe')

    def test_mirror_resume_launch_checks_and_detach(self):
        self.updates.mkdir(parents=True)
        (self.updates / (self.exe + '.part')).write_bytes(self.content[:4])
        self.network.side_effect = [
            self.release(), OSError('offline'),
            Response(self.content[4:], 206, **{'Content-Range': 'bytes 3-11/12'}),
            Response(self.content[4:], 206, **{'Content-Range': 'bytes 4-11/12'})]
        self.assertEqual(self.api('/api/update/download', 'POST', {})['status'], 'downloading')
        self.assertEqual(self.wait_for('ready')['progress'], 1.0)
        calls = [c.args[0] for c in self.network.call_args_list[1:]]
        self.assertEqual([req.host for req in calls], ['ghfast.top', 'gh-proxy.com', 'github.com'])
        self.assertTrue(all(req.get_header('Range') == 'bytes=4-' for req in calls))
        self.assertEqual(self.api('/api/update/download', 'POST')['status'], 'ready')
        target = self.updates / self.exe
        self.assertEqual(target.read_bytes(), self.content)
        with patch.object(subprocess, 'Popen') as popen:
            self.assertFalse(self.api('/api/update/launch', 'POST')['ok'])
            self.stub(patch.object(server, '_INSTALLER_MIN_BYTES', 0))
            target.write_bytes(b'MZtampered')
            self.assertFalse(self.api('/api/update/launch', 'POST')['ok'])
            target.write_bytes(self.content)
            for name in ('../outside.exe', 'file.txt', 'missing.exe'):
                with patch.dict(self.updater._state, fileName=name):
                    self.assertFalse(self.api('/api/update/launch', 'POST')['ok'])
            popen.assert_not_called()
            self.shutdown.assert_not_called()
            self.assertEqual(self.api('/api/update/launch', 'POST'),
                             {'ok': True, 'launched': True, 'fileName': self.exe})
            self.assertEqual(popen.call_args.args[0], [str(target)])
            if os.name == 'nt':
                flags = popen.call_args.kwargs['creationflags']
                self.assertTrue(flags & subprocess.DETACHED_PROCESS)
                self.assertTrue(flags & subprocess.CREATE_NEW_PROCESS_GROUP)
            self.shutdown.assert_called_once()

    def test_range_ignored_and_digest_mismatch(self):
        self.updates.mkdir(parents=True)
        (self.updates / (self.exe + '.part')).write_bytes(b'bad')
        self.network.side_effect = [self.release(), Response(b'X' * len(self.content)), Response(self.content)]
        self.api('/api/update/download', 'POST')
        self.wait_for('ready')
        self.assertEqual(self.network.call_count, 3)
        self.assertEqual((self.updates / self.exe).read_bytes(), self.content)

    def test_cancel_active_download(self):
        gate = threading.Event()
        started = threading.Event()

        def open_http(request, timeout):
            if request.host == 'api.github.com':
                return self.release()
            started.set()
            gate.wait(3)
            return Response(self.content)

        self.network.side_effect = open_http
        self.api('/api/update/download', 'POST')
        try:
            self.assertTrue(started.wait(2))
            self.assertEqual(self.api('/api/update/status')['download']['status'], 'downloading')
            self.assertEqual(self.api('/api/update/cancel', 'POST'), {'ok': True})
        finally:
            gate.set()
        self.wait_for('cancelled')
        self.assertFalse((self.updates / self.exe).exists())
