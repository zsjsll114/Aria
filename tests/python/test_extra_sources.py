"""extra_sources.py 单元测试：11 平台注册表、按需生命周期、零进程直连客户端与 Range 代理。"""
import base64
import copy
import hashlib
import io
import json
import os
import tempfile
import unittest
import urllib.parse
from unittest import mock

import extra_sources
import selfhost_service


class _FakeResp:
    def __init__(self, payload, status=200, headers=None):
        if isinstance(payload, (dict, list)):
            self._data = json.dumps(payload).encode('utf-8')
        elif isinstance(payload, str):
            self._data = payload.encode('utf-8')
        else:
            self._data = bytes(payload)
        self.status = status
        self.headers = headers or {'Content-Type': 'application/json'}

    def read(self, n=-1):
        return self._data if n < 0 else self._data[:n]

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class _FakeHandler:
    def __init__(self, headers=None):
        self.headers = headers or {}
        self.status = None
        self.sent_headers = {}
        self.wfile = io.BytesIO()

    def send_response(self, code):
        self.status = code

    def send_header(self, k, v):
        self.sent_headers[k] = v

    def end_headers(self):
        pass


class TestExtraSourcesRegistryAndClients(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_cfg_path = extra_sources._CONFIG_PATH
        self._orig_cfg = copy.deepcopy(extra_sources._CFG)
        extra_sources._CONFIG_PATH = os.path.join(self._tmp.name, 'extra_sources_config.json')
        extra_sources._CFG = {k: dict(v) for k, v in extra_sources._DEFAULT_EXTRA_CFG.items()}

    def tearDown(self):
        extra_sources._CONFIG_PATH = self._orig_cfg_path
        extra_sources._CFG = self._orig_cfg
        self._tmp.cleanup()

    def test_registry_has_all_11_platforms_and_extras_default_disabled(self):
        fake_core = {
            k: {'enabled': True, 'hasSource': True, 'alive': False, 'starting': False, 'loggedIn': False}
            for k in ('netease', 'kugou', 'qq')
        }
        with mock.patch.object(selfhost_service, 'status_all', return_value=fake_core), \
             mock.patch.object(extra_sources, '_ensure_extra_async') as mock_spawn:
            res = extra_sources.registry_status()

        self.assertTrue(res['ok'])
        ids = [p['id'] for p in res['platforms']]
        self.assertEqual(
            ids,
            ['netease', 'kugou', 'qq', 'bodian', 'ytmusic', 'spotify', 'qishui', 'apple', 'feiniu', 'lx', 'navidrome'],
        )
        by_id = {p['id']: p for p in res['platforms']}
        for pid in ('bodian', 'ytmusic', 'spotify', 'qishui', 'apple', 'feiniu', 'lx', 'navidrome'):
            self.assertFalse(by_id[pid]['enabled'], f'{pid} should default disabled')
        for pid in ('apple', 'feiniu', 'navidrome'):
            self.assertTrue(by_id[pid]['zeroProcess'])
        mock_spawn.assert_not_called()

    def test_disabled_platform_refuses_search_and_resolve_without_spawning(self):
        with mock.patch.object(extra_sources, 'ensure_extra_running') as mock_run:
            sr = extra_sources.search_platform('bodian', '晴天')
            rr = extra_sources.resolve_platform('ytmusic', {'id': ['abc']})
            pr = extra_sources.playlists_platform('spotify')
        self.assertFalse(sr['ok'])
        self.assertFalse(rr['ok'])
        self.assertFalse(pr['ok'])
        mock_run.assert_not_called()

    def test_toggle_off_stops_sidecar_and_persists(self):
        with mock.patch.object(extra_sources, 'ensure_extra_running', return_value=True) as mock_run, \
             mock.patch.object(extra_sources, 'stop_extra_service') as mock_stop:
            r_on = extra_sources.toggle_platform('bodian', True)
            self.assertTrue(r_on['ok'])
            self.assertTrue(r_on['enabled'])
            mock_run.assert_called_once_with('bodian')

            r_off = extra_sources.toggle_platform('bodian', False)
            self.assertTrue(r_off['ok'])
            self.assertFalse(r_off['enabled'])
            mock_stop.assert_called_once_with('bodian')
            self.assertFalse(extra_sources.is_enabled('bodian'))

    def test_toggle_core_platform_delegates_to_selfhost(self):
        with mock.patch.object(
            selfhost_service,
            'set_platform_enabled',
            return_value={'ok': True, 'enabled': False, 'alive': False, 'err': ''},
        ) as mock_set:
            r = extra_sources.toggle_platform('kugou', False)
        self.assertTrue(r['ok'])
        self.assertFalse(r['enabled'])
        mock_set.assert_called_once_with('kugou', False)

    def test_navidrome_subsonic_auth_search_playlists_and_lyrics(self):
        extra_sources._CFG['navidrome'].update({
            'enabled': True,
            'serverUrl': '192.168.1.9:4533/',
            'username': 'alice',
            'password': 'secret',
        })
        params = extra_sources._navidrome_params({'query': 'test'})
        self.assertEqual(params['u'], 'alice')
        self.assertEqual(params['f'], 'json')
        expected_tok = hashlib.md5(('secret' + params['s']).encode('utf-8')).hexdigest()
        self.assertEqual(params['t'], expected_tok)

        seen_urls = []

        def fake_urlopen(req, timeout=10):
            url = req.full_url if hasattr(req, 'full_url') else str(req)
            seen_urls.append(url)
            if '/rest/search3.view' in url:
                return _FakeResp({
                    'subsonic-response': {
                        'status': 'ok',
                        'searchResult3': {
                            'song': [{
                                'id': 'tr-1',
                                'title': 'Blue Bird',
                                'artist': 'Ikimonogakari',
                                'album': 'My Song',
                                'coverArt': 'cov-1',
                                'duration': 215,
                            }]
                        }
                    }
                })
            if '/rest/getPlaylists.view' in url:
                return _FakeResp({
                    'subsonic-response': {
                        'status': 'ok',
                        'playlists': {
                            'playlist': [{'id': 'pl-9', 'name': 'NAS Favs', 'owner': 'alice', 'songCount': 12}]
                        }
                    }
                })
            if '/rest/getLyricsBySongId.view' in url:
                return _FakeResp({
                    'subsonic-response': {
                        'status': 'ok',
                        'lyricsList': {
                            'structuredLyrics': [{
                                'synced': True,
                                'line': [{'start': 12340, 'value': 'Habataitara'}]
                            }]
                        }
                    }
                })
            raise AssertionError(f'Unexpected URL: {url}')

        with mock.patch('urllib.request.urlopen', side_effect=fake_urlopen):
            sr = extra_sources.search_platform('navidrome', 'Blue')
            pl = extra_sources.playlists_platform('navidrome')
            ly = extra_sources.lyric_platform('navidrome', {'id': ['tr-1']})
            rs = extra_sources.resolve_platform('navidrome', {'id': ['tr-1']})

        self.assertTrue(sr['ok'])
        self.assertEqual(len(sr['list']), 1)
        self.assertEqual(sr['list'][0]['cover'], '/api/sources/navidrome/cover?id=cov-1')
        self.assertTrue(pl['ok'])
        self.assertEqual(pl['list'][0]['title'], 'NAS Favs')
        self.assertTrue(ly['ok'])
        self.assertEqual(ly['lrc'], '[00:12.34]Habataitara')
        self.assertTrue(rs['ok'])
        self.assertEqual(rs['url'], '/api/sources/navidrome/stream?id=tr-1')
        self.assertTrue(any(u.startswith('http://192.168.1.9:4533/rest/search3.view?') for u in seen_urls))

    def test_feiniu_login_sha256_headers_and_search(self):
        extra_sources._CFG['feiniu'].update({
            'enabled': True,
            'serverUrl': 'http://192.168.1.20:5666',
            'username': 'nasuser',
            'password': 'mypassword',
            'accessCode': '9527',
        })
        captured = {}

        def fake_urlopen(req, timeout=10):
            url = req.full_url
            if url.endswith('/music/api/v1/user/password-login'):
                captured['login_body'] = json.loads(req.data.decode('utf-8'))
                captured['login_headers'] = dict(req.header_items())
                return _FakeResp({
                    'code': 0,
                    'data': {
                        'userToken': 'tok_fn_xyz',
                        'user': {'guid': 'u1', 'name': 'NAS Master'},
                    }
                })
            if '/music/api/v1/search/track' in url:
                captured['search_headers'] = dict(req.header_items())
                return _FakeResp({
                    'code': 0,
                    'data': {
                        'total': 1,
                        'list': [{
                            'guid': 'fn-track-1',
                            'title': 'FLAC Demo',
                            'artists': [{'name': 'Artist A'}, {'name': 'Artist B'}],
                            'album': {'name': 'Master Tape', 'coverId': 'c-77'},
                            'duration': 240,
                        }]
                    }
                })
            raise AssertionError(f'Unexpected URL: {url}')

        with mock.patch('urllib.request.urlopen', side_effect=fake_urlopen):
            sr = extra_sources.search_platform('feiniu', 'FLAC')
            rs = extra_sources.resolve_platform('feiniu', {'id': ['fn-track-1']})

        self.assertEqual(
            captured['login_body']['password'],
            hashlib.sha256(b'mypassword').hexdigest(),
        )
        self.assertEqual(
            captured['login_headers'].get('X-access-code'),
            base64.b64encode(b'9527').decode('ascii'),
        )
        self.assertIn('music-token=tok_fn_xyz', captured['search_headers'].get('Cookie', ''))
        self.assertTrue(sr['ok'])
        self.assertEqual(sr['list'][0]['singer'], 'Artist A / Artist B')
        self.assertEqual(sr['list'][0]['cover'], '/api/sources/feiniu/cover?id=c-77')
        self.assertEqual(rs['url'], '/api/sources/feiniu/stream?id=fn-track-1')

    def test_apple_ttml_to_lrc_and_itunes_search(self):
        xml_sample = (
            '<tt xmlns="http://www.w3.org/ns/ttml">'
            '<body><div>'
            '<p begin="00:01:02.500">First line</p>'
            '<p begin="75.25s"><span>Second</span> <span>line</span></p>'
            '</div></body></tt>'
        )
        lrc = extra_sources.ttml_to_lrc(xml_sample)
        self.assertEqual(lrc, '[01:02.50]First line\n[01:15.25]Second line')

        extra_sources._CFG['apple']['enabled'] = True
        with mock.patch.object(extra_sources, '_apple_dev_token', return_value=''), \
             mock.patch('urllib.request.urlopen', return_value=_FakeResp({
                 'results': [{
                     'trackId': 1440857781,
                     'trackName': 'Yellow',
                     'artistName': 'Coldplay',
                     'collectionName': 'Parachutes',
                     'artworkUrl100': 'https://example.com/100x100bb.jpg',
                     'trackTimeMillis': 266773,
                     'previewUrl': 'https://audio-ssl.itunes.apple.com/preview.m4a',
                 }]
             })):
            sr = extra_sources.search_platform('apple', 'Yellow')
        self.assertTrue(sr['ok'])
        self.assertEqual(sr['list'][0]['id'], '1440857781')
        self.assertIn('400x400bb', sr['list'][0]['cover'])

    def test_qishui_track_norm_and_range_byte_serving(self):
        norm = extra_sources._qishui_norm_track({
            'track': {
                'id': '71001',
                'name': 'Soda Song',
                'artists': [{'name': 'Singer X'}],
                'album': {'name': 'Fizzy', 'url_cover': {'uri': 'https://img.example/a.jpg'}},
                'duration': 185000,
            }
        })
        self.assertIsNotNone(norm)
        self.assertEqual(norm['source'], 'qishui')
        self.assertEqual(norm['interval'], 185)

        h200 = _FakeHandler()
        extra_sources._send_bytes_range(h200, b'0123456789', 'audio/mp4')
        self.assertEqual(h200.status, 200)
        self.assertEqual(h200.wfile.getvalue(), b'0123456789')

        h206 = _FakeHandler({'Range': 'bytes=2-5'})
        extra_sources._send_bytes_range(h206, b'0123456789', 'audio/mp4')
        self.assertEqual(h206.status, 206)
        self.assertEqual(h206.sent_headers['Content-Range'], 'bytes 2-5/10')
        self.assertEqual(h206.wfile.getvalue(), b'2345')


if __name__ == '__main__':
    unittest.main()
