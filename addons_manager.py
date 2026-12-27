#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
addons_manager.py — Aria 纯标准库按需扩展与 AI 模型下载管理器

零第三方依赖（兼容 PyInstaller server.exe），统一管理：
  1. kuromoji-dict   — 日文歌词分词词典（17 MB，支持播日文歌静默后台下载 + Intl.Segmenter 无感兜底）
  2. ffmpeg-audio    — 听歌识曲与 AI 分轨音频解码引擎（FFmpeg）
  3. fonts-extra     — 扩展字体合集（AriaFonts-Extra.zip）
  4. ai-roformer-v2  — AI 人声/伴奏分离模型（Mini-BS-RoFormer V2 FP16 ONNX）
  5. vosk-cn         — 离线中文语音转写模型（Vosk Small CN 0.22）

特性：
  - GitHub Releases 多国内镜像（ghfast.top → gh-proxy.com → GitHub 直链）+ HuggingFace（hf-mirror.com → huggingface.co）自动回退
  - HTTP Range 断点续传（cache/addons/_tmp/<id>.part）
  - 可选 SHA-256 完整性校验（自动读取同级 addons_manifest.json 覆盖 URL/sha256/sizeBytes）
  - 临时目录解压 + 原子落盘（断网/强退不留损坏文件）
"""

import hashlib
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from contextlib import contextmanager

if getattr(sys, 'frozen', False):
    PROJECT_ROOT = os.path.dirname(os.path.abspath(sys.executable))
    if PROJECT_ROOT.lower().endswith(os.sep + os.path.join('runtime', 'server')):
        PROJECT_ROOT = os.path.dirname(os.path.dirname(PROJECT_ROOT))
else:
    PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))

CACHE_DIR = os.path.join(PROJECT_ROOT, 'cache')
ADDONS_ROOT = os.path.join(CACHE_DIR, 'addons')
ADDONS_TMP = os.path.join(ADDONS_ROOT, '_tmp')
MODELS_DIR = os.path.join(CACHE_DIR, 'models')
VOSK_MODELS_DIR = os.path.join(PROJECT_ROOT, 'models')

GH_REPO = os.environ.get('ARIA_RELEASE_REPO', 'zsjsll114/Aria').strip() or 'zsjsll114/Aria'
GH_TAG = os.environ.get('ARIA_RELEASE_TAG', 'latest').strip() or 'latest'
HF_MODELS_REPO = os.environ.get('ARIA_HF_MODELS_REPO', 'zsjsll114/Aria-Models').strip() or 'zsjsll114/Aria-Models'


def _gh_release_urls(filename: str) -> list[str]:
    if GH_TAG == 'latest':
        raw = f'https://github.com/{GH_REPO}/releases/latest/download/{filename}'
    else:
        raw = f'https://github.com/{GH_REPO}/releases/download/{GH_TAG}/{filename}'
    return [
        f'https://ghfast.top/{raw}',
        f'https://gh-proxy.com/{raw}',
        raw,
    ]


def _hf_urls(repo: str, rel_path: str) -> list[str]:
    return [
        f'https://hf-mirror.com/{repo}/resolve/main/{rel_path}',
        f'https://huggingface.co/{repo}/resolve/main/{rel_path}',
    ]


DEFAULT_ADDONS = [
    {
        'id': 'kuromoji-dict',
        'name': '日文歌词分词词典',
        'nameEn': 'Japanese Lyric Tokenizer (kuromoji)',
        'desc': '提升日文逐字歌词与动效分词精准度（未装时自动用系统分词兜底）',
        'descEn': 'High-accuracy Japanese lyric segmentation (falls back to Intl.Segmenter when absent).',
        'category': 'core',
        'defaultSelect': True,
        'releaseAsset': 'aria-addon-kuromoji-dict.zip',
        'sizeBytes': 17300000,
        'sha256': '',
        'targetRel': os.path.join('cache', 'addons', 'kuromoji', 'dict'),
        'checkRel': os.path.join('cache', 'addons', 'kuromoji', 'dict', 'base.dat.gz'),
        'bundledCheckRel': os.path.join('web', 'src', 'vendor', 'kuromoji', 'dict', 'base.dat.gz'),
        'extractMode': 'flatten_files',
        'urls': _gh_release_urls('aria-addon-kuromoji-dict.zip'),
    },
    {
        'id': 'ffmpeg-audio',
        'name': '听歌识曲与音频解码引擎 (FFmpeg)',
        'nameEn': 'Audio Decoder & Song Recognition (FFmpeg)',
        'desc': '听歌识曲与本地音轨分离所需的音频转码工具',
        'descEn': 'Required for song recognition and local stem separation decoding.',
        'category': 'core',
        'defaultSelect': True,
        'releaseAsset': 'aria-addon-ffmpeg-win64.zip',
        'sizeBytes': 22200000,
        'sha256': '',
        'targetRel': os.path.join('cache', 'addons', 'ffmpeg'),
        'checkRel': os.path.join('cache', 'addons', 'ffmpeg', 'ffmpeg.exe'),
        'bundledCheckRel': os.path.join('node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
        'extractMode': 'flatten_files',
        'urls': _gh_release_urls('aria-addon-ffmpeg-win64.zip'),
    },
    {
        'id': 'ai-roformer-v2',
        'name': 'AI 人声与伴奏分离模型 (RoFormer V2)',
        'nameEn': 'AI Vocal Separation Model (Mini-BS-RoFormer V2)',
        'desc': '预转换 FP16 ONNX 轻量模型（<=200MB 显存），支持人声提取、伴奏消音与离线逐字对齐',
        'descEn': 'Pre-converted FP16 ONNX model (<=200MB VRAM) for vocal/instrumental separation.',
        'category': 'ai',
        'defaultSelect': False,
        'releaseAsset': 'aria-addon-roformer-v2-fp16.zip',
        'sizeBytes': 88000000,
        'sha256': '',
        'targetRel': os.path.join('cache', 'models'),
        'checkRel': os.path.join('cache', 'models', 'mini_bs_roformer_v2_fp16.onnx'),
        'bundledCheckRel': '',
        'extractMode': 'flatten_files',
        'urls': _hf_urls(HF_MODELS_REPO, 'aria-addon-roformer-v2-fp16.zip') + _gh_release_urls('aria-addon-roformer-v2-fp16.zip'),
    },
    {
        'id': 'fonts-extra',
        'name': '扩展字体合集',
        'nameEn': 'Extended Font Pack',
        'desc': '额外的中/英/日艺术字体包，安装后自动出现在设置 → 歌词与字体列表',
        'descEn': 'Additional CJK & editorial fonts, automatically listed in Lyrics & Fonts.',
        'category': 'optional',
        'defaultSelect': False,
        'releaseAsset': 'AriaFonts-Extra.zip',
        'sizeBytes': 62150000,
        'sha256': '',
        'targetRel': os.path.join('cache', 'addons', 'fonts'),
        'checkRel': os.path.join('cache', 'addons', 'fonts', '.installed'),
        'bundledCheckRel': '',
        'extractMode': 'flatten_fonts',
        'urls': _gh_release_urls('AriaFonts-Extra.zip'),
    },
    {
        'id': 'vosk-cn',
        'name': '离线中文语音识别模型 (Vosk)',
        'nameEn': 'Offline Chinese Speech Model (Vosk CN)',
        'desc': '无网络或 Shazam 未命中时，通过歌词语音转写兜底识曲',
        'descEn': 'Offline Chinese speech-to-lyric fallback for song recognition.',
        'category': 'ai',
        'defaultSelect': False,
        'releaseAsset': 'vosk-model-small-cn-0.22.zip',
        'sizeBytes': 44000000,
        'sha256': '',
        'targetRel': os.path.join('models'),
        'checkRel': os.path.join('models', 'vosk-model-small-cn-0.22', 'conf', 'model.conf'),
        'bundledCheckRel': '',
        'extractMode': 'preserve_tree',
        'urls': _hf_urls(HF_MODELS_REPO, 'vosk-model-small-cn-0.22.zip')
        + _gh_release_urls('vosk-model-small-cn-0.22.zip')
        + ['https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip'],
    },
]

_LOCK = threading.Lock()
_IDLE = threading.Condition(_LOCK)
_BUSY = set()  # 持有同名 .part 的工作线程，取消后仍须等它关闭文件
_DISCARD_PART = set()  # 卸载时文件可能仍在使用（Windows）
_STATES = {}  # id -> { status, progress, downloaded, total, speedBps, error, mirror }
_CANCEL_FLAGS = {}  # id -> threading.Event
_AUTO_TRIGGERED = set()


def _load_manifest_overrides() -> dict:
    """读取项目同级或 cache/addons/addons_manifest.json（构建或远程更新写入的精确 sha256/sizeBytes/urls）。"""
    out = {}
    for cand in (
        os.path.join(PROJECT_ROOT, 'addons_manifest.json'),
        os.path.join(ADDONS_ROOT, 'addons_manifest.json'),
    ):
        if os.path.isfile(cand):
            try:
                with open(cand, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                items = data.get('addons', data) if isinstance(data, dict) else data
                if isinstance(items, list):
                    for it in items:
                        if isinstance(it, dict) and it.get('id'):
                            out[str(it['id'])] = it
            except Exception:
                pass
    return out


def _get_specs() -> list[dict]:
    overrides = _load_manifest_overrides()
    specs = []
    for base in DEFAULT_ADDONS:
        spec = dict(base)
        ov = overrides.get(spec['id'])
        if ov:
            for k in ('sizeBytes', 'sha256', 'urls', 'releaseAsset', 'name', 'nameEn', 'desc', 'descEn'):
                if k in ov and ov[k]:
                    spec[k] = ov[k]
        specs.append(spec)
    return specs


def _find_spec(addon_id: str):
    for s in _get_specs():
        if s['id'] == addon_id:
            return s
    return None


def _abs(rel: str) -> str:
    return os.path.join(PROJECT_ROOT, rel) if rel else ''


def _is_installed(spec: dict) -> tuple[bool, bool]:
    """返回 (installed, bundled)"""
    chk = _abs(spec.get('checkRel', ''))
    if chk and os.path.isfile(chk):
        return True, False
    # 兼容字体目录非空
    if spec['id'] == 'fonts-extra':
        fdir = _abs(spec['targetRel'])
        if os.path.isdir(fdir) and any(
            fn.lower().endswith(('.ttf', '.otf', '.woff2', '.woff')) for fn in os.listdir(fdir)
        ):
            return True, False
    bchk = _abs(spec.get('bundledCheckRel', ''))
    if bchk and os.path.isfile(bchk):
        return True, True
    return False, False


def _dir_bytes(path: str) -> int:
    if not path or not os.path.exists(path):
        return 0
    if os.path.isfile(path):
        try:
            return os.path.getsize(path)
        except OSError:
            return 0
    tot = 0
    for r, _, fs in os.walk(path):
        for fn in fs:
            try:
                tot += os.path.getsize(os.path.join(r, fn))
            except OSError:
                pass
    return tot


def list_addons() -> dict:
    specs = _get_specs()
    items = []
    for s in specs:
        aid = s['id']
        with _LOCK:
            installed, bundled = _is_installed(s)
            rt = dict(_STATES.get(aid, {}))
        status = rt.get('status') or ('installed' if installed else 'not_installed')
        if status == 'installed' and not installed:
            status = 'not_installed'
        elif installed and status not in ('downloading', 'extracting'):
            status = 'installed'
        disk_sz = 0
        if installed and not bundled:
            if aid == 'ai-roformer-v2':
                disk_sz = _dir_bytes(_abs(s['checkRel']))
            elif aid == 'vosk-cn':
                disk_sz = _dir_bytes(os.path.join(VOSK_MODELS_DIR, 'vosk-model-small-cn-0.22'))
            else:
                disk_sz = _dir_bytes(_abs(s['targetRel']))
        items.append({
            'id': aid,
            'name': s['name'],
            'nameEn': s['nameEn'],
            'desc': s['desc'],
            'descEn': s['descEn'],
            'category': s['category'],
            'defaultSelect': bool(s.get('defaultSelect')),
            'releaseAsset': s.get('releaseAsset', ''),
            'sizeBytes': int(s.get('sizeBytes') or 0),
            'diskBytes': disk_sz,
            'installed': installed,
            'bundled': bundled,
            'removable': bool(installed and not bundled),
            'status': status,
            'progress': float(rt.get('progress', 1.0 if installed else 0.0)),
            'downloaded': int(rt.get('downloaded', 0)),
            'total': int(rt.get('total', s.get('sizeBytes') or 0)),
            'speedBps': int(rt.get('speedBps', 0)),
            'error': str(rt.get('error', '')),
            'mirror': str(rt.get('mirror', '')),
        })
    return {'ok': True, 'repo': GH_REPO, 'hfRepo': HF_MODELS_REPO, 'addons': items}


class _Cancelled(Exception):
    pass


def _check_cancel(cancel_ev):
    if cancel_ev.is_set():
        raise _Cancelled


def _set_state(aid: str, cancel_ev: threading.Event, **kw):
    with _LOCK:
        if _CANCEL_FLAGS.get(aid) is cancel_ev and not cancel_ev.is_set():
            _STATES[aid].update(kw)


@contextmanager
def _safe_extract_zip(zip_path: str, target_dir: str, mode: str, cancel_ev: threading.Event):
    parent = os.path.dirname(target_dir)
    os.makedirs(parent, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent, prefix='.__staging__') as stage_dir:
        with zipfile.ZipFile(zip_path, 'r') as zf:
            for info in zf.infolist():
                _check_cancel(cancel_ev)
                if info.is_dir():
                    continue
                norm = info.filename.replace('\\', '/').lstrip('/')
                if '..' in norm.split('/'):
                    continue
                base = os.path.basename(norm)
                if not base:
                    continue
                if mode == 'flatten_fonts':
                    if not base.lower().endswith(('.ttf', '.otf', '.woff2', '.woff')):
                        continue
                    dst = os.path.join(stage_dir, base)
                elif mode == 'flatten_files':
                    dst = os.path.join(stage_dir, base)
                else:
                    dst = os.path.join(stage_dir, *norm.split('/'))
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                with zf.open(info, 'r') as src, open(dst, 'wb') as out:
                    while True:
                        _check_cancel(cancel_ev)
                        chunk = src.read(256 * 1024)
                        if not chunk:
                            break
                        out.write(chunk)
        if mode == 'flatten_fonts':
            with open(os.path.join(stage_dir, '.installed'), 'w', encoding='utf-8') as f:
                f.write('ok\n')
        yield stage_dir


def _commit_staged(stage_dir, target_dir):
    # 逐文件合并，保留共用目录中的其他模型。
    for r, _, fs in os.walk(stage_dir):
        rel_r = os.path.relpath(r, stage_dir)
        dest_r = target_dir if rel_r == '.' else os.path.join(target_dir, rel_r)
        os.makedirs(dest_r, exist_ok=True)
        for fn in fs:
            os.replace(os.path.join(r, fn), os.path.join(dest_r, fn))


def _discard_part(aid):
    try:
        os.remove(os.path.join(ADDONS_TMP, f'{aid}.part'))
    except FileNotFoundError:
        pass
    _DISCARD_PART.discard(aid)


def _download_worker(spec: dict, cancel_ev: threading.Event):
    aid = spec['id']
    with _IDLE:
        _IDLE.wait_for(lambda: aid not in _BUSY or cancel_ev.is_set())
        if _CANCEL_FLAGS.get(aid) is not cancel_ev:
            return
        _BUSY.add(aid)
    try:
        with _LOCK:
            _check_cancel(cancel_ev)
            if aid in _DISCARD_PART:
                _discard_part(aid)
        _run_install(spec, cancel_ev)
    except _Cancelled:
        pass  # cancel_install / remove_addon 已发布最终状态
    except Exception as exc:
        _set_state(aid, cancel_ev, status='error', speedBps=0, error=str(exc))
    finally:
        with _IDLE:
            if aid in _DISCARD_PART:
                try:
                    _discard_part(aid)
                except OSError:
                    pass  # 下次安装前必须重试，不能续传已卸载的包
            if _CANCEL_FLAGS.get(aid) is cancel_ev:
                _CANCEL_FLAGS.pop(aid)
            _BUSY.remove(aid)
            _IDLE.notify_all()


def _run_install(spec, cancel_ev):
    aid = spec['id']
    os.makedirs(ADDONS_TMP, exist_ok=True)
    part_path = os.path.join(ADDONS_TMP, f'{aid}.part')
    urls = list(spec.get('urls') or [])
    expected_sha = str(spec.get('sha256') or '').strip().lower()
    last_err = '没有可用的下载源'

    downloaded_ok = False
    for url in urls:
        _check_cancel(cancel_ev)
        mirror_host = urllib.parse.urlparse(url).netloc or url
        _set_state(aid, cancel_ev, status='downloading', mirror=mirror_host, error='')
        for attempt in range(3):
            _check_cancel(cancel_ev)
            cur = os.path.getsize(part_path) if os.path.isfile(part_path) else 0
            hdrs = {'User-Agent': 'AriaMusicPlayer/3.1'}
            if cur > 0:
                hdrs['Range'] = f'bytes={cur}-'
            try:
                req = urllib.request.Request(url, headers=hdrs)
                with urllib.request.urlopen(req, timeout=30) as resp:
                    _check_cancel(cancel_ev)
                    cr = resp.headers.get('Content-Range', '')
                    cl = int(resp.headers.get('Content-Length') or 0)
                    if cur > 0 and resp.status == 206 and '/' in cr:
                        total = int(cr.split('/')[-1])
                        mode = 'ab'
                    else:
                        total = cl or int(spec.get('sizeBytes') or 0)
                        cur = 0
                        mode = 'wb'
                    t_last = time.monotonic()
                    b_last = cur
                    with open(part_path, mode) as out:
                        while True:
                            _check_cancel(cancel_ev)
                            chunk = resp.read(256 * 1024)
                            if not chunk:
                                break
                            out.write(chunk)
                            cur += len(chunk)
                            now = time.monotonic()
                            if now - t_last >= 0.25:
                                spd = int((cur - b_last) / max(0.05, now - t_last))
                                prog = min(0.95, cur / total) if total > 0 else 0.5
                                _set_state(aid, cancel_ev, progress=prog, downloaded=cur, total=total, speedBps=spd)
                                t_last = now
                                b_last = cur
                    if total == 0 or cur >= total:
                        downloaded_ok = True
                        break
            except _Cancelled:
                raise
            except urllib.error.HTTPError as he:
                # 校验或解压时取消会留下已下载完整的压缩包。
                if he.code == 416 and cur and he.headers and he.headers.get('Content-Range') == f'bytes */{cur}':
                    downloaded_ok = True
                    break
                last_err = f'{mirror_host}: HTTP {he.code}'
                if he.code in (404, 403, 410):
                    break  # 此镜像无文件，立即切下一个镜像
                cancel_ev.wait(0.8)
            except Exception as exc:
                last_err = f'{mirror_host}: {exc}'
                cancel_ev.wait(0.8)
        if downloaded_ok:
            break

    _check_cancel(cancel_ev)
    if not downloaded_ok:
        _set_state(aid, cancel_ev, status='error', speedBps=0, error=f'所有镜像下载失败（{last_err}）')
        return

    # SHA-256 校验（manifest 写了 sha256 时强校验）
    _set_state(aid, cancel_ev, status='extracting', progress=0.96, speedBps=0)
    if expected_sha:
        h = hashlib.sha256()
        with open(part_path, 'rb') as f:
            for blk in iter(lambda: f.read(1024 * 1024), b''):
                _check_cancel(cancel_ev)
                h.update(blk)
                _check_cancel(cancel_ev)
        got = h.hexdigest().lower()
        if got != expected_sha:
            with _LOCK:
                _check_cancel(cancel_ev)
                try:
                    os.remove(part_path)
                except OSError:
                    pass
            _set_state(aid, cancel_ev, status='error', progress=0.0, error=f'SHA-256 校验不匹配（期望 {expected_sha[:12]}，实际 {got[:12]}）')
            return

    _check_cancel(cancel_ev)
    target_dir = _abs(spec['targetRel'])
    mode = spec.get('extractMode', 'flatten_files')
    with _safe_extract_zip(part_path, target_dir, mode, cancel_ev) as stage_dir:
        # 最后一次取消检查与整个提交共用锁。提交开始后，卸载必须等到发布完成。
        with _LOCK:
            _check_cancel(cancel_ev)
            if _CANCEL_FLAGS.get(aid) is not cancel_ev:
                return
            _commit_staged(stage_dir, target_dir)
            try:
                os.remove(part_path)
            except OSError:
                pass
            _STATES[aid].update(status='installed', progress=1.0, speedBps=0, error='')
            _CANCEL_FLAGS.pop(aid)


def start_install(addon_id: str) -> dict:
    spec = _find_spec(addon_id)
    if not spec:
        return {'ok': False, 'err': f'未知扩展包: {addon_id}'}
    with _LOCK:
        installed, _ = _is_installed(spec)
        if installed:
            return {'ok': True, 'status': 'installed'}
        cur = _STATES.get(addon_id, {})
        if cur.get('status') in ('downloading', 'extracting'):
            return {'ok': True, 'status': cur['status']}
        ev = threading.Event()
        _CANCEL_FLAGS[addon_id] = ev
        _STATES[addon_id] = {
            'status': 'downloading',
            'progress': 0.0,
            'downloaded': 0,
            'total': int(spec.get('sizeBytes') or 0),
            'speedBps': 0,
            'error': '',
            'mirror': '',
        }
    t = threading.Thread(target=_download_worker, args=(spec, ev), daemon=True, name=f'addon-{addon_id}')
    t.start()
    return {'ok': True, 'status': 'downloading'}


def trigger_auto_install_once(addon_id: str):
    """供 server.py 在缺失可选静态资源（如 kuromoji 词典）时后台静默触发一次，不阻塞请求。"""
    with _LOCK:
        if addon_id in _AUTO_TRIGGERED:
            return
        _AUTO_TRIGGERED.add(addon_id)
    start_install(addon_id)


def _cancel_locked(addon_id):
    ev = _CANCEL_FLAGS.pop(addon_id, None)
    if ev:
        ev.set()
        _STATES[addon_id].update(status='not_installed', progress=0.0, speedBps=0, error='已取消下载')
        _IDLE.notify_all()


def cancel_install(addon_id: str) -> dict:
    with _LOCK:
        _cancel_locked(addon_id)
    return {'ok': True}


def remove_addon(addon_id: str) -> dict:
    spec = _find_spec(addon_id)
    if not spec:
        return {'ok': False, 'err': f'未知扩展包: {addon_id}'}
    with _LOCK:
        _, bundled = _is_installed(spec)
        if bundled:
            return {'ok': False, 'err': '内置组件无需卸载'}
        _cancel_locked(addon_id)
        try:
            if addon_id in _BUSY:
                _DISCARD_PART.add(addon_id)
            else:
                _discard_part(addon_id)
            if addon_id == 'ai-roformer-v2':
                for fn in ('mini_bs_roformer_v2_fp16.onnx', 'mini_bs_roformer_v2.json'):
                    fp = os.path.join(MODELS_DIR, fn)
                    if os.path.isfile(fp):
                        os.remove(fp)
            elif addon_id == 'vosk-cn':
                vp = os.path.join(VOSK_MODELS_DIR, 'vosk-model-small-cn-0.22')
                if os.path.isdir(vp):
                    shutil.rmtree(vp)
            else:
                tdir = _abs(spec['targetRel'])
                if os.path.isdir(tdir):
                    shutil.rmtree(tdir)
            _STATES[addon_id] = dict(status='not_installed', progress=0.0, downloaded=0, speedBps=0, error='')
            return {'ok': True}
        except Exception as exc:
            return {'ok': False, 'err': str(exc)}


def resolve_kuromoji_dict_file(filename: str):
    """先查 web/src/vendor/kuromoji/dict，再查 cache/addons/kuromoji/dict。"""
    base = os.path.basename(filename)
    if not base or '/' in filename or '\\' in filename or '..' in filename:
        return None
    for d in (
        os.path.join(PROJECT_ROOT, 'web', 'src', 'vendor', 'kuromoji', 'dict'),
        os.path.join(ADDONS_ROOT, 'kuromoji', 'dict'),
    ):
        p = os.path.join(d, base)
        if os.path.isfile(p):
            return p
    return None


def resolve_addon_font_file(filename: str):
    base = os.path.basename(filename)
    if not base or '..' in filename:
        return None
    p = os.path.join(ADDONS_ROOT, 'fonts', base)
    return p if os.path.isfile(p) else None


def resolve_ffmpeg_bin():
    for c in (
        os.environ.get('ARIA_FFMPEG', ''),
        os.path.join(ADDONS_ROOT, 'ffmpeg', 'ffmpeg.exe'),
        os.path.join(PROJECT_ROOT, 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
        os.path.join(PROJECT_ROOT, 'runtime', 'ffmpeg.exe'),
    ):
        if c and os.path.isfile(c):
            return c
    return None


def handle_http(handler, method: str, data=None):
    path = handler.path.partition('?')[0]
    if method == 'GET' and path in ('/api/addons/list', '/api/addons/status'):
        handler._send_json_response(list_addons())
        return
    if method == 'POST':
        body = data if isinstance(data, dict) else {}
        if path == '/api/addons/install':
            ids = body.get('ids')
            if isinstance(ids, list):
                res = {str(i): start_install(str(i)) for i in ids if i}
                handler._send_json_response({'ok': True, 'results': res})
                return
            handler._send_json_response(start_install(str(body.get('id') or '')))
            return
        if path == '/api/addons/cancel':
            handler._send_json_response(cancel_install(str(body.get('id') or '')))
            return
        if path == '/api/addons/remove':
            handler._send_json_response(remove_addon(str(body.get('id') or '')))
            return
    handler._send_json_response({'ok': False, 'err': 'Unknown addons endpoint'}, status_code=404)
