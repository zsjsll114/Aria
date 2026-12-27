# -*- coding: utf-8 -*-
"""Regression tests for offline vocal word alignment (global Viterbi DP)."""

import os
import sys
import threading
import time
import unittest
import io
import json
import tempfile
from unittest.mock import patch

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
SCRIPTS_DIR = os.path.join(ROOT, 'scripts')
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

try:
    import numpy as np
except ModuleNotFoundError:
    HAS_NUMPY = False
else:
    import ai_audio_worker as worker
    HAS_NUMPY = True


@unittest.skipUnless(HAS_NUMPY, 'numpy not installed')
class TestOfflineWordAlignViterbi(unittest.TestCase):
    def test_relative_audio_url_uses_actual_main_port(self):
        for port in ('', '8017'):
            with patch.dict(os.environ, ARIA_PORT=port), \
                    patch.object(worker.urllib.request, 'urlopen', return_value=io.BytesIO(b'audio')) as fetch:
                path, _ = worker._fetch_audio_to_temp('/api/local-music/play/1')
                self.addCleanup(os.remove, path)
                self.assertEqual(fetch.call_args.args[0].full_url,
                                 f'http://127.0.0.1:{port or 8001}/api/local-music/play/1')

    def test_contiguous_line_does_not_pull_into_previous_reverb_tail(self):
        """Regression: previous line reverb tail must NOT drag line 2 start ~300ms early."""
        hop_ms = 10
        n_frames = 800  # 8.0s
        rms = np.full(n_frames, 0.005, dtype=np.float32)
        flux = np.zeros(n_frames, dtype=np.float32)

        # Previous line decaying reverb tail right before 4000ms (frames 350..399)
        for f in range(350, 400):
            rms[f] = 0.55 * (1.0 - (f - 350) / 70.0)

        # Line 2: 4 syllables at 4000, 4400, 4800, 5200..5600ms (frames 400..560)
        onsets = [400, 440, 480, 520]
        for s in onsets:
            rms[s:s + 36] = 0.72
            flux[s] = 1.6

        toks = ['风', '吹', '过', '海']
        words, conf = worker._align_line_vocal_dp(
            toks, 4000, 5600, rms, flux, hop_ms,
            prev_end_ms=3980, next_start_ms=5600,
        )
        self.assertEqual(len(words), 4)
        self.assertGreaterEqual(words[0]['start'], 3960, f'首字被前句尾音拉早: {words[0]}')
        self.assertLessEqual(words[0]['start'], 4080, f'首字偏晚: {words[0]}')
        for i in range(len(words) - 1):
            self.assertLessEqual(words[i]['end'], words[i + 1]['start'])
        self.assertLessEqual(words[-1]['end'], 5600)
        self.assertGreater(conf, 0.65)

    def test_long_interlude_does_not_stretch_short_line(self):
        """Regression: faint instrumental bleed late in an 8s gap must not stretch 4 chars over 7s."""
        hop_ms = 10
        n_frames = 1000  # 10.0s
        rms = np.full(n_frames, 0.004, dtype=np.float32)
        flux = np.zeros(n_frames, dtype=np.float32)

        # Actual singing: 4 syllables in 1000..2600ms
        for s in (100, 140, 180, 220):
            rms[s:s + 35] = 0.68
            flux[s] = 1.4

        # Instrumental bleed after 4.8s silence (at 7600ms)
        rms[760:785] = 0.25
        flux[760] = 0.8

        words, _ = worker._align_line_vocal_dp(
            ['夜', '色', '温', '柔'], 1000, 8000, rms, flux, hop_ms,
            prev_end_ms=0, next_start_ms=8000,
        )
        self.assertEqual(len(words), 4)
        self.assertLess(words[-1]['end'], 3400, f'短句被尾随间奏拉长: {words}')

    def test_viterbi_tracks_uneven_syllable_onsets(self):
        """Global Viterbi DP should snap boundaries to real uneven vocal attacks."""
        hop_ms = 10
        n_frames = 400
        rms = np.full(n_frames, 0.004, dtype=np.float32)
        flux = np.zeros(n_frames, dtype=np.float32)

        # 4 syllables with uneven durations: [1000..1220], [1220..1760], [1760..2020], [2020..2600]
        true_starts = [100, 122, 176, 202]
        true_ends = [122, 176, 202, 260]
        for s, e in zip(true_starts, true_ends):
            rms[s:e] = 0.65
            rms[max(0, s - 1)] = 0.15
            flux[s] = 1.8

        words, _ = worker._align_line_vocal_dp(
            ['你', '看', '星', '河'], 1000, 2600, rms, flux, hop_ms,
            prev_end_ms=0, next_start_ms=2600,
        )
        self.assertEqual(len(words), 4)
        for idx, ts in enumerate(true_starts):
            err_ms = abs(words[idx]['start'] - ts * hop_ms)
            self.assertLessEqual(err_ms, 80, f'word[{idx}] err={err_ms}ms words={words}')

    def test_midline_breath_valley_and_late_entry_snap(self):
        """Mid-line breath dip and 450ms pre-singing LRC lead should snap accurately."""
        hop_ms = 10
        n_frames = 600
        rms = np.full(n_frames, 0.005, dtype=np.float32)
        flux = np.zeros(n_frames, dtype=np.float32)

        # LRC says 1000ms (frame 100), actual singing starts at 1450ms (frame 145)
        # Phrase 1: "风 起，" at 145, 175 -> breath dip at 210..235 -> Phrase 2: "云 涌" at 240, 275..320
        segs = [(145, 173), (175, 208), (240, 272), (275, 320)]
        for s, e in segs:
            rms[s:e] = 0.72
            flux[s] = 1.65

        words, _ = worker._align_line_vocal_dp(
            ['风', '起，', '云', '涌'], 1000, 3500, rms, flux, hop_ms,
            prev_end_ms=0, next_start_ms=3500,
        )
        self.assertEqual(len(words), 4)
        self.assertLessEqual(abs(words[0]['start'] - 1450), 60, f'首字未贴合延后起唱: {words}')
        self.assertLessEqual(abs(words[2]['start'] - 2400), 80, f'句中停顿后起音未贴合低谷: {words}')


@unittest.skipUnless(HAS_NUMPY, 'numpy not installed')
class TestManagedJobScheduler(unittest.TestCase):
    def setUp(self):
        with worker._JOB_LOCK:
            worker._JOBS.clear()
            worker._JOB_META.clear()
            worker._JOB_DEDUPE.clear()
            worker._ACTIVE_JOBS = 0

    def test_dedupes_active_jobs_and_serializes_gpu_slot(self):
        started = threading.Event()
        release = threading.Event()
        ran = []

        def slow_job(jid):
            ran.append(jid)
            started.set()
            release.wait(2.0)
            return {'ok': True}

        jid1, st1, d1 = worker._submit_managed_job('sep', 'same-key', 'run', slow_job, 'done')
        self.assertEqual(st1, 'queued')
        self.assertFalse(d1)
        self.assertTrue(started.wait(2.0))

        # Identical dedupe key reuses existing active job.
        jid2, st2, d2 = worker._submit_managed_job('sep', 'same-key', 'run', slow_job, 'done')
        self.assertTrue(d2)
        self.assertEqual(jid2, jid1)
        self.assertIn(st2, ('queued', 'running'))

        # Queued distinct job cancelled before acquiring GPU slot never runs.
        other_ran = []
        jid3, _, _ = worker._submit_managed_job('sep', 'other-key', 'run', lambda _: other_ran.append(1), 'done')
        with worker._JOB_LOCK:
            worker._JOB_META[jid3]['cancelled'] = True
            worker._JOBS[jid3]['status'] = 'cancelled'

        release.set()
        deadline = time.time() + 2.0
        while time.time() < deadline:
            with worker._JOB_LOCK:
                if worker._ACTIVE_JOBS == 0:
                    break
            time.sleep(0.01)

        with worker._JOB_LOCK:
            self.assertEqual(worker._ACTIVE_JOBS, 0)
            self.assertEqual(worker._JOBS[jid1]['status'], 'done')
            self.assertEqual(worker._JOBS[jid3]['status'], 'cancelled')
        self.assertEqual(ran, [jid1])
        self.assertEqual(other_ran, [])

    def test_prune_jobs_evicts_expired_and_excess_finished(self):
        now = time.time()
        with worker._JOB_LOCK:
            worker._JOBS['old'] = {'status': 'done'}
            worker._JOB_META['old'] = {'dedupeKey': 'k_old', 'cancelled': False, 'finishedAt': now - worker._JOB_TTL_SEC - 5}
            worker._JOB_DEDUPE['k_old'] = 'old'
            for i in range(worker._MAX_FINISHED_JOBS + 5):
                jid = f'j{i}'
                worker._JOBS[jid] = {'status': 'done'}
                worker._JOB_META[jid] = {'dedupeKey': '', 'cancelled': False, 'finishedAt': now - 100 + i}
            worker._prune_jobs_locked(now=now)
            self.assertNotIn('old', worker._JOBS)
            self.assertNotIn('k_old', worker._JOB_DEDUPE)
            self.assertEqual(len(worker._JOBS), worker._MAX_FINISHED_JOBS)

    def test_fetch_audio_cleans_temp_file_on_error_and_cancel(self):
        created = []
        orig_mkstemp = worker.tempfile.mkstemp

        def track_mkstemp(*args, **kwargs):
            fd, path = orig_mkstemp(*args, **kwargs)
            created.append(path)
            return fd, path

        with patch.object(worker.tempfile, 'mkstemp', side_effect=track_mkstemp):
            with patch.object(worker.urllib.request, 'urlopen', side_effect=OSError('net fail')):
                with self.assertRaises(OSError):
                    worker._fetch_audio_to_temp('http://127.0.0.1:8001/fail.mp3')
            self.assertEqual(len(created), 1)
            self.assertFalse(os.path.exists(created[0]))

            with patch.object(worker.urllib.request, 'urlopen', return_value=io.BytesIO(b'x' * 131072)):
                with self.assertRaises(InterruptedError):
                    worker._fetch_audio_to_temp(
                        'http://127.0.0.1:8001/cancel.mp3',
                        is_cancelled=lambda: True,
                    )
            self.assertEqual(len(created), 2)
            self.assertFalse(os.path.exists(created[1]))


@unittest.skipUnless(HAS_NUMPY, 'numpy not installed')
class TestAsyncAudioContract(unittest.TestCase):
    def setUp(self):
        # Drive the real FIFO synchronously, with no timer, socket or model.
        state = patch.multiple(worker, _JOBS={}, _JOB_META={}, _JOB_DEDUPE={},
                               _PENDING={}, _ACTIVE_JOBS=0, _DRAINING=False)
        state.start()
        self.addCleanup(state.stop)
        start = patch.object(threading.Thread, 'start')
        self.start_thread = start.start()
        self.addCleanup(start.stop)

    def request(self, path, body=None, expected=200):
        handler = object.__new__(worker.AiAudioHandler)
        handler.path = path
        handler._send_json = lambda obj, status=200: (status, obj)
        if body is None:
            code, data = handler.do_GET()
        else:
            raw = json.dumps(body).encode()
            handler.headers = {'Content-Length': str(len(raw))}
            handler.rfile = io.BytesIO(raw)
            code, data = handler.do_POST()
        self.assertEqual(code, expected, data)
        return data

    def test_alignment_key_covers_each_line_and_both_times(self):
        line = dict(text='乙', start=100, end=200)
        body = {'async': True, 'audioUrl': '/local', 'clientId': 'a',
                'lines': [dict(text='甲', start=0, end=100), line]}
        first = self.request('/align', body)
        body['clientId'] = 'b'
        body['lines'][1] = dict(reversed(list(line.items())))
        same = self.request('/align', body)
        self.assertTrue(same['deduped'])
        self.assertEqual(first['jobId'], same['jobId'])
        for change in (dict(text='丙'), dict(start=101), dict(end=201)):
            body['lines'][1] = dict(line, **change)
            self.assertFalse(self.request('/align', body)['deduped'])
        self.assertEqual(worker._ACTIVE_JOBS, 4)
        self.start_thread.assert_called_once()

    def test_alignment_cache_distinguishes_end_time(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(worker, 'ALIGN_CACHE_DIR', directory), \
                patch.object(worker, 'STEMS_CACHE_DIR', directory), \
                patch.object(worker, '_fetch_audio_to_temp', return_value=('', 'same')), \
                patch.object(worker, '_decode_to_f32', return_value=(np.zeros((2, 1200)), 16000)), \
                patch.object(worker, '_separate_onnx_chunked',
                             return_value=({'vocals': np.zeros((2, 1200))}, 'fake')) as inference, \
                patch.object(worker.ORT_MGR, 'unload'):
            for end in (30, 50, 50):
                output = worker.run_align(lines=[dict(start=0, end=end, text='')])
                self.assertEqual(output['lines'][0]['end'], end)
            self.assertEqual(inference.call_count, 2)

    def test_detach_is_per_consumer_and_legacy_is_counted(self):
        body = {'audioUrl': '/local'}
        jid = self.request('/separate', body)['jobId']
        for client in (None, 'a', 'a', 'b'):
            args = dict(body, clientId=client) if client else body
            self.assertEqual(self.request('/separate', args)['jobId'], jid)
        cancel = f'/job/{jid}/cancel'
        for args in ({'clientId': 'unknown'}, {'clientId': 'a'}, {'clientId': 'a'}, {}, {}):
            self.assertEqual(self.request(cancel, args)['status'], 'queued')
        self.assertEqual(self.request(cancel, {'clientId': 'b'})['status'], 'cancelled')
        self.assertEqual(self.request(f'/job/{jid}')['status'], 'cancelled')
        self.assertFalse(worker._PENDING)
        self.assertEqual(worker._ACTIVE_JOBS, 0)
        self.assertGreater(worker._JOB_META[jid]['finishedAt'], 0)
        retry = self.request('/separate', body)
        self.assertNotEqual(retry['jobId'], jid)
        with patch.object(worker, 'run_separate', return_value={}) as run:
            worker._drain_jobs()
            run.assert_called_once_with('/local', None, 'track.mp3', '6stem', job_id=retry['jobId'])

    def test_limits_reject_distinct_work_but_allow_sharing_and_release_bytes(self):
        body = dict(audioBase64='AAAA', clientId='a')
        other = dict(body, audioBase64='BBBB')
        jid = self.request('/separate', body)['jobId']
        size = worker._JOB_META[jid]['inputBytes']
        self.assertGreaterEqual(size, 4)
        for limit in (dict(_MAX_INPUT_BYTES=size), dict(_MAX_ACTIVE_JOBS=1)):
            with patch.multiple(worker, **limit):
                self.assertEqual(self.request('/separate', other, 429)['error'], 'busy')
                shared = self.request('/separate', dict(body, clientId='b'))
                self.assertEqual(shared['jobId'], jid)
                self.assertEqual(worker._ACTIVE_JOBS, 1)
        for client in ('a', 'b'):
            self.request(f'/job/{jid}/cancel', dict(clientId=client))
        with patch.object(worker, '_MAX_INPUT_BYTES', size):
            self.assertFalse(self.request('/separate', other)['deduped'])

    def test_poll_renews_queue_lease_and_abandoned_work_never_runs(self):
        with patch.object(worker.time, 'monotonic', return_value=100) as clock, \
                patch.object(worker, '_QUEUE_IDLE_SEC', 10):
            expired = self.request('/separate', dict(audioUrl='/old'))['jobId']
            live = self.request('/separate', dict(audioUrl='/live'))['jobId']
            clock.return_value = 108
            self.assertEqual(self.request(f'/job/{live}')['status'], 'queued')
            clock.return_value = 111
            with patch.object(worker, 'run_separate', return_value={}) as run:
                worker._drain_jobs()
                run.assert_called_once_with('/live', None, 'track.mp3', '6stem', job_id=live)
            self.assertEqual(self.request(f'/job/{expired}')['status'], 'cancelled')
            self.assertEqual(self.request(f'/job/{live}')['status'], 'done')
            self.assertEqual(worker._ACTIVE_JOBS, 0)

    def test_last_consumer_stops_onnx_between_chunks(self):
        body = dict(audioUrl='/local', mode='2stem', clientId='a')
        jid = self.request('/separate', body)['jobId']
        self.request('/separate', dict(body, clientId='b'))
        statuses = []

        def infer(*args):
            client = 'a' if not statuses else 'b'
            statuses.append(self.request(f'/job/{jid}/cancel', dict(clientId=client))['status'])
            return [np.zeros((2, 8), dtype=np.float32)]

        with tempfile.TemporaryDirectory() as directory, \
                patch.object(worker, 'STEMS_CACHE_DIR', directory), \
                patch.object(worker, '_fetch_audio_to_temp', return_value=('', 'fake')), \
                patch.object(worker, '_decode_to_f32', return_value=(np.zeros((2, 48)), 16000)), \
                patch.object(worker, '_separate_mini_bs_roformer_v2', return_value=None), \
                patch.object(worker.ORT_MGR, 'load_model') as load, \
                patch.object(worker.ORT_MGR, 'unload') as unload, \
                patch.object(worker, '_encode_stem') as encode:
            session = load.return_value
            session.get_inputs.return_value[0].shape = [1, 2, 8]
            session.run.side_effect = infer
            worker._drain_jobs()
            self.assertEqual(statuses, ['running', 'cancelled'])
            self.assertEqual(session.run.call_count, 2)
            unload.assert_called_once()
            encode.assert_not_called()
        self.assertEqual(self.request(f'/job/{jid}')['status'], 'cancelled')
        self.assertFalse(worker._JOB_DEDUPE)
        self.assertEqual(worker._ACTIVE_JOBS, 0)

    def test_cancelled_inference_holds_budget_until_exit_and_preserves_retry(self):
        body = dict(audioUrl='/local', clientId='a')
        old = self.request('/separate', body)['jobId']
        size = worker._JOB_META[old]['inputBytes']
        observed = []

        def run(*args, job_id):
            if job_id == old:
                self.request(f'/job/{old}/cancel', dict(clientId='a'))
                with patch.object(worker, '_MAX_INPUT_BYTES', size):
                    observed.append(self.request('/separate', body, 429)['error'])
                observed.append(self.request('/separate', body)['jobId'])
                raise InterruptedError('late cancellation')
            if len(observed) == 2:
                observed.append(self.request('/separate', body)['jobId'])
            return {}

        with patch.object(worker, 'run_separate', side_effect=run) as inference:
            worker._drain_jobs()
        self.assertEqual(inference.call_count, 2)
        busy, retry, joined = observed
        self.assertEqual(busy, 'busy')
        self.assertNotEqual(old, retry)
        self.assertEqual(retry, joined)
        self.assertEqual(self.request(f'/job/{old}')['status'], 'cancelled')
        self.assertEqual(self.request(f'/job/{retry}')['status'], 'done')
        self.assertEqual(worker._ACTIVE_JOBS, 0)

    def test_align_cancellation_interrupts_progress_before_fallback(self):
        jid = self.request('/align', {'async': True, 'audioUrl': '/local', 'clientId': 'a'})['jobId']
        continued = []

        def infer(*args, progress_cb, **kwargs):
            self.request(f'/job/{jid}/cancel', dict(clientId='a'))
            progress_cb(0.3, 'inference')
            continued.append(True)

        with tempfile.TemporaryDirectory() as directory, \
                patch.object(worker, 'STEMS_CACHE_DIR', directory), \
                patch.object(worker, 'ALIGN_CACHE_DIR', directory), \
                patch.object(worker, '_fetch_audio_to_temp', return_value=('', 'fake')), \
                patch.object(worker, '_decode_to_f32', return_value=(np.zeros((2, 48)), 16000)), \
                patch.object(worker, '_separate_onnx_chunked', side_effect=infer) as inference, \
                patch.object(worker, '_separate_spectral_dsp') as fallback, \
                patch.object(worker.ORT_MGR, 'unload'):
            worker._drain_jobs()
            inference.assert_called_once()
            fallback.assert_not_called()
            self.assertFalse(continued)
            self.assertFalse(os.listdir(directory))
        self.assertEqual(self.request(f'/job/{jid}')['status'], 'cancelled')

    def test_invalid_client_does_not_detach_and_all_consumers_are_bounded(self):
        body = dict(audioUrl='/local', clientId='a')
        jid = self.request('/separate', body)['jobId']
        for bad in ([], ' ', 'x' * 129):
            self.request(f'/job/{jid}/cancel', dict(clientId=bad), 400)
        with patch.object(worker, '_MAX_CONSUMERS', 1):
            self.request('/separate', dict(body, clientId='b'), 429)
            self.assertTrue(self.request('/separate', body)['deduped'])
        self.assertEqual(self.request(f'/job/{jid}')['status'], 'queued')
        self.request('/job/missing/cancel', dict(clientId='a'), 404)


if __name__ == '__main__':
    unittest.main()
