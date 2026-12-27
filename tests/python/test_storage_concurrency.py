"""Offline interleavings for profile writes, streaming and background downloads."""
import os
import tempfile
import threading
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

import local_music_server as music
import server


class StorageTest(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        for name in ('USER_CONFIG_FILE', 'AI_CREDENTIALS_FILE', 'RECOGNIZE_CACHE_FILE'):
            stack.enter_context(patch.object(music, name, str(self.root / (name + '.json'))))
        self.audio = self.root / 'audio'
        self.audio.mkdir()
        stack.enter_context(patch.object(music, 'AUDIO_CACHE_DIR', str(self.audio)))

    def test_patch_cannot_overwrite_concurrent_playlist_save(self):
        music.save_user_config(dict(playlists=['A'], favorites=[], lastUpdated=100))
        entered, release = threading.Event(), threading.Event()
        original = music._backup_ai_credentials
        errors = []

        def pause_after_merge(config):
            if config['lastUpdated'] == 200:
                entered.set()
                if not release.wait(5):
                    raise RuntimeError('merge blocked')
            original(config)

        def save(config):
            try:
                music.save_user_config(config)
            except Exception as exc:
                errors.append(exc)

        with patch.object(music, '_backup_ai_credentials', pause_after_merge):
            partial = threading.Thread(target=save, args=(dict(settingsOnlyPatch=True, volume=4, lastUpdated=200),))
            full = threading.Thread(target=save, args=(dict(playlists=['A', 'B'], favorites=['C'], lastUpdated=300),))
            partial.start()
            try:
                self.assertTrue(entered.wait(3))
                full.start()
                self.assertTrue(music._USER_CONFIG_LOCK.locked())
            finally:
                release.set()
                partial.join(3)
                if full.ident is not None:
                    full.join(3)
            self.assertFalse(partial.is_alive() or full.is_alive())
        self.assertFalse(errors)
        music.save_user_config(dict(settingsOnlyPatch=True, volume=0, lastUpdated=400))
        saved = music.load_user_config()
        self.assertEqual((saved['playlists'], saved['favorites'], saved['volume']), (['A', 'B'], ['C'], 0))

    def test_auxiliary_writes_preserve_previous_on_replace_failure(self):
        for target, write in ((music.RECOGNIZE_CACHE_FILE, music.save_recognize_cache),
                              (music.AI_CREDENTIALS_FILE, music._backup_ai_credentials)):
            with self.subTest(target=target):
                write({'ai': {'model': 'first'}})
                previous = Path(target).read_bytes()
                with patch.object(os, 'replace', side_effect=OSError('busy')), self.assertRaises(OSError):
                    write({'ai': {'model': 'second'}})
                self.assertEqual(Path(target).read_bytes(), previous)
                self.assertFalse(list(self.root.glob('*.tmp')))

    def start(self, song):
        key = server._stream_cache_id(song, song)
        path = str(self.audio / (key + '.mp3'))
        self.assertTrue(server._try_claim_writer(key, 0, path))
        self.addCleanup(server._release_audio_writer, key, path)
        Path(path + '.tmp').write_bytes(b'x' * 16384)
        return key, path

    def finish(self, song, writer):
        server._promote_audio_cache(*writer, 16384, song, 'audio/mpeg')
        server._release_audio_writer(*writer)

    def test_preload_and_late_background_promotion(self):
        old = self.start('A')
        current = self.start('B')
        os.utime(old[1] + '.tmp', (1, 1))
        self.finish('B', current)
        self.assertTrue(Path(old[1] + '.tmp').exists())
        self.finish('A', old)
        for song, (_, path) in [('A', old), ('B', current)]:
            self.assertEqual(server._cached_audio_info(path, song), (16384, 'audio/mpeg'))

    def test_bounded_eviction_and_explicit_cleanup_respect_active_files(self):
        first = self.start('A')
        self.finish('A', first)
        with server._cached_audio_reader(*first, 'A') as info:
            self.assertIsNotNone(info)
            with server._cached_audio_reader(*first, 'A'):
                for song in 'BCDEF':
                    self.finish(song, self.start(song))
                self.assertLessEqual(len(list(self.audio.glob('*.mp3'))), 4)
            pending = self.start('G')
            music.cleanup_audio_cache()
            self.assertIsNotNone(server._cached_audio_info(first[1], 'A'))
            self.assertTrue(Path(pending[1] + '.tmp').exists())
        server._release_audio_writer(*pending)
        music.cleanup_audio_cache()
        self.assertFalse(list(self.audio.iterdir()))
