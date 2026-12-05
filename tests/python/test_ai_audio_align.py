# -*- coding: utf-8 -*-
"""Regression tests for offline vocal word alignment (global Viterbi DP)."""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
SCRIPTS_DIR = os.path.join(ROOT, 'scripts')
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

try:
    import numpy as np
    import ai_audio_worker as worker
    HAS_NUMPY = True
except Exception:
    HAS_NUMPY = False


@unittest.skipUnless(HAS_NUMPY, 'numpy not installed')
class TestOfflineWordAlignViterbi(unittest.TestCase):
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


if __name__ == '__main__':
    unittest.main()
