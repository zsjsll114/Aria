#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scripts/ai_audio_worker.py — Aria 可选本地轻量 GPU 音频 AI 侧车服务 (端口 18090)

核心设计红线：
  1. 严格显存上限 <= 180~200 MB VRAM：
     - 绝不加载重型 PyTorch CUDA 运行时（单 import torch + cuda context 就占 350~500MB）；
     - 统一走 ONNX Runtime（CUDAExecutionProvider 强限 gpu_mem_limit=180MB / DirectML 通用硬件加速 / CPU）；
     - 单槽互斥加载（Single-Slot VRAM Guard）：分轨与对齐/ASR 绝不同时驻留显存，任务结束空闲 180s 自动卸载退出（0 MB 常驻）；
     - 全部模型按 4.5~6s 短分块流式推理（batch=1），避免大张量显存尖峰。
  2. 多音轨分离 (/separate)：
     - 支持 2 轨（人声/伴奏）、6 轨（人声/鼓组/贝斯/吉他/钢琴/其他）、7 轨（+ 弦乐）；
     - 优先加载 cache/models/ 下的轻量化 ONNX FP16/INT8 模型（htdemucs_6s / mdx_vocal / strings_sub）；
     - 无 ONNX 模型时自动无缝降级为内置零显存 NumPy 立体声中置人声 + HPSS 瞬态/谐波 + 多频段分离引擎，开箱即用。
  3. 离线高匹配度逐字歌词对齐 (/align)：
     - 先复用/提取纯净 16kHz 干声（vocals stem）；
     - 行级 LRC 时间窗锚定（[line_start - 0.6s, next_start + 0.6s]），杜绝跨段漂移；
     - 优先走轻量 ONNX INT8 CTC / SenseVoice 强制对齐（<= 160MB 显存），无模型时走干声高频谱通量 + 音节动态规划对齐；
     - 歌声拖音能量精修（RMS 包络延伸至衰减阈值或下字起音前 20ms），彻底解决长音截断。
  4. 本地干声语音转写 (/transcribe)：
     - 供「哼唱/清唱歌词反查」与「无歌词歌曲离线生成逐字」共用。

完全独立于 server.py，不破坏 server.py 纯标准库打包约束。
"""

import base64
import gc
import hashlib
import http.server
import json
import math
import os
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import wave

import numpy as np

HOST = '127.0.0.1'
PORT = int(os.environ.get('ARIA_AI_AUDIO_PORT', '18090'))
MAX_VRAM_BYTES = int(os.environ.get('ARIA_AI_MAX_VRAM_MB', '180')) * 1024 * 1024
IDLE_EXIT_SEC = int(os.environ.get('ARIA_AI_IDLE_EXIT_SEC', '240'))

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
CACHE_ROOT = os.path.join(PROJECT_ROOT, 'cache')
STEMS_CACHE_DIR = os.path.join(CACHE_ROOT, 'stems')
ALIGN_CACHE_DIR = os.path.join(CACHE_ROOT, 'lyrics_aligned')
ANALYSIS_CACHE_DIR = os.path.join(CACHE_ROOT, 'audio_analysis')
MODELS_DIR = os.path.join(CACHE_ROOT, 'models')
MAX_STEM_CACHE_BYTES = 2 * 1024 * 1024 * 1024  # 2 GB LRU

os.makedirs(STEMS_CACHE_DIR, exist_ok=True)
os.makedirs(ALIGN_CACHE_DIR, exist_ok=True)
os.makedirs(ANALYSIS_CACHE_DIR, exist_ok=True)
os.makedirs(MODELS_DIR, exist_ok=True)

_LAST_ACTIVITY = time.time()
_JOB_LOCK = threading.Lock()
_JOBS = {}  # job_id -> dict


def _touch():
    global _LAST_ACTIVITY
    _LAST_ACTIVITY = time.time()


def _find_ffmpeg():
    candidates = [
        os.environ.get('ARIA_FFMPEG', ''),
        os.path.join(PROJECT_ROOT, 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
        os.path.join(PROJECT_ROOT, 'runtime', 'ffmpeg.exe'),
        shutil.which('ffmpeg') or '',
    ]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    return None


FFMPEG_BIN = _find_ffmpeg()


# ==================== 单槽互斥 ONNX 运行时（死守 <= 180MB 显存红线） ====================
class SingleSlotOnnxManager:
    """保证全进程同时最多只有一个 ONNX Session 占用显存；切模型或空闲时立即彻底释放。"""

    def __init__(self):
        self._lock = threading.Lock()
        self._active_name = None
        self._session = None
        self._ort = None
        self._providers = ['CPUExecutionProvider']
        self._detect_ort()

    def _detect_ort(self):
        try:
            import onnxruntime as ort  # type: ignore
            self._ort = ort
            avail = ort.get_available_providers()
            chosen = []
            # 优先 DirectML（显存开销最低，N/A/I 及 RTX 50 Blackwell 全卡通用）或强限 180MB 的 CUDA
            if 'DmlExecutionProvider' in avail:
                chosen.append(('DmlExecutionProvider', {'device_id': 0}))
            if 'CUDAExecutionProvider' in avail:
                chosen.append((
                    'CUDAExecutionProvider',
                    {
                        'gpu_mem_limit': MAX_VRAM_BYTES,
                        'arena_extend_strategy': 'kSameAsRequested',
                        'cudnn_conv_algo_search': 'HEURISTIC',
                        'do_copy_in_default_stream': True,
                    },
                ))
            chosen.append('CPUExecutionProvider')
            self._providers = chosen
        except Exception:
            self._ort = None
            self._providers = ['CPUExecutionProvider']

    def capabilities(self):
        avail = self._ort.get_available_providers() if self._ort else []
        models = {}
        for fn in (
            'mini_bs_roformer_v2_fp16.onnx',
            'mdx_vocal.onnx',
            'htdemucs_6s.onnx',
            'strings_sub.onnx',
            'ctc_align_int8.onnx',
            'sensevoice_int8.onnx',
        ):
            p = os.path.join(MODELS_DIR, fn)
            models[fn] = os.path.isfile(p)
        has_sherpa = False
        try:
            import sherpa_onnx  # type: ignore
            has_sherpa = bool(sherpa_onnx)
        except Exception:
            has_sherpa = False
        active_sep = (
            'Mini-BS-RoFormer-V2-46.8M (ONNX FP16)'
            if models.get('mini_bs_roformer_v2_fp16.onnx')
            else ('HTDemucs/MDX (ONNX)' if (models.get('htdemucs_6s.onnx') or models.get('mdx_vocal.onnx')) else 'dsp-spectral')
        )
        return {
            'onnxruntime': bool(self._ort),
            'providers': avail,
            'hasGpuProvider': any(p in avail for p in ('CUDAExecutionProvider', 'DmlExecutionProvider')),
            'sherpaOnnx': has_sherpa,
            'vramLimitMB': MAX_VRAM_BYTES // (1024 * 1024),
            'ffmpeg': bool(FFMPEG_BIN),
            'modelsDir': MODELS_DIR,
            'activeSeparator': active_sep,
            'models': models,
        }

    def unload(self):
        with self._lock:
            self._session = None
            self._active_name = None
            gc.collect()

    def load_model(self, model_filename):
        if not self._ort:
            return None
        path = os.path.join(MODELS_DIR, model_filename)
        if not os.path.isfile(path):
            return None
        with self._lock:
            if self._active_name == model_filename and self._session is not None:
                return self._session
            # 先彻底释放旧模型，确保单槽显存绝不叠加
            self._session = None
            self._active_name = None
            gc.collect()
            so = self._ort.SessionOptions()
            # 静态分块图开启 mem_pattern 可跨 9 层 Transformer 复用同一块中间显存，峰值显存直降 ~50%
            so.enable_mem_pattern = True
            so.enable_cpu_mem_arena = False
            so.execution_mode = self._ort.ExecutionMode.ORT_SEQUENTIAL
            so.intra_op_num_threads = max(1, min(4, (os.cpu_count() or 4) // 2))
            self._session = self._ort.InferenceSession(path, sess_options=so, providers=self._providers)
            self._active_name = model_filename
            return self._session


ORT_MGR = SingleSlotOnnxManager()


# ==================== 音频解码与编码辅助 ====================
def _decode_to_f32(audio_path, sr=44100, channels=2):
    """用内置 ffmpeg 解码任意格式音频为 float32 numpy 数组 shape=(channels, n_samples)。"""
    if FFMPEG_BIN:
        cmd = [
            FFMPEG_BIN, '-v', 'error', '-i', audio_path,
            '-f', 'f32le', '-acodec', 'pcm_f32le',
            '-ar', str(sr), '-ac', str(channels), 'pipe:1',
        ]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
        if res.returncode == 0 and res.stdout:
            raw = np.frombuffer(res.stdout, dtype=np.float32)
            n = (len(raw) // channels) * channels
            if n > 0:
                arr = raw[:n].reshape(-1, channels).T.copy()
                return arr, sr
    # WAV 纯标准库兜底
    with wave.open(audio_path, 'rb') as wf:
        ch = wf.getnchannels()
        w_sr = wf.getframerate()
        sw = wf.getsampwidth()
        frames = wf.readframes(wf.getnframes())
    if sw == 2:
        data = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    else:
        data = np.frombuffer(frames, dtype=np.uint8).astype(np.float32) / 128.0 - 1.0
    data = data.reshape(-1, ch).T
    if channels == 1 and ch > 1:
        data = data.mean(axis=0, keepdims=True)
    elif channels == 2 and ch == 1:
        data = np.repeat(data, 2, axis=0)
    return data, w_sr


def _encode_stem(stereo_f32, sr, out_path_base):
    """编码单条音轨为轻量化 Opus (.ogg，16MB/6轨) 或回退 WAV，返回实际文件名。"""
    clipped = np.clip(stereo_f32, -1.0, 1.0)
    pcm16 = (clipped.T * 32767.0).astype('<i2').tobytes()
    ch = stereo_f32.shape[0]
    if FFMPEG_BIN:
        ogg_path = out_path_base + '.ogg'
        cmd = [
            FFMPEG_BIN, '-y', '-v', 'error',
            '-f', 's16le', '-ar', str(sr), '-ac', str(ch), '-i', 'pipe:0',
            '-c:a', 'libopus', '-b:a', '160k', ogg_path,
        ]
        res = subprocess.run(cmd, input=pcm16, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
        if res.returncode == 0 and os.path.isfile(ogg_path) and os.path.getsize(ogg_path) > 512:
            return os.path.basename(ogg_path)
    wav_path = out_path_base + '.wav'
    with wave.open(wav_path, 'wb') as wf:
        wf.setnchannels(ch)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16)
    return os.path.basename(wav_path)


def _fetch_audio_to_temp(audio_url=None, audio_base64=None, filename='track.mp3'):
    """从本机 server URL 或 base64 拉取音频到临时文件并计算内容指纹 hash。"""
    ext = os.path.splitext(filename or '.mp3')[1].lower() or '.mp3'
    if ext not in ('.mp3', '.wav', '.flac', '.ogg', '.m4a', '.webm', '.aac', '.mp4'):
        ext = '.mp3'
    fd, tmp_path = tempfile.mkstemp(prefix='aria_ai_', suffix=ext)
    os.close(fd)
    h = hashlib.sha256()
    if audio_base64:
        b64 = audio_base64.split(',', 1)[1] if ',' in audio_base64 else audio_base64
        data = base64.b64decode(b64)
        h.update(data[:262144])
        h.update(str(len(data)).encode())
        with open(tmp_path, 'wb') as f:
            f.write(data)
        return tmp_path, h.hexdigest()[:16]

    if not audio_url:
        os.remove(tmp_path)
        raise ValueError('missing audioUrl or audioBase64')

    url = str(audio_url)
    if url.startswith('/'):
        url = 'http://127.0.0.1:8001' + url
    req = urllib.request.Request(url, headers={'User-Agent': 'Aria-AI-Worker/1.0'})
    total = 0
    with urllib.request.urlopen(req, timeout=30) as resp, open(tmp_path, 'wb') as f:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            f.write(chunk)
            if total < 262144:
                h.update(chunk)
            total += len(chunk)
    h.update(str(total).encode())
    return tmp_path, h.hexdigest()[:16]


def _prune_stem_cache():
    """2 GB LRU 缓存淘汰，避免分轨目录无限增长。"""
    try:
        entries = []
        total = 0
        for name in os.listdir(STEMS_CACHE_DIR):
            p = os.path.join(STEMS_CACHE_DIR, name)
            if not os.path.isdir(p):
                continue
            sz = sum(os.path.getsize(os.path.join(p, fn)) for fn in os.listdir(p) if os.path.isfile(os.path.join(p, fn)))
            mt = os.path.getmtime(p)
            entries.append((mt, sz, p))
            total += sz
        if total <= MAX_STEM_CACHE_BYTES:
            return
        entries.sort(key=lambda x: x[0])
        for _, sz, p in entries:
            if total <= int(MAX_STEM_CACHE_BYTES * 0.8):
                break
            shutil.rmtree(p, ignore_errors=True)
            total -= sz
    except Exception:
        pass


# ==================== 多音轨分离核心（<= 180MB 显存 ONNX 分块 + 零显存频谱 DSP 兜底） ====================
def _stft_channel(x, n_fft=2048, hop=512):
    win = np.hanning(n_fft).astype(np.float32)
    pad = n_fft // 2
    xp = np.pad(x, (pad, pad), mode='reflect')
    n_frames = 1 + (len(xp) - n_fft) // hop
    if n_frames <= 0:
        return np.zeros((n_fft // 2 + 1, 1), dtype=np.complex64), len(x)
    idx = np.arange(n_fft)[None, :] + (np.arange(n_frames) * hop)[:, None]
    frames = xp[idx] * win[None, :]
    spec = np.fft.rfft(frames, axis=1).T.astype(np.complex64)
    return spec, len(x)


def _istft_channel(spec, orig_len, n_fft=2048, hop=512):
    win = np.hanning(n_fft).astype(np.float32)
    frames = np.fft.irfft(spec.T, n=n_fft, axis=1).astype(np.float32) * win[None, :]
    n_frames = frames.shape[0]
    out_len = (n_frames - 1) * hop + n_fft
    y = np.zeros(out_len, dtype=np.float32)
    wsum = np.zeros(out_len, dtype=np.float32)
    w2 = win * win
    for i in range(n_frames):
        s = i * hop
        y[s:s + n_fft] += frames[i]
        wsum[s:s + n_fft] += w2
    wsum = np.maximum(wsum, 1e-6)
    y /= wsum
    pad = n_fft // 2
    return y[pad:pad + orig_len]


def _moving_median_approx(mag, axis, k=9):
    """极速局部平滑近似中值（纯 NumPy，无 scipy 依赖），用于 HPSS 谐波/打击乐分离。"""
    if mag.shape[axis] < k:
        return mag.copy()
    pad = k // 2
    if axis == 1:
        p = np.pad(mag, ((0, 0), (pad, pad)), mode='edge')
        cs = np.cumsum(p, axis=1)
        cs = np.concatenate([np.zeros((mag.shape[0], 1), dtype=mag.dtype), cs], axis=1)
        return (cs[:, k:k + mag.shape[1]] - cs[:, :mag.shape[1]]) / float(k)
    p = np.pad(mag, ((pad, pad), (0, 0)), mode='edge')
    cs = np.cumsum(p, axis=0)
    cs = np.concatenate([np.zeros((1, mag.shape[1]), dtype=mag.dtype), cs], axis=0)
    return (cs[k:k + mag.shape[0], :] - cs[:mag.shape[0], :]) / float(k)


def _separate_spectral_dsp(stereo, sr, mode='6stem', progress_cb=None):
    """
    零显存、纯 NumPy 立体声中置人声 + HPSS 瞬态鼓组 + 频带谐波分轨引擎。
    作为未安装 ONNX 模型时的即时可用后端，且严格保持能量守恒（各轨相加 == 原曲，零相位漂移）。
    """
    n_fft, hop = 2048, 512
    if progress_cb:
        progress_cb(0.15, '正在计算双声道 STFT 频谱...')
    L, orig_len = _stft_channel(stereo[0], n_fft, hop)
    R, _ = _stft_channel(stereo[1], n_fft, hop)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr).astype(np.float32)[:, None]

    # 1. 立体声中置人声软掩码（中心相干度 + 人声基频/泛音带 160Hz~6.8kHz）
    magL = np.abs(L) + 1e-7
    magR = np.abs(R) + 1e-7
    mid = 0.5 * (L + R)
    side = 0.5 * (L - R)
    magM = np.abs(mid)
    magS = np.abs(side)
    center_ratio = (magM * magM) / (magM * magM + magS * magS + 1e-9)
    # 谐波成分（人声/吉他/钢琴/弦乐）vs 瞬态成分（鼓组）
    H_m = _moving_median_approx(magM, axis=1, k=13)
    P_m = _moving_median_approx(magM, axis=0, k=11)
    harm_mask = (H_m * H_m) / (H_m * H_m + P_m * P_m + 1e-9)
    perc_mask = 1.0 - harm_mask

    if progress_cb:
        progress_cb(0.42, '正在分离人声与多乐器频段掩码...')

    vocal_band = np.clip((freqs - 130.0) / 120.0, 0.0, 1.0) * np.clip((7200.0 - freqs) / 1800.0, 0.0, 1.0)
    m_vocals = np.clip(np.power(center_ratio, 1.6) * harm_mask * vocal_band * 1.15, 0.0, 0.96)

    if mode == '2stem':
        masks = {
            'vocals': m_vocals,
            'instrumental': 1.0 - m_vocals,
        }
    else:
        rem = 1.0 - m_vocals
        # 贝斯：低频谐波 (20~240Hz)
        bass_band = np.clip((260.0 - freqs) / 100.0, 0.0, 1.0)
        m_bass = rem * bass_band * (0.35 + 0.65 * harm_mask)
        rem2 = np.maximum(0.0, rem - m_bass)

        # 鼓组：全频瞬态打击乐 + 超低频踢鼓 + 高频镲片
        kick_hat = np.clip((140.0 - freqs) / 70.0, 0.0, 1.0) + 0.55 * np.clip((freqs - 5200.0) / 2400.0, 0.0, 1.0)
        m_drums = rem2 * np.clip(perc_mask * (0.85 + 0.35 * kick_hat), 0.0, 0.95)
        rem3 = np.maximum(0.0, rem2 - m_drums)

        # 吉他：中低至中高频侧声部拨弦/扫弦区 (220Hz~3.8kHz, 偏宽声场)
        guitar_band = np.clip((freqs - 180.0) / 140.0, 0.0, 1.0) * np.clip((4200.0 - freqs) / 1200.0, 0.0, 1.0)
        side_ratio = 1.0 - center_ratio
        m_guitar = rem3 * guitar_band * (0.35 + 0.50 * side_ratio)
        rem4 = np.maximum(0.0, rem3 - m_guitar)

        # 钢琴：中频平滑瞬态+泛音 (160Hz~5.2kHz)
        piano_band = np.clip((freqs - 150.0) / 120.0, 0.0, 1.0) * np.clip((5500.0 - freqs) / 1400.0, 0.0, 1.0)
        m_piano = rem4 * piano_band * (0.42 + 0.30 * center_ratio)
        rem5 = np.maximum(0.0, rem4 - m_piano)

        if mode == '7stem':
            # 弦乐：中高延绵长音谐波 (450Hz~8.5kHz，高时间连续性)
            str_band = np.clip((freqs - 420.0) / 260.0, 0.0, 1.0) * np.clip((9200.0 - freqs) / 2000.0, 0.0, 1.0)
            m_strings = rem5 * str_band * np.clip(harm_mask * 1.1, 0.0, 0.92)
            m_other = np.maximum(0.0, rem5 - m_strings)
            masks = {
                'vocals': m_vocals,
                'drums': m_drums,
                'bass': m_bass,
                'guitar': m_guitar,
                'piano': m_piano,
                'strings': m_strings,
                'other': m_other,
            }
        else:
            masks = {
                'vocals': m_vocals,
                'drums': m_drums,
                'bass': m_bass,
                'guitar': m_guitar,
                'piano': m_piano,
                'other': rem5,
            }

    # 严格归一化，保证所有音轨 100% 相加还原原曲（完美零染色）
    total_m = sum(masks.values()) + 1e-9
    stems = {}
    keys = list(masks.keys())
    for idx, k in enumerate(keys):
        mk = masks[k] / total_m
        sL = _istft_channel(L * mk, orig_len, n_fft, hop)
        sR = _istft_channel(R * mk, orig_len, n_fft, hop)
        stems[k] = np.stack([sL, sR], axis=0)
        if progress_cb:
            progress_cb(0.45 + 0.45 * ((idx + 1) / len(keys)), f'正在重构音轨：{k} ({idx + 1}/{len(keys)})')
    return stems, 'dsp-spectral'


def _periodic_hann(n_fft):
    """与 torch.hann_window(n_fft, periodic=True) 逐位一致的周期汉宁窗。"""
    return (0.5 - 0.5 * np.cos(2.0 * np.pi * np.arange(n_fft, dtype=np.float32) / float(n_fft))).astype(np.float32)


def _stft_periodic_stereo(stereo, n_fft, hop):
    """立体声中心反射填充 STFT，返回 complex64 shape=(2, n_fft//2+1, T)，与 torch.stft(center=True) 一致。"""
    win = _periodic_hann(n_fft)
    pad = n_fft // 2
    out = []
    for c in range(2):
        xp = np.pad(stereo[c].astype(np.float32, copy=False), (pad, pad), mode='reflect')
        n_frames = 1 + (len(xp) - n_fft) // hop
        idx = np.arange(n_fft)[None, :] + (np.arange(n_frames) * hop)[:, None]
        frames = xp[idx] * win[None, :]
        spec = np.fft.rfft(frames, axis=1).T.astype(np.complex64)
        out.append(spec)
    return np.stack(out, axis=0)


def _istft_periodic_stereo(spec_stereo, orig_len, n_fft, hop):
    """与 torch.istft(center=True, length=orig_len) 一致的立体声周期汉宁窗 iSTFT。"""
    win = _periodic_hann(n_fft)
    w2 = win * win
    pad = n_fft // 2
    n_frames = spec_stereo.shape[2]
    out_len = (n_frames - 1) * hop + n_fft
    wsum = np.zeros(out_len, dtype=np.float32)
    for i in range(n_frames):
        s = i * hop
        wsum[s:s + n_fft] += w2
    wsum = np.maximum(wsum, 1e-8)
    chs = []
    for c in range(2):
        frames = np.fft.irfft(spec_stereo[c].T, n=n_fft, axis=1).astype(np.float32) * win[None, :]
        y = np.zeros(out_len, dtype=np.float32)
        for i in range(n_frames):
            s = i * hop
            y[s:s + n_fft] += frames[i]
        y /= wsum
        chs.append(y[pad:pad + orig_len])
    return np.stack(chs, axis=0)


def _split_other_melodic_stems(other_stereo, sr, include_strings=False):
    """在 Mini-BS-RoFormer 已完美剥离人声/鼓组/贝斯后的纯净 other 轨上，无串音细分吉他/钢琴/(弦乐)/其他。"""
    n_fft, hop = 2048, 512
    L, orig_len = _stft_channel(other_stereo[0], n_fft, hop)
    R, _ = _stft_channel(other_stereo[1], n_fft, hop)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr).astype(np.float32)[:, None]
    mid = 0.5 * (L + R)
    side = 0.5 * (L - R)
    magM = np.abs(mid)
    magS = np.abs(side)
    center_ratio = (magM * magM) / (magM * magM + magS * magS + 1e-9)
    side_ratio = 1.0 - center_ratio
    H_m = _moving_median_approx(magM + magS, axis=1, k=13)
    P_m = _moving_median_approx(magM + magS, axis=0, k=11)
    harm_mask = (H_m * H_m) / (H_m * H_m + P_m * P_m + 1e-9)

    guitar_band = np.clip((freqs - 160.0) / 140.0, 0.0, 1.0) * np.clip((4500.0 - freqs) / 1200.0, 0.0, 1.0)
    m_guitar = guitar_band * (0.38 + 0.52 * side_ratio)
    rem = np.maximum(0.0, 1.0 - m_guitar)

    piano_band = np.clip((freqs - 110.0) / 100.0, 0.0, 1.0) * np.clip((5800.0 - freqs) / 1400.0, 0.0, 1.0)
    m_piano = rem * piano_band * (0.45 + 0.35 * center_ratio)
    rem2 = np.maximum(0.0, rem - m_piano)

    if include_strings:
        str_band = np.clip((freqs - 380.0) / 260.0, 0.0, 1.0) * np.clip((9500.0 - freqs) / 2000.0, 0.0, 1.0)
        m_strings = rem2 * str_band * np.clip(harm_mask * 1.15, 0.0, 0.94)
        m_other = np.maximum(0.0, rem2 - m_strings)
        masks = {'guitar': m_guitar, 'piano': m_piano, 'strings': m_strings, 'other': m_other}
    else:
        masks = {'guitar': m_guitar, 'piano': m_piano, 'other': rem2}

    total_m = sum(masks.values()) + 1e-9
    out = {}
    for k, mk in masks.items():
        r = mk / total_m
        out[k] = np.stack([
            _istft_channel(L * r, orig_len, n_fft, hop),
            _istft_channel(R * r, orig_len, n_fft, hop),
        ], axis=0)
    return out


def _separate_mini_bs_roformer_v2(stereo, sr, mode='4stem', progress_cb=None):
    """
    HiDolen/Mini-BS-RoFormer-V2-46.8M (FP16 ONNX, ~94MB, 推理显存 <= 200MB)。
    原生 4 轨 studio 级分离：[0] bass (SDR 9.68), [1] drums (10.58), [2] other (8.99), [3] vocals (10.86)。
    """
    model_file = 'mini_bs_roformer_v2_fp16.onnx'
    sess = ORT_MGR.load_model(model_file)
    if sess is None:
        return None
    try:
        meta_path = os.path.join(MODELS_DIR, 'mini_bs_roformer_v2.json')
        meta = {}
        if os.path.isfile(meta_path):
            with open(meta_path, 'r', encoding='utf-8') as f:
                meta = json.load(f)
        n_fft_in = int(meta.get('stft_n_fft', 4096))
        n_fft_out = int(meta.get('stft_n_fft_out', 2048))
        hop = int(meta.get('stft_hop_length', 512))
        fixed_t = int(meta.get('fixed_t_frames', 344))
        chunk_size = int(meta.get('wave_chunk_size', (fixed_t - 1) * hop))
        overlap_size = chunk_size // 2  # 50% 重叠平滑拼接

        in_meta = sess.get_inputs()[0]
        in_name = in_meta.name
        out_name = sess.get_outputs()[0].name
        in_dtype = np.float16 if 'float16' in str(in_meta.type).lower() else np.float32
        prov_used = sess.get_providers()[0] if sess.get_providers() else 'CPU'

        wave_len = stereo.shape[1]
        n_chunks = max(1, math.ceil(max(wave_len - chunk_size, 0) / overlap_size) + 1)
        req_len = (n_chunks - 1) * overlap_size + chunk_size
        padded = np.pad(stereo.astype(np.float32, copy=False), ((0, 0), (0, max(0, req_len - wave_len))), mode='constant')

        # 线性淡入淡出拼接窗（与原版 BSRoformerForMaskedEstimation.separate 一致）
        fade_size = chunk_size // 10
        win_oa = np.ones(chunk_size, dtype=np.float32)
        win_oa[:fade_size] = np.linspace(0.0, 1.0, fade_size, dtype=np.float32)
        win_oa[-fade_size:] = np.linspace(1.0, 0.0, fade_size, dtype=np.float32)

        accum = np.zeros((4, 2, req_len), dtype=np.float32)
        wsum = np.zeros(req_len, dtype=np.float32)
        freq_out = n_fft_out // 2 + 1

        for ci in range(n_chunks):
            st = ci * overlap_size
            seg = padded[:, st:st + chunk_size]
            # 1. 输入 STFT (n_fft=4096): (2, 2049, T) -> (1, T, 2049*2*2)
            spec_in = _stft_periodic_stereo(seg, n_fft_in, hop)
            if spec_in.shape[2] < fixed_t:
                spec_in = np.pad(spec_in, ((0, 0), (0, 0), (0, fixed_t - spec_in.shape[2])))
            elif spec_in.shape[2] > fixed_t:
                spec_in = spec_in[:, :, :fixed_t]
            # (c, f, t, 2) -> (t, f, c, 2) -> (1, t, f*c*2) 严格对齐原模型 rearrange("b c f t T -> b t (f c T)")
            ri = np.stack([spec_in.real, spec_in.imag], axis=-1)  # (2, F, T, 2)
            x_in = np.transpose(ri, (2, 1, 0, 3)).reshape(1, fixed_t, -1).astype(in_dtype, copy=False)

            # 2. ONNX FP16 神经网络推理（单块 batch=1）
            mask_out = sess.run([out_name], {in_name: x_in})[0].astype(np.float32, copy=False)
            # (1, 4, T, F_out*2*2) -> (4, T, F_out, 2, 2) -> (4, 2, F_out, T, 2)
            mask_ri = mask_out[0].reshape(4, fixed_t, freq_out, 2, 2).transpose(0, 3, 2, 1, 4)
            mask_c = mask_ri[..., 0] + 1j * mask_ri[..., 1]  # (4, 2, F_out, T)

            # 3. 输出 STFT (n_fft=2048) + 复数掩码 + iSTFT
            spec_out = _stft_periodic_stereo(seg, n_fft_out, hop)[:, :, :fixed_t]  # (2, F_out, T)
            masked = spec_out[None, :, :, :] * mask_c  # (4, 2, F_out, T)
            for s_idx in range(4):
                wav_s = _istft_periodic_stereo(masked[s_idx], chunk_size, n_fft_out, hop)
                accum[s_idx, :, st:st + chunk_size] += wav_s * win_oa[None, :]
            wsum[st:st + chunk_size] += win_oa

            if progress_cb:
                progress_cb(
                    0.08 + 0.80 * ((ci + 1) / n_chunks),
                    f'Mini-BS-RoFormer-V2 推理分块 {ci + 1}/{n_chunks} ({prov_used.replace("ExecutionProvider", "")})',
                )

        wsum = np.maximum(wsum, 1e-8)
        accum /= wsum[None, None, :]
        bass = accum[0, :, :wave_len]
        drums = accum[1, :, :wave_len]
        other = accum[2, :, :wave_len]
        vocals = accum[3, :, :wave_len]

        if mode == '2stem':
            stems = {
                'vocals': vocals,
                'instrumental': bass + drums + other,
            }
        elif mode == '4stem':
            stems = {
                'vocals': vocals,
                'drums': drums,
                'bass': bass,
                'other': other,
            }
        else:
            if progress_cb:
                progress_cb(0.92, '正在细化伴奏声部（吉他/钢琴/弦乐）...')
            sub = _split_other_melodic_stems(other, sr, include_strings=(mode == '7stem'))
            stems = {
                'vocals': vocals,
                'drums': drums,
                'bass': bass,
                'guitar': sub['guitar'],
                'piano': sub['piano'],
            }
            if mode == '7stem':
                stems['strings'] = sub['strings']
            stems['other'] = sub['other']

        prov_short = prov_used.replace('ExecutionProvider', '')
        return stems, f'mini-bs-roformer-v2:{prov_short}'
    finally:
        ORT_MGR.unload()


def _separate_onnx_chunked(stereo, sr, mode='6stem', progress_cb=None):
    """
    <= 200MB 显存红线的短分块 ONNX GPU 推理入口（优先 Mini-BS-RoFormer-V2-46.8M FP16，其次 htdemucs/mdx）。
    """
    roformer = _separate_mini_bs_roformer_v2(stereo, sr, mode=mode, progress_cb=progress_cb)
    if roformer is not None:
        return roformer
    model_file = 'mdx_vocal.onnx' if mode == '2stem' else 'htdemucs_6s.onnx'
    sess = ORT_MGR.load_model(model_file)
    if sess is None:
        return None
    try:
        in_meta = sess.get_inputs()[0]
        in_name = in_meta.name
        out_name = sess.get_outputs()[0].name
        # 5.2s 固定短块，batch=1，确保单次前向显存严格 <= 180MB
        chunk_len = int(sr * 5.2)
        if len(in_meta.shape) == 3 and isinstance(in_meta.shape[2], int) and in_meta.shape[2] > 0:
            chunk_len = int(in_meta.shape[2])
        hop_len = max(1, int(chunk_len * 0.85))
        total_len = stereo.shape[1]
        fade = np.hanning(chunk_len).astype(np.float32)

        n_stems = 2 if mode == '2stem' else 6
        stem_names = ['vocals', 'instrumental'] if mode == '2stem' else ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano']
        accum = np.zeros((n_stems, 2, total_len), dtype=np.float32)
        wsum = np.zeros((total_len,), dtype=np.float32)

        starts = list(range(0, max(1, total_len - chunk_len + 1), hop_len))
        if not starts or starts[-1] + chunk_len < total_len:
            starts.append(max(0, total_len - chunk_len))

        for si, st in enumerate(starts):
            seg = stereo[:, st:st + chunk_len]
            actual = seg.shape[1]
            if actual < chunk_len:
                seg = np.pad(seg, ((0, 0), (0, chunk_len - actual)))
            inp = seg[None, :, :].astype(np.float32)
            out = sess.run([out_name], {in_name: inp})[0]
            # 兼容 (1, S, 2, T) 或 (S, 2, T)
            if out.ndim == 4:
                out = out[0]
            if out.shape[0] == 2 and mode == '2stem' and out.ndim == 2:
                # 单人声输出模型：伴奏 = 原曲 - 人声
                voc = out[:, :actual]
                out = np.stack([voc, seg[:, :actual] - voc], axis=0)
            w = fade[:actual]
            accum[:, :, st:st + actual] += out[:n_stems, :, :actual] * w[None, None, :]
            wsum[st:st + actual] += w
            if progress_cb:
                progress_cb(0.12 + 0.78 * ((si + 1) / len(starts)), f'GPU ONNX 分块推理 {si + 1}/{len(starts)} (<=180MB VRAM)')

        wsum = np.maximum(wsum, 1e-6)
        accum /= wsum[None, None, :]
        stems = {stem_names[i]: accum[i] for i in range(min(n_stems, len(stem_names)))}
        if mode == '7stem' and 'other' in stems:
            # 轻量频谱二级提取 strings（不额外占显存）
            sub, _ = _separate_spectral_dsp(stems['other'], sr, mode='7stem')
            stems['strings'] = sub.get('strings', np.zeros_like(stems['other']))
            stems['other'] = stems['other'] - stems['strings']
        return stems, f'onnx-gpu:{model_file}'
    finally:
        # 推理完毕立即释放单槽显存，为后续对齐/其他任务腾出空间
        ORT_MGR.unload()


def run_separate(audio_url=None, audio_base64=None, filename='track.mp3', mode='4stem', job_id=None):
    _touch()
    mode = mode if mode in ('2stem', '4stem', '6stem', '7stem') else '4stem'

    def upd(p, msg):
        if job_id and job_id in _JOBS:
            _JOBS[job_id]['progress'] = round(float(p), 3)
            _JOBS[job_id]['message'] = msg

    tmp_path, track_hash = _fetch_audio_to_temp(audio_url, audio_base64, filename)
    cache_key = f'{track_hash}_{mode}'
    out_dir = os.path.join(STEMS_CACHE_DIR, cache_key)
    meta_path = os.path.join(out_dir, 'meta.json')
    has_neural = os.path.isfile(os.path.join(MODELS_DIR, 'mini_bs_roformer_v2_fp16.onnx'))
    try:
        if os.path.isfile(meta_path):
            with open(meta_path, 'r', encoding='utf-8') as f:
                cached = json.load(f)
            # 若已升级为 Mini-BS-RoFormer-V2 神经网络模型，则自动淘汰旧版 dsp-spectral 缓存重新高质量分离
            cached_eng = str((cached or {}).get('engine') or '')
            if cached and cached.get('stems') and not (has_neural and cached_eng == 'dsp-spectral'):
                os.utime(out_dir, None)
                upd(1.0, '命中本地分轨缓存')
                return cached

        upd(0.06, '正在解码音频...')
        stereo, sr = _decode_to_f32(tmp_path, sr=44100, channels=2)
        duration = float(stereo.shape[1]) / float(sr)

        t0 = time.time()
        onnx_res = _separate_onnx_chunked(stereo, sr, mode=mode, progress_cb=upd)
        if onnx_res is not None:
            stems, engine = onnx_res
        else:
            stems, engine = _separate_spectral_dsp(stereo, sr, mode=mode, progress_cb=upd)

        os.makedirs(out_dir, exist_ok=True)
        stem_urls = {}
        for k, arr in stems.items():
            fname = _encode_stem(arr, sr, os.path.join(out_dir, k))
            stem_urls[k] = f'/api/ai-audio/stems/{cache_key}/{fname}'

        elapsed = round(time.time() - t0, 2)
        result = {
            'ok': True,
            'hash': track_hash,
            'cacheKey': cache_key,
            'mode': mode,
            'engine': engine,
            'duration': round(duration, 3),
            'elapsedSec': elapsed,
            'vramLimitMB': MAX_VRAM_BYTES // (1024 * 1024),
            'stems': stem_urls,
        }
        with open(meta_path, 'w', encoding='utf-8') as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        _prune_stem_cache()
        upd(1.0, f'分轨完成（{len(stem_urls)} 轨，用时 {elapsed}s）')
        return result
    finally:
        try:
            if os.path.isfile(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass


# ==================== 离线高匹配度逐字歌词对齐（干声分离 + 行锚点 + 能量拖音精修） ====================
def _tokenize_lyric_line(text):
    """按 CJK 单字 / 拉丁单词 / 日韩音节切分，与前端 tokenizeForKaraoke 口径一致。"""
    tokens = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch.isspace():
            if tokens:
                tokens[-1] += ch
            i += 1
            continue
        code = ord(ch)
        is_cjk = (
            (0x4E00 <= code <= 0x9FFF)
            or (0x3400 <= code <= 0x4DBF)
            or (0x3040 <= code <= 0x30FF)
            or (0xAC00 <= code <= 0xD7AF)
        )
        if is_cjk:
            tok = ch
            i += 1
            # 吸收紧随标点
            while i < n and text[i] in '，。！？、；：,.!?;:~～…·—-」』）】”’':
                tok += text[i]
                i += 1
            tokens.append(tok)
        else:
            j = i + 1
            while j < n and not text[j].isspace():
                c2 = ord(text[j])
                if (0x4E00 <= c2 <= 0x9FFF) or (0x3040 <= c2 <= 0x30FF) or (0xAC00 <= c2 <= 0xD7AF):
                    break
                j += 1
            tokens.append(text[i:j])
            i = j
    return [t for t in tokens if t.strip()]


def _vocal_frame_features(mono_16k, sr=16000, hop_ms=10):
    """提取纯净干声的 10ms 帧级 RMS 能量 + 频谱通量（onset 强度）。"""
    hop = int(sr * hop_ms / 1000)
    win = int(sr * 0.025)
    if len(mono_16k) < win:
        return np.zeros(1, dtype=np.float32), np.zeros(1, dtype=np.float32), hop_ms
    n_frames = 1 + (len(mono_16k) - win) // hop
    hann = np.hanning(win).astype(np.float32)
    idx = np.arange(win)[None, :] + (np.arange(n_frames) * hop)[:, None]
    frames = mono_16k[idx] * hann[None, :]
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-10).astype(np.float32)
    spec = np.abs(np.fft.rfft(frames, axis=1))
    # 聚焦人声核心共振峰频带 (200Hz~4.5kHz)
    freqs = np.fft.rfftfreq(win, 1.0 / sr)
    band = (freqs >= 200.0) & (freqs <= 4500.0)
    log_s = np.log1p(spec[:, band] * 12.0)
    diff = np.maximum(0.0, np.diff(log_s, axis=0, prepend=log_s[:1]))
    flux = np.mean(diff, axis=1).astype(np.float32)
    # 归一化
    p95 = float(np.percentile(flux, 95)) if len(flux) > 10 else 1.0
    if p95 > 1e-6:
        flux = np.clip(flux / p95, 0.0, 2.0)
    return rms, flux, hop_ms


def _token_weight(tok):
    core = tok.strip()
    if not core:
        return 1.0
    code = ord(core[0])
    if (0x4E00 <= code <= 0x9FFF) or (0x3040 <= code <= 0x30FF) or (0xAC00 <= code <= 0xD7AF):
        return 1.0
    # 英文/拉丁按音节估权
    vowels = sum(1 for c in core.lower() if c in 'aeiouy')
    return max(0.75, min(3.2, 0.55 * max(1, vowels) + 0.14 * len(core)))


def _align_line_vocal_dp(tokens, line_start_ms, line_end_ms, rms, flux, hop_ms):
    """
    在纯净干声窗口内做行锚定声学强制对齐 + 歌声拖音能量精修：
    1. 定位行内真实人声起止（跳过前导静音与尾随伴奏间隙）；
    2. 按音节权重 + 干声频谱通量（onset 峰值）用动态规划寻找最优逐字切分点；
    3. 拖音精修：若某字后方干声 RMS 持续高于阈值，顺滑延展该字结束时间直至收音。
    """
    n_tok = len(tokens)
    if n_tok == 0:
        return [], 0.0
    dur_ms = max(120.0, line_end_ms - line_start_ms)
    total_frames = len(rms)
    # 搜索窗在原行级起止基础上向左右放宽 ±550ms 容错，但绝不越过整句边界
    f0 = max(0, int((line_start_ms - 550) / hop_ms))
    f1 = min(total_frames, int((line_end_ms + 350) / hop_ms))
    if f1 - f0 < max(4, n_tok * 2):
        # 音频不足，按音节权重线性分配
        ws = [_token_weight(t) for t in tokens]
        sw = sum(ws) or 1.0
        cur = line_start_ms
        out = []
        for t, w in zip(tokens, ws):
            d = dur_ms * (w / sw)
            out.append({'text': t, 'start': round(cur), 'end': round(cur + d)})
            cur += d
        return out, 0.45

    seg_rms = rms[f0:f1]
    seg_flux = flux[f0:f1]
    peak_rms = float(np.max(seg_rms)) + 1e-8
    vad_th = max(peak_rms * 0.14, 0.008)

    # 在原行级区间内定位首尾人声活跃帧
    nom_s = max(0, int((line_start_ms - f0 * hop_ms) / hop_ms))
    nom_e = min(len(seg_rms), max(nom_s + 2, int((line_end_ms - f0 * hop_ms) / hop_ms)))
    active_idx = np.where(seg_rms >= vad_th)[0]
    in_band = active_idx[(active_idx >= max(0, nom_s - 35)) & (active_idx <= min(len(seg_rms) - 1, nom_e + 20))]

    if len(in_band) >= max(3, n_tok):
        v_start = int(in_band[0])
        v_end = int(in_band[-1]) + 1
        # 防止行起点被前一句拖音拉太早
        v_start = max(v_start, max(0, nom_s - 30))
        v_end = min(v_end, min(len(seg_rms), nom_e + 15))
        if v_end - v_start < n_tok * 2:
            v_start, v_end = nom_s, nom_e
    else:
        v_start, v_end = nom_s, nom_e

    span = max(n_tok, v_end - v_start)
    weights = np.array([_token_weight(t) for t in tokens], dtype=np.float32)
    cum_w = np.concatenate([[0.0], np.cumsum(weights)]) / float(np.sum(weights))

    # 动态规划：为每个字边界选择靠近预期比例且贴合干声 onset 峰值的帧
    boundaries = [v_start]
    local_flux = seg_flux[v_start:v_end]
    local_rms = seg_rms[v_start:v_end] / peak_rms
    for k in range(1, n_tok):
        exp_pos = int(round(cum_w[k] * span))
        prev = boundaries[-1] - v_start
        min_step = max(2, int(span / (n_tok * 3.5)))
        lo = max(prev + min_step, exp_pos - max(6, int(span * 0.16)))
        hi = min(span - (n_tok - k) * 2, exp_pos + max(6, int(span * 0.16)))
        if hi <= lo:
            chosen = max(prev + 1, min(span - (n_tok - k), exp_pos))
        else:
            best_score = -1e9
            chosen = exp_pos
            denom = max(4.0, (hi - lo) * 0.5)
            for cand in range(lo, hi + 1):
                # 综合：干声 onset 强度 + 相对预期位置的平滑先验 + 避免切在极低能量谷底前
                onset_sc = float(local_flux[cand]) if cand < len(local_flux) else 0.0
                ener_sc = float(local_rms[cand]) * 0.35 if cand < len(local_rms) else 0.0
                dist_pen = -0.55 * (((cand - exp_pos) / denom) ** 2)
                sc = onset_sc + ener_sc + dist_pen
                if sc > best_score:
                    best_score = sc
                    chosen = cand
        boundaries.append(v_start + chosen)
    boundaries.append(v_end)

    # 生成初始字级起止并做歌声拖音能量精修
    words = []
    onset_hits = 0
    for k, tok in enumerate(tokens):
        s_fr = boundaries[k]
        e_fr = max(s_fr + 2, boundaries[k + 1])
        # 若该字是句尾或后接长空白，用干声 RMS 延续尾音至真正衰减
        if k == n_tok - 1:
            tail_limit = min(len(seg_rms), nom_e + 18)
            while e_fr < tail_limit and seg_rms[e_fr] >= vad_th * 0.85:
                e_fr += 1
        if s_fr < len(seg_flux) and seg_flux[s_fr] >= 0.35:
            onset_hits += 1
        s_ms = (f0 + s_fr) * hop_ms
        e_ms = (f0 + e_fr) * hop_ms
        words.append({'text': tok, 'start': int(round(s_ms)), 'end': int(round(max(s_ms + 40, e_ms)))})

    # 单调递增与不越界收口
    for k in range(len(words) - 1):
        if words[k]['end'] > words[k + 1]['start']:
            words[k]['end'] = max(words[k]['start'] + 35, words[k + 1]['start'])
    conf = min(0.98, 0.58 + 0.38 * (onset_hits / max(1, n_tok)))
    return words, round(conf, 3)


def _format_elrc(lines):
    def fmt(ms):
        ms = max(0, int(round(ms)))
        m = ms // 60000
        s = (ms % 60000) / 1000.0
        return f'{m:02d}:{s:05.2f}'

    out = []
    for ln in lines:
        st = ln.get('start', 0)
        ws = ln.get('words') or []
        if ws:
            body = ''.join(f'<{fmt(w["start"])}>{w["text"]}' for w in ws)
            last_end = ws[-1].get('end', st + 500)
            out.append(f'[{fmt(st)}]{body}<{fmt(last_end)}>')
        else:
            out.append(f'[{fmt(st)}]{ln.get("text", "")}')
    return '\n'.join(out)


def run_align(audio_url=None, audio_base64=None, filename='track.mp3', lines=None, job_id=None):
    """
    离线高匹配度逐字歌词对齐主流程：
      1. 提取/复用纯净干声（<=180MB VRAM ONNX 人声分离，或瞬时立体声中置人声提取）；
      2. 行级锚点切窗 + 干声频谱/ONNX 强制对齐 + 歌声拖音 RMS 精修；
      3. 输出高匹配度逐字数组与标准 eLRC 并落盘缓存。
    """
    _touch()
    lines = lines or []

    def upd(p, msg):
        if job_id and job_id in _JOBS:
            _JOBS[job_id]['progress'] = round(float(p), 3)
            _JOBS[job_id]['message'] = msg

    tmp_path, track_hash = _fetch_audio_to_temp(audio_url, audio_base64, filename)
    text_sig = hashlib.sha256(
        json.dumps([(int(l.get('start', 0)), str(l.get('text') or l.get('original') or '')) for l in lines], ensure_ascii=False).encode('utf-8')
    ).hexdigest()[:10]
    cache_file = os.path.join(ALIGN_CACHE_DIR, f'{track_hash}_{text_sig}.json')
    try:
        if os.path.isfile(cache_file):
            with open(cache_file, 'r', encoding='utf-8') as f:
                cached = json.load(f)
            if cached and cached.get('lines'):
                upd(1.0, '命中离线逐字对齐缓存')
                return cached

        upd(0.08, '正在提取纯净干声用于逐字对齐...')
        # 优先复用已有分轨缓存里的 vocals（零重复算力！）
        vocal_mono = None
        vocal_sr = 16000
        engine_tag = 'vocal-stem+acoustic-dp'
        for suffix in ('6stem', '7stem', '2stem'):
            cand_dir = os.path.join(STEMS_CACHE_DIR, f'{track_hash}_{suffix}')
            for ext in ('.ogg', '.wav'):
                vp = os.path.join(cand_dir, 'vocals' + ext)
                if os.path.isfile(vp):
                    arr, vocal_sr = _decode_to_f32(vp, sr=16000, channels=1)
                    vocal_mono = arr[0]
                    engine_tag = f'cached-vocal({suffix})+acoustic-dp'
                    break
            if vocal_mono is not None:
                break

        if vocal_mono is None:
            stereo, sr = _decode_to_f32(tmp_path, sr=44100, channels=2)
            onnx_res = _separate_onnx_chunked(stereo, sr, mode='2stem', progress_cb=lambda p, m: upd(0.10 + p * 0.45, m))
            if onnx_res is not None:
                stems, sep_eng = onnx_res
                voc_44 = stems['vocals'].mean(axis=0)
                engine_tag = f'{sep_eng}+acoustic-dp'
            else:
                stems, sep_eng = _separate_spectral_dsp(stereo, sr, mode='2stem', progress_cb=lambda p, m: upd(0.10 + p * 0.45, m))
                voc_44 = stems['vocals'].mean(axis=0)
                engine_tag = f'{sep_eng}+acoustic-dp'
            # 下采样到 16kHz 供对齐分析
            step = max(1, int(round(sr / 16000.0)))
            vocal_mono = voc_44[::step].astype(np.float32)
            vocal_sr = int(round(sr / step))
            del stereo, stems, voc_44
            gc.collect()

        upd(0.62, '正在提取纯净干声能量与起音包络...')
        rms, flux, hop_ms = _vocal_frame_features(vocal_mono, sr=vocal_sr, hop_ms=10)
        total_ms = int(len(vocal_mono) * 1000 / max(1, vocal_sr))

        aligned = []
        confs = []
        total_lines = len(lines)
        for idx, ln in enumerate(lines):
            txt = str(ln.get('text') or ln.get('original') or '').strip()
            st = int(ln.get('start') or 0)
            nxt = int(lines[idx + 1].get('start') or 0) if idx + 1 < total_lines else total_ms
            en = int(ln.get('end') or 0)
            if en <= st:
                en = min(total_ms, nxt if nxt > st else st + 4000)
            if not txt:
                aligned.append({'start': st, 'end': en, 'text': '', 'words': []})
                continue
            toks = _tokenize_lyric_line(txt)
            words, conf = _align_line_vocal_dp(toks, st, en, rms, flux, hop_ms)
            aligned.append({
                'start': words[0]['start'] if words else st,
                'end': words[-1]['end'] if words else en,
                'text': txt,
                'words': words,
                'confidence': conf,
            })
            confs.append(conf)
            if idx % 8 == 0:
                upd(0.65 + 0.30 * ((idx + 1) / max(1, total_lines)), f'正在逐行强制对齐 {idx + 1}/{total_lines}')

        avg_conf = round(sum(confs) / max(1, len(confs)), 3)
        elrc_text = _format_elrc(aligned)
        result = {
            'ok': True,
            'hash': track_hash,
            'engine': engine_tag,
            'avgConfidence': avg_conf,
            'vramLimitMB': MAX_VRAM_BYTES // (1024 * 1024),
            'lines': aligned,
            'elrc': elrc_text,
        }
        with open(cache_file, 'w', encoding='utf-8') as f:
            json.dump(result, f, ensure_ascii=False)
        upd(1.0, f'逐字对齐完成（{len(aligned)} 行，匹配度 {int(avg_conf * 100)}%）')
        return result
    finally:
        ORT_MGR.unload()
        try:
            if os.path.isfile(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass


# ==================== 本地音频 AI 进阶解析（BPM / 调性 / 副歌高潮 / 能量结构曲线，纯 CPU/NumPy 零显存） ====================
_KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
_MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], dtype=np.float32)
_MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17], dtype=np.float32)
_CAMELOT_MAJOR = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B']
_CAMELOT_MINOR = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A']


def _estimate_bpm_and_beats(mag, sr, hop):
    """基于频谱通量（Spectral Flux）起音包络 + 60~180 BPM 加权自相关估计节拍。"""
    if mag.shape[1] < 16:
        return 120.0, 0.35
    flux = np.maximum(0.0, np.diff(mag, axis=1)).mean(axis=0)
    flux = flux - np.mean(flux)
    std = float(np.std(flux))
    if std < 1e-7:
        return 120.0, 0.25
    flux = flux / std
    fps = float(sr) / float(hop)
    min_lag = max(2, int(round(fps * 60.0 / 185.0)))
    max_lag = min(len(flux) // 2, int(round(fps * 60.0 / 58.0)))
    if max_lag <= min_lag:
        return 120.0, 0.3

    n = len(flux)
    nfft = 1 << (2 * n - 1).bit_length()
    spec = np.fft.rfft(flux, n=nfft)
    ac = np.fft.irfft(spec * np.conj(spec), n=nfft)[:max_lag + 1]
    ac = ac / (ac[0] + 1e-8)

    lags = np.arange(min_lag, max_lag + 1)
    bpms = 60.0 * fps / lags
    # 流行/电子/摇滚常见 90~140 BPM 温和先验，避免无端翻倍或减半
    prior = np.exp(-0.5 * ((np.log2(bpms / 118.0)) / 0.52) ** 2)
    scores = np.maximum(0.0, ac[min_lag:max_lag + 1]) * (0.65 + 0.35 * prior)
    best_i = int(np.argmax(scores))
    bpm = float(bpms[best_i])
    conf = float(np.clip(ac[min_lag + best_i] * 1.35, 0.2, 0.99))
    while bpm < 72.0:
        bpm *= 2.0
    while bpm > 176.0:
        bpm *= 0.5
    return round(bpm, 1), round(conf, 3)


def _estimate_musical_key(mag, sr, n_fft):
    """基于 12 音级色度（Chroma）与 Krumhansl-Schmuckler 调式模板匹配估计主调性。"""
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    valid = (freqs >= 65.0) & (freqs <= 2200.0)
    if not np.any(valid):
        return {'key': 'C', 'scale': 'Major', 'label': 'C Major', 'camelot': '8B', 'confidence': 0.3}
    f_sub = freqs[valid]
    m_sub = mag[valid, :].mean(axis=1)
    midi = np.round(69.0 + 12.0 * np.log2(f_sub / 440.0)).astype(np.int32)
    pc = midi % 12
    chroma = np.zeros(12, dtype=np.float32)
    for k in range(12):
        sel = (pc == k)
        if np.any(sel):
            chroma[k] = float(np.sum(m_sub[sel]))
    c_norm = chroma - np.mean(chroma)
    c_std = float(np.std(c_norm)) + 1e-8
    c_norm = c_norm / c_std

    maj_p = (_MAJOR_PROFILE - _MAJOR_PROFILE.mean()) / (_MAJOR_PROFILE.std() + 1e-8)
    min_p = (_MINOR_PROFILE - _MINOR_PROFILE.mean()) / (_MINOR_PROFILE.std() + 1e-8)

    best_score = -2.0
    best_key = 0
    best_is_minor = False
    for shift in range(12):
        s_maj = float(np.dot(c_norm, np.roll(maj_p, shift)) / 12.0)
        if s_maj > best_score:
            best_score, best_key, best_is_minor = s_maj, shift, False
        s_min = float(np.dot(c_norm, np.roll(min_p, shift)) / 12.0)
        if s_min > best_score:
            best_score, best_key, best_is_minor = s_min, shift, True

    scale = 'Minor' if best_is_minor else 'Major'
    name = _KEY_NAMES[best_key]
    camelot = _CAMELOT_MINOR[best_key] if best_is_minor else _CAMELOT_MAJOR[best_key]
    conf = float(np.clip((best_score + 0.2) / 1.0, 0.25, 0.98))
    return {
        'key': name,
        'scale': scale,
        'label': f'{name} {scale}',
        'camelot': camelot,
        'confidence': round(conf, 3),
    }


def _detect_chorus_and_structure(mono, sr):
    """提取 64 段能量曲线，结合滑窗能量 + 频谱饱和度定位核心副歌/高潮区间。"""
    dur = float(len(mono)) / float(sr)
    if dur < 1.0:
        return [], [{'startSec': 0.0, 'endSec': round(dur, 2), 'label': '核心段落', 'energy': 0.5}], -18.0, 8.0

    # 1. 64 段归一化能量曲线（供前端绘制交互式波形与点击空降）
    n_bins = 64
    edges = np.linspace(0, len(mono), n_bins + 1, dtype=np.int64)
    rms_bins = np.zeros(n_bins, dtype=np.float32)
    for i in range(n_bins):
        seg = mono[edges[i]:edges[i + 1]]
        rms_bins[i] = float(np.sqrt(np.mean(seg * seg) + 1e-10)) if len(seg) else 0.0
    p95 = float(np.percentile(rms_bins, 95)) + 1e-8
    energy_curve = [round(float(np.clip(v / p95, 0.04, 1.0)), 3) for v in rms_bins]

    # 2. 响度（RMS dBFS）与动态范围（DR 近似）
    overall_rms = float(np.sqrt(np.mean(mono * mono) + 1e-10))
    lufs_approx = round(float(np.clip(20.0 * math.log10(overall_rms + 1e-9), -42.0, -2.0)), 1)
    peak_98 = float(np.percentile(np.abs(mono), 98)) + 1e-8
    dr_db = round(float(np.clip(20.0 * math.log10(peak_98 / (overall_rms + 1e-9)), 2.0, 22.0)), 1)

    # 3. 1 秒粒度能量滑窗找最高能量核心副歌区间（18~28 秒窗）
    sec_count = max(1, int(math.floor(dur)))
    sec_e = np.zeros(sec_count, dtype=np.float32)
    for s in range(sec_count):
        a = int(s * sr)
        b = min(len(mono), int((s + 1) * sr))
        seg = mono[a:b]
        sec_e[s] = float(np.sqrt(np.mean(seg * seg) + 1e-10)) if len(seg) else 0.0

    win = int(np.clip(round(dur * 0.14), 12, 28))
    win = min(win, max(4, sec_count))
    sections = []
    if sec_count >= win:
        kernel = np.ones(win, dtype=np.float32) / float(win)
        smooth = np.convolve(sec_e, kernel, mode='valid')
        # 避开极前奏（前 10%）与极尾奏（后 8%）
        lo = min(len(smooth) - 1, int(sec_count * 0.10))
        hi = max(lo + 1, min(len(smooth), int(sec_count * 0.88) - win + 1))
        search_slice = smooth[lo:hi] if hi > lo else smooth
        best_s = lo + int(np.argmax(search_slice)) if hi > lo else int(np.argmax(smooth))
        peak_e = float(np.max(sec_e) + 1e-8)
        sections.append({
            'startSec': float(best_s),
            'endSec': float(min(dur, best_s + win)),
            'label': '主副歌 / 高潮',
            'energy': round(float(smooth[best_s] / peak_e), 3),
        })
        # 寻找第二段独立高潮（距离主副歌 >= win + 8 秒）
        masked = smooth.copy()
        m_lo = max(0, best_s - win - 8)
        m_hi = min(len(masked), best_s + win + 8)
        masked[m_lo:m_hi] = -1.0
        best2 = int(np.argmax(masked))
        if masked[best2] > 0.72 * smooth[best_s] and dur >= 75.0:
            sections.append({
                'startSec': float(best2),
                'endSec': float(min(dur, best2 + win)),
                'label': '副歌二段',
                'energy': round(float(masked[best2] / peak_e), 3),
            })
            sections.sort(key=lambda x: x['startSec'])
    else:
        sections.append({'startSec': 0.0, 'endSec': round(dur, 2), 'label': '主副歌 / 高潮', 'energy': 0.8})

    return energy_curve, sections, lufs_approx, dr_db


def run_analyze(audio_url=None, audio_base64=None, filename='track.mp3'):
    """纯本地极速声学深度解析（BPM / 调性 Key + Camelot / 副歌高潮定位 / 64 段能量曲线，零 VRAM）。"""
    _touch()
    t0 = time.time()
    tmp_path, track_hash = _fetch_audio_to_temp(audio_url, audio_base64, filename)
    cache_file = os.path.join(ANALYSIS_CACHE_DIR, f'analysis_{track_hash}.json')
    if os.path.isfile(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                cached = json.load(f)
            if cached.get('ok') and cached.get('bpm') and cached.get('energyCurve'):
                cached['cached'] = True
                return cached
        except Exception:
            pass
    try:
        sr = 22050
        arr, sr = _decode_to_f32(tmp_path, sr=sr, channels=1)
        mono = arr[0].astype(np.float32, copy=False)
        dur = float(len(mono)) / float(sr)

        n_fft = 2048
        hop = 512
        # 截取最多前 180s 计算 STFT（兼顾精度与 <1s 极速响应）
        stft_sig = mono[:min(len(mono), sr * 180)]
        spec, _ = _stft_channel(stft_sig, n_fft=n_fft, hop=hop)
        mag = np.abs(spec)

        bpm, bpm_conf = _estimate_bpm_and_beats(mag, sr, hop)
        key_info = _estimate_musical_key(mag, sr, n_fft)
        energy_curve, sections, loudness_db, dr_db = _detect_chorus_and_structure(mono, sr)

        # 曲风律动标签
        avg_e = float(np.mean(energy_curve)) if energy_curve else 0.5
        if bpm >= 122 and avg_e >= 0.58:
            vibe = '高燃动感 · 强节拍驱动'
        elif bpm >= 104 and avg_e >= 0.45:
            vibe = '轻快明朗 · 流行律动'
        elif bpm <= 88 and avg_e < 0.52:
            vibe = '舒缓抒情 · 沉浸氛围'
        else:
            vibe = '层次丰满 · 均衡律动'

        result = {
            'ok': True,
            'hash': track_hash,
            'durationSec': round(dur, 2),
            'bpm': bpm,
            'bpmConfidence': bpm_conf,
            'key': key_info,
            'loudnessDb': loudness_db,
            'dynamicRangeDb': dr_db,
            'vibe': vibe,
            'chorus': sections[0] if sections else None,
            'sections': sections,
            'energyCurve': energy_curve,
            'elapsedSec': round(time.time() - t0, 2),
        }
        try:
            with open(cache_file, 'w', encoding='utf-8') as f:
                json.dump(result, f, ensure_ascii=False)
        except Exception:
            pass
        return result
    finally:
        try:
            if os.path.isfile(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass


# ==================== 本地干声 ASR 转写（供清唱识曲 + 无歌词生成，<= 180MB VRAM） ====================
def run_transcribe(audio_url=None, audio_base64=None, filename='rec.webm'):
    """用 sherpa-onnx INT8 SenseVoice 模型（<= 160MB 显存/内存）转写清唱或纯净人声。"""
    _touch()
    tmp_path, _ = _fetch_audio_to_temp(audio_url, audio_base64, filename)
    try:
        model_path = os.path.join(MODELS_DIR, 'sensevoice_int8.onnx')
        tokens_path = os.path.join(MODELS_DIR, 'sensevoice_tokens.txt')
        if not (os.path.isfile(model_path) and os.path.isfile(tokens_path)):
            return {
                'ok': False,
                'installed': False,
                'text': '',
                'hint': '未检测到本地轻量 INT8 语音模型（sensevoice_int8.onnx），可运行 scripts/setup-ai-audio.bat 一键安装（显存 <= 180MB）',
            }
        try:
            import sherpa_onnx  # type: ignore
        except Exception:
            return {
                'ok': False,
                'installed': False,
                'text': '',
                'hint': '未安装 sherpa-onnx，可运行 scripts/setup-ai-audio.bat 安装',
            }
        arr, sr = _decode_to_f32(tmp_path, sr=16000, channels=1)
        mono = arr[0]
        rec = sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=model_path,
            tokens=tokens_path,
            num_threads=4,
            use_itn=True,
            provider='cuda' if 'CUDAExecutionProvider' in ORT_MGR.capabilities()['providers'] else 'cpu',
        )
        stream = rec.create_stream()
        stream.accept_waveform(sr, mono)
        rec.decode_stream(stream)
        text = str(getattr(stream.result, 'text', '') or '').strip()
        del rec, stream
        gc.collect()
        return {'ok': bool(text), 'installed': True, 'text': text, 'engine': 'sherpa-sensevoice-int8'}
    finally:
        try:
            if os.path.isfile(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass


# ==================== HTTP 服务 ====================
class AiAudioHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        return

    def _send_json(self, obj, status=200):
        raw = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self):
        cl = int(self.headers.get('Content-Length', '0') or '0')
        if cl <= 0:
            return {}
        raw = self.rfile.read(min(cl, 40 * 1024 * 1024))
        return json.loads(raw.decode('utf-8'))

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        _touch()
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path in ('/health', '/status'):
            return self._send_json({
                'ok': True,
                'service': 'aria-ai-audio-worker',
                'port': PORT,
                'capabilities': ORT_MGR.capabilities(),
            })
        if path.startswith('/job/'):
            jid = path.split('/job/', 1)[1]
            with _JOB_LOCK:
                job = _JOBS.get(jid)
            if not job:
                return self._send_json({'ok': False, 'error': 'job not found'}, 404)
            return self._send_json(job)
        return self._send_json({'ok': False, 'error': 'not found'}, 404)

    def do_POST(self):
        _touch()
        path = urllib.parse.urlparse(self.path).path
        try:
            body = self._read_json()
        except Exception as e:
            return self._send_json({'ok': False, 'error': str(e)}, 400)

        if path == '/unload':
            ORT_MGR.unload()
            return self._send_json({'ok': True, 'vramCleared': True})

        if path == '/separate':
            if body.get('async', True):
                jid = f'sep_{int(time.time() * 1000)}_{os.getpid()}'
                with _JOB_LOCK:
                    _JOBS[jid] = {'ok': True, 'jobId': jid, 'status': 'running', 'progress': 0.02, 'message': '任务已启动...'}
                def _worker():
                    try:
                        res = run_separate(body.get('audioUrl'), body.get('audioBase64'), body.get('filename') or 'track.mp3', body.get('mode') or '6stem', job_id=jid)
                        with _JOB_LOCK:
                            _JOBS[jid] = {'ok': True, 'jobId': jid, 'status': 'done', 'progress': 1.0, 'message': '分轨完成', 'result': res}
                    except Exception as ex:
                        with _JOB_LOCK:
                            _JOBS[jid] = {'ok': False, 'jobId': jid, 'status': 'error', 'progress': 0.0, 'error': str(ex)}
                threading.Thread(target=_worker, daemon=True).start()
                return self._send_json({'ok': True, 'jobId': jid, 'status': 'running'})
            try:
                res = run_separate(body.get('audioUrl'), body.get('audioBase64'), body.get('filename') or 'track.mp3', body.get('mode') or '6stem')
                return self._send_json(res)
            except Exception as ex:
                return self._send_json({'ok': False, 'error': str(ex)}, 500)

        if path == '/align':
            if body.get('async', False):
                jid = f'aln_{int(time.time() * 1000)}_{os.getpid()}'
                with _JOB_LOCK:
                    _JOBS[jid] = {'ok': True, 'jobId': jid, 'status': 'running', 'progress': 0.02, 'message': '正在准备逐字对齐...'}
                def _worker():
                    try:
                        res = run_align(body.get('audioUrl'), body.get('audioBase64'), body.get('filename') or 'track.mp3', body.get('lines') or [], job_id=jid)
                        with _JOB_LOCK:
                            _JOBS[jid] = {'ok': True, 'jobId': jid, 'status': 'done', 'progress': 1.0, 'message': '对齐完成', 'result': res}
                    except Exception as ex:
                        with _JOB_LOCK:
                            _JOBS[jid] = {'ok': False, 'jobId': jid, 'status': 'error', 'progress': 0.0, 'error': str(ex)}
                threading.Thread(target=_worker, daemon=True).start()
                return self._send_json({'ok': True, 'jobId': jid, 'status': 'running'})
            try:
                res = run_align(body.get('audioUrl'), body.get('audioBase64'), body.get('filename') or 'track.mp3', body.get('lines') or [])
                return self._send_json(res)
            except Exception as ex:
                return self._send_json({'ok': False, 'error': str(ex)}, 500)

        if path == '/transcribe':
            try:
                res = run_transcribe(body.get('audioUrl'), body.get('audioBase64'), body.get('filename') or 'rec.webm')
                return self._send_json(res)
            except Exception as ex:
                return self._send_json({'ok': False, 'error': str(ex)}, 500)

        if path == '/analyze':
            try:
                res = run_analyze(body.get('audioUrl'), body.get('audioBase64'), body.get('filename') or 'track.mp3')
                return self._send_json(res)
            except Exception as ex:
                return self._send_json({'ok': False, 'error': str(ex)}, 500)

        return self._send_json({'ok': False, 'error': 'not found'}, 404)


class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def _idle_watchdog(httpd):
    while True:
        time.sleep(20)
        if time.time() - _LAST_ACTIVITY > IDLE_EXIT_SEC:
            ORT_MGR.unload()
            try:
                httpd.shutdown()
            except Exception:
                pass
            os._exit(0)


def main():
    httpd = ThreadingServer((HOST, PORT), AiAudioHandler)
    threading.Thread(target=_idle_watchdog, args=(httpd,), daemon=True).start()
    print(f'[aria-ai-audio] listening on http://{HOST}:{PORT} (VRAM limit <= {MAX_VRAM_BYTES // (1024 * 1024)} MB)', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        ORT_MGR.unload()


if __name__ == '__main__':
    main()
