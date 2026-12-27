"""Offline regression tests for addon worker ownership and publication."""
import hashlib
import io
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch
import urllib.error
import zipfile

import addons_manager as manager


def archive(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


def response(data):
    stream = io.BytesIO(data)
    stream.status = 200
    stream.headers = {'Content-Length': str(len(data))}
    return stream


class AddonCancelTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        addons = self.root / 'cache' / 'addons'
        self.tmp = addons / '_tmp'
        self.models = self.root / 'cache' / 'models'
        self.models.mkdir(parents=True)
        self.aid = 'ai-roformer-v2'
        self.model = self.models / 'mini_bs_roformer_v2_fp16.onnx'
        self.other = self.models / 'other.onnx'
        self.other.write_bytes(b'keep')
        self.data = archive({self.model.name: b'model', 'mini_bs_roformer_v2.json': b'{}'})
        self.threads = []
        factory = threading.Thread

        def track(*args, **kwargs):
            thread = factory(*args, **kwargs)
            self.threads.append(thread)
            return thread

        self.apply(patch.multiple(
            manager, PROJECT_ROOT=str(self.root), ADDONS_ROOT=str(addons),
            ADDONS_TMP=str(self.tmp), MODELS_DIR=str(self.models),
            VOSK_MODELS_DIR=str(self.root / 'models'), _STATES={}, _CANCEL_FLAGS={},
            _BUSY=set(), _DISCARD_PART=set(),
        ))
        self.urlopen = self.apply(patch.object(manager.urllib.request, 'urlopen',
                                               side_effect=lambda *a, **kw: response(self.data)))
        self.apply(patch.object(manager.threading, 'Thread', side_effect=track))
        self.addCleanup(self.finish)

    def apply(self, patcher):
        result = patcher.start()
        self.addCleanup(patcher.stop)
        return result

    def finish(self):
        for thread in self.threads:
            thread.join(5)
            self.assertFalse(thread.is_alive())
        self.assertEqual(self.other.read_bytes(), b'keep')
        self.assertFalse(list(self.root.rglob('.__staging__*')))

    def start(self):
        self.assertEqual(manager.start_install(self.aid), {'ok': True, 'status': 'downloading'})

    def status(self):
        return next(item for item in manager.list_addons()['addons'] if item['id'] == self.aid)

    @property
    def part(self):
        return self.tmp / (self.aid + '.part')

    def test_cancel_during_verification_then_resume_complete_part(self):
        digest = hashlib.sha256(self.data)
        self.apply(patch.object(manager, '_load_manifest_overrides',
                                return_value={self.aid: {'sha256': digest.hexdigest()}}))
        handler = Mock(path='/api/addons/cancel')
        hasher = Mock()
        hasher.update.side_effect = lambda block: manager.handle_http(handler, 'POST', {'id': self.aid})
        with patch.object(manager.hashlib, 'sha256', return_value=hasher):
            self.start()
            self.finish()
        handler._send_json_response.assert_called_once_with({'ok': True})
        hasher.hexdigest.assert_not_called()
        self.assertFalse(self.model.exists())
        self.assertEqual(self.status()['error'], '已取消下载')
        self.assertEqual(self.part.read_bytes(), self.data)
        size = len(self.data)
        self.urlopen.side_effect = urllib.error.HTTPError(
            'https://example.invalid', 416, 'Range', {'Content-Range': f'bytes */{size}'}, None)
        self.start()
        self.finish()
        self.assertEqual(self.urlopen.call_args.args[0].get_header('Range'), f'bytes={size}-')
        self.assertEqual(self.model.read_bytes(), b'model')
        self.assertFalse(self.part.exists())

    def test_cancel_mid_member_skips_font_marker_and_keeps_existing_directory(self):
        self.aid = 'fonts-extra'
        fonts = self.tmp.parent / 'fonts'
        fonts.mkdir(parents=True)
        (fonts / 'keep.txt').touch()
        self.data = archive({'nested/test.ttf': b'x' * 600000})
        read = zipfile.ZipExtFile.read

        def cancel(stream, size):
            chunk = read(stream, size)
            manager.cancel_install(self.aid)
            return chunk

        with patch.object(zipfile.ZipExtFile, 'read', autospec=True, side_effect=cancel) as reads:
            self.start()
            self.finish()
            self.assertEqual(reads.call_count, 1)
        self.assertEqual(list(fonts.iterdir()), [fonts / 'keep.txt'])
        self.assertEqual(self.status()['status'], 'not_installed')
        self.assertEqual(self.part.read_bytes(), self.data)

    def test_remove_during_extraction_and_immediate_reinstall(self):
        started, release = threading.Event(), threading.Event()
        read = zipfile.ZipExtFile.read

        def pause(stream, size):
            if not started.is_set():
                started.set()
                release.wait(5)
                raise OSError('old worker failed')
            return read(stream, size)

        with patch.object(zipfile.ZipExtFile, 'read', pause):
            self.start()
            try:
                self.assertTrue(started.wait(5))
                self.assertEqual(manager.remove_addon(self.aid), {'ok': True})
                self.assertEqual(self.status()['error'], '')
                self.data = archive({self.model.name: b'new'})
                self.start()
                self.assertEqual(self.urlopen.call_count, 1)
            finally:
                release.set()
            self.finish()
        self.assertIsNone(self.urlopen.call_args.args[0].get_header('Range'))
        self.assertEqual(self.model.read_bytes(), b'new')
        self.assertEqual(self.status()['status'], 'installed')
        self.assertEqual(self.status()['error'], '')

    def test_uninstall_at_last_precommit_check(self):
        close = zipfile.ZipFile.close

        def remove(zf):
            if zf.fp is not None:
                manager.remove_addon(self.aid)
            close(zf)

        with patch.object(zipfile.ZipFile, 'close', remove):
            self.start()
            self.finish()
        self.assertEqual(list(self.models.iterdir()), [self.other])
        self.assertFalse(self.part.exists())
        self.assertEqual(self.status()['status'], 'not_installed')
        self.assertEqual(self.status()['error'], '')

    def test_commit_then_cancel_and_remove_preserves_shared_models(self):
        self.start()
        self.finish()
        self.assertEqual(manager.cancel_install(self.aid), {'ok': True})
        self.assertEqual(self.status()['status'], 'installed')
        self.assertEqual(manager.remove_addon(self.aid), {'ok': True})
        self.assertEqual(list(self.models.iterdir()), [self.other])
        self.assertEqual(self.status()['status'], 'not_installed')

    def test_requests_during_first_replace_wait_for_whole_commit(self):
        replace = os.replace
        lock = manager._LOCK

        for action in (manager.cancel_install, manager.remove_addon):
            with self.subTest(action=action.__name__):
                publishing = threading.Event()
                waiting = threading.Event()
                release = threading.Event()
                results = []

                def publish(src, dst):
                    replace(src, dst)
                    publishing.set()
                    release.wait(5)

                request = threading.Thread(target=lambda: results.append(action(self.aid)))

                class ObservedLock:
                    def __enter__(self):
                        if threading.current_thread() is request:
                            waiting.set()
                        lock.acquire()

                    def __exit__(self, *args):
                        lock.release()

                with patch.object(manager, '_LOCK', ObservedLock()), patch.object(os, 'replace', publish):
                    self.start()
                    try:
                        self.assertTrue(publishing.wait(5))
                        request.start()
                        self.assertTrue(waiting.wait(5))
                        self.assertTrue(lock.locked())
                        self.assertEqual(results, [])
                    finally:
                        release.set()
                    self.finish()
                self.assertEqual(results, [{'ok': True}])
                if action is manager.cancel_install:
                    self.assertEqual(self.status()['status'], 'installed')
                    self.assertEqual(manager.remove_addon(self.aid), {'ok': True})
                self.assertEqual(self.status()['status'], 'not_installed')
                self.assertEqual(list(self.models.iterdir()), [self.other])

    def test_resume_partial_vosk_archive_preserves_siblings(self):
        self.aid = 'vosk-cn'
        models = self.root / 'models'
        models.mkdir()
        sibling = models / 'other'
        sibling.mkdir()
        name = 'vosk-model-small-cn-0.22/conf/model.conf'
        self.data = archive({name: b'config'})
        self.tmp.mkdir(parents=True)
        self.part.write_bytes(self.data[:10])
        rest = response(self.data[10:])
        rest.status = 206
        rest.headers['Content-Range'] = f'bytes 10-{len(self.data)-1}/{len(self.data)}'
        self.urlopen.side_effect = [rest]
        self.start()
        self.finish()
        self.assertEqual(self.urlopen.call_args.args[0].get_header('Range'), 'bytes=10-')
        self.assertEqual((models / name).read_bytes(), b'config')
        self.assertEqual(manager.remove_addon(self.aid), {'ok': True})
        self.assertEqual(list(models.iterdir()), [sibling])
