#!/usr/bin/env python3
"""
歌词播放器本地服务器（含 CORS 代理功能）
- 静态文件服务：同 python -m http.server
- 代理端点：/proxy?url=<目标URL>  →  获取外部资源并附加 CORS 头
  用于解决 AMLL TTML DB 等外部 API 不支持跨域的问题
"""
import base64
import functools
import io
import math
import http.client
import http.server
import re
import secrets
import subprocess
from contextlib import contextmanager, suppress
import socketserver
import socket
import urllib.request
import urllib.parse
import urllib.error
import os
import sys
import addons_manager

# 让 print 日志在重定向到文件时也实时落盘，方便排查识曲各阶段
# 无控制台打包（--noconsole）下 sys.stdout 为 None，重定向到日志文件防止 print 崩溃
try:
    if sys.stdout is None:
        _ROOT_FOR_LOG = (os.path.dirname(sys.executable)
                         if getattr(sys, 'frozen', False)
                         else os.path.dirname(os.path.abspath(__file__)))
        sys.stdout = open(os.path.join(_ROOT_FOR_LOG, 'server_console.log'),
                          'a', encoding='utf-8', buffering=1)
    else:
        sys.stdout.reconfigure(line_buffering=True)
    if sys.stderr is None:
        sys.stderr = sys.stdout
    else:
        sys.stderr.reconfigure(line_buffering=True)
except Exception:
    pass

PORT = int(os.environ.get('ARIA_PORT', '8001') or '8001')

# ★ 版本号唯一来源（single source of truth）。
#   package.json / src-tauri/tauri.conf.json / src-tauri/Cargo.toml 的版本号
#   都由 scripts/sync_version.py 从这里同步出去，CI 用 --check 门禁防漂移。
#   改版本只许改这一行，别去动那三处。
SERVER_VERSION = '3.2.0'

# ★ 监听地址：默认只绑本机回环（127.0.0.1）。
#   历史行为是绑 ""（等价 0.0.0.0 全接口），意味着同网段任何设备都能直接访问
#   /proxy（通用代理，可当跳板）、/api/selfhost/*（携带登录态）、
#   /api/local-music/list、/api/config/load —— 属于把整面 API 白白暴露给局域网。
#   需要手机/平板等其它设备连本机听歌时，显式加 --lan 才绑 0.0.0.0。
#   注意：绑回环后应用内一律走 127.0.0.1 访问（避免 localhost 先解析到 ::1 的
#   IPv6 回退延迟）；--lan 模式下 /api/shutdown 仍只接受回环来源。
LAN_MODE = '--lan' in sys.argv[1:]
BIND_HOST = '0.0.0.0' if LAN_MODE else '127.0.0.1'


def _lan_ip_hint():
    """探测本机主网段 IPv4，供 --lan 模式提示手机该访问哪个地址。
    用 UDP connect 定位出口网卡地址——不会真的发包，纯标准库。"""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(('10.255.255.255', 1))
            return s.getsockname()[0]
        finally:
            s.close()
    except Exception:
        return ''


# 单文件与 runtime/server/server.exe 两种布局共用应用根目录。
_PROJECT_DIR = addons_manager.PROJECT_ROOT

# 静态文件根指向 web/（桌面壳的两个窗口都直接加载本服务，浏览器与桌面版因此是同一份代码；
# Tauri 自身的 frontendDist 只是 dist-stub 占位，不嵌前端）。
# 项目根保留的历史 index.html/src 副本不再被本地服务器服务。
# ★ 多候选回退：新建/解压后的目录结构各异（web 可能被放到 server.exe 同级/上级/dist 内），
#   只要候选里存在 index.html 就用它；全都没有时至少让服务器能启动并在日志里明示问题，
#   避免"服务在跑但 404"(摸不着头脑)。
def _resolve_web_dir():
    _candidates = [
        os.path.join(_PROJECT_DIR, 'web'),
        os.path.join(_PROJECT_DIR, 'dist', 'app', 'web'),
        os.path.join(os.path.dirname(_PROJECT_DIR), 'web'),
    ]
    for _c in _candidates:
        if os.path.isfile(os.path.join(_c, 'index.html')):
            return _c
    return _candidates[0]

WEB_DIR = _resolve_web_dir()
DIRECTORY = WEB_DIR


import local_music_server
import qq_resolver
import qq_qrc
import agg_resolver
import selfhost_service
import extra_sources
import mods_manager
import remote_bus
import room_bus
import port_utils
import json
import threading
import time
import atexit
import hashlib
from collections import OrderedDict

# ==================== 音频缓存写入互斥 ====================
# 同一首歌的 .tmp 缓存同一时刻只允许一个线程写。
# 此前播放流(Range请求)与高潮解析fetch(无Range)并发到达时，两个线程都
# open(tmp,'wb')：后到者截断先到者的半成品、交错写入后 os.replace 把损坏
# 文件提升为正式缓存 —— 之后播放/解码一直失败("下载完了却说本地解析失败")。
from backend.http.validation import (
    _CONTROL,
    _DEVICE,
    _reject_constant,
    _finite_float,
    _BadRequest,
    _valid_http_url,
    _HttpRedirect,
    _asset_path,
    _local_child,
)
from backend.http.static_files import _raw_asset, _gzip_asset, _accepts_gzip
from backend.audio.meta import (
    _AUDIO_EXT_CTYPE,
    _stream_cache_id,
    _read_meta_total,
    _read_meta_url,
    _audio_ctype_from_url,
    _sanitize_audio_ctype,
    _read_meta_ctype,
    _audio_meta_ctype,
    _write_meta_audio,
    _cached_audio_info,
)
from backend.audio.range import _is_preview_probe, _audio_response_span
from backend.resolver.migu import (
    UA_DESKTOP,
    _MIGU_MAGIC,
    _MIGU_KEY,
    _migu_headers,
    _migu_decrypt,
)
from backend.resolver.rankings import _rank_fallback_qq, _rank_fallback_ncm
from backend.resolver.qq_qrc_client import (
    _qq_music_cookie,
    fetch_qq_song_detail as _fetch_qq_song_detail,
    fetch_qq_qrc as _fetch_qq_qrc,
)
from backend.updater.helpers import _semver, _installer_digest
from backend.updater.release import (
    ReleaseUpdater as _ReleaseUpdater,
    fetch_latest_release as _fetch_latest_release,
)

_AUDIO_CACHE_WRITERS = local_music_server.AUDIO_CACHE_WRITERS
_AUDIO_WRITERS_LOCK = local_music_server.AUDIO_CACHE_LOCK


def _try_claim_writer(clean_id, start, cache_path):
    """缓存写入互斥认领（核心竞态判定，便于单测）：
    仅「从头请求(start==0) + 正式缓存不存在 + 未被认领」的第一个并发线程成为 writer，
    负责落盘 .tmp；其余并发请求只代理转发，杜绝截断半成品/交错写入/晋升损坏缓存。"""
    if start == 0:
        with _AUDIO_WRITERS_LOCK:
            if clean_id not in _AUDIO_CACHE_WRITERS and not os.path.exists(cache_path):
                _AUDIO_CACHE_WRITERS.add(clean_id)
                return True
    return False

# ==================== 音频流调试日志 ====================
# 排查"播到1~4秒卡死"专用：记录每个 /api/audio/stream 请求的 Range、
# 命中分支、发送字节数与结束原因，写入 server_debug.log（不影响控制台输出）
_DEBUG_LOG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'server_debug.log')
_DEBUG_LOCK = threading.Lock()


def dbg(msg):
    try:
        with _DEBUG_LOCK:
            with open(_DEBUG_LOG_PATH, 'a', encoding='utf-8') as f:
                f.write(f"[{time.strftime('%H:%M:%S')}.{int(time.time() * 1000) % 1000:03d}] {msg}\n")
    except Exception:
        pass

# ==================== 咪咕音乐源辅助（已拆至 backend/resolver/migu.py 并重导出） ====================

_MAX_BODY = 16 * 1024 * 1024
_MAX_UPLOAD = 256 * 1024 * 1024
_MAX_AUDIO = 1024 * 1024 * 1024


_HTTP = urllib.request.build_opener(_HttpRedirect())


def _open_http(req, timeout):
    if not _valid_http_url(req.full_url) or any(_CONTROL.search(v) for _, v in req.header_items()):
        raise ValueError('invalid upstream request')
    try:
        return _HTTP.open(req, timeout=timeout)
    except urllib.error.HTTPError as exc:
        exc.close()
        raise


def _check_music_files(path, data):
    root = local_music_server.LOCAL_MUSIC_DIR
    if path.endswith('/delete'):
        name = data.get('folder') or data.get('name')
        _local_child(root, name.strip() if isinstance(name, str) else name)
    elif path.endswith('/upload-custom-lrc'):
        folder = _local_child(root, data.get('folder'))
        for name in ('lyrics.lrc', 'lyrics.elrc', 'metadata.json'):
            _local_child(folder, name)
    elif path.endswith(('/save', '/recognize')):
        source = _local_child(root, data.get('tempFolder'))
        if not os.path.isdir(source):
            raise _BadRequest('missing music folder')
        target = None
        if path.endswith('/save'):
            artist = local_music_server.sanitize_filename(data.get('artist', '未知歌手'))
            title = local_music_server.sanitize_filename(data.get('title', '未知歌名'))
            target = _local_child(root, f'{artist} - {title}')
            for name in ('lyrics.lrc', 'lyrics.elrc', 'metadata.json', 'cover.jpg'):
                _local_child(target, name)
        for name in os.listdir(source):
            _local_child(source, name)
            if target:
                _local_child(target, name)


def _prepare_cover(data):
    # 保存模块也支持内联封面。这里统一限制下载大小和重定向，失败仍可保存无封面的歌曲。
    url = data.pop('coverUrl', None)
    if not data.get('coverBase64') and _valid_http_url(url):
        try:
            raw, _ = _http_get_bytes(url, {'User-Agent': UA_DESKTOP}, timeout=10)
            data['coverBase64'] = base64.b64encode(raw).decode('ascii')
        except (OSError, ValueError, http.client.HTTPException):
            pass


_INSTALLER_MIN_BYTES = 1024 * 1024
_UPDATE_HEADERS = {'User-Agent': 'AriaMusicPlayer/' + SERVER_VERSION}


def _latest_release():
    return _fetch_latest_release(
        open_http=_open_http,
        current_version=SERVER_VERSION,
        update_headers=_UPDATE_HEADERS,
    )


class _Updater(_ReleaseUpdater):
    """兼容 server.* 既有签名与测试 monkeypatch（_open_http / time.monotonic / _INSTALLER_MIN_BYTES）。"""

    def __init__(self, directory):
        super().__init__(
            directory,
            current_version=SERVER_VERSION,
            update_headers=_UPDATE_HEADERS,
            open_http=lambda req, timeout: _open_http(req, timeout=timeout),
            monotonic_fn=lambda: time.monotonic(),
            latest_release_fn=_latest_release,
            min_bytes_fn=lambda: _INSTALLER_MIN_BYTES,
        )


_UPDATER = _Updater(os.path.join(_PROJECT_DIR, 'cache', 'updates'))


_LOCAL_ONLY = {
    '/api/update/launch', '/api/local-music/open-external',
    '/api/local-music/poll-external', '/api/local-music/external-file',
}
_AUDIO_EXTENSIONS = {'.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus',
                     '.wma', '.alac', '.ape', '.aiff'}
_EXTERNAL_LOCK = threading.Lock()
_EXTERNAL_FILES = OrderedDict()
_EXTERNAL_PENDING = []


def _external_path(path):
    if (not isinstance(path, str) or not os.path.isabs(path) or _CONTROL.search(path)
            or path.startswith(('\\\\', '//')) or ':' in os.path.splitdrive(path)[1]
            or os.path.splitext(path)[1].lower() not in _AUDIO_EXTENSIONS):
        return None
    try:
        real = os.path.realpath(path)
        if (not real.startswith(('\\\\', '//')) and os.path.isfile(real)
                and os.path.splitext(real)[1].lower() in _AUDIO_EXTENSIONS):
            return real
    except (ValueError, OSError):
        return None
    return None


def _queue_external(path):
    token = secrets.token_urlsafe(24)
    filename = os.path.basename(path)
    item = {'token': token, 'name': os.path.splitext(filename)[0], 'filename': filename,
            'url': '/api/local-music/external-file?token=' + token}
    with _EXTERNAL_LOCK:
        _EXTERNAL_FILES[token] = path
        _EXTERNAL_PENDING.append(item)
        if len(_EXTERNAL_FILES) > 32:
            _EXTERNAL_FILES.popitem(last=False)
        del _EXTERNAL_PENDING[:-32]
    return item


def _guard_request(handler):
    """按请求重置状态。拒绝未消费的请求体后关闭连接，避免被解析为下一条请求。"""
    @functools.wraps(handler)
    def dispatch(self):
        self._sent = False
        path = self.path.partition('?')[0]
        try:
            if path in _LOCAL_ONLY and not self._is_loopback_client():
                raise _BadRequest('forbidden: localhost only', 403)
            try:
                length = port_utils.content_length(self.headers)
            except ValueError:
                raise _BadRequest('invalid Content-Length') from None
            if any(k.lower() == 'transfer-encoding' for k in self.headers):
                raise _BadRequest('unsupported Transfer-Encoding')
            if self.command != 'POST' and length:
                raise _BadRequest('unexpected request body')
            if self.command == 'POST':
                return self._read_post(handler, length)
            return handler(self)
        except _BadRequest as exc:
            status, reason = exc.status, str(exc)
        except (ConnectionError, TimeoutError):
            status, reason = 408, 'request interrupted'
        except Exception:
            status, reason = 500, 'request failed'
        self.close_connection = True
        if not self._sent:
            self._headers_buffer = []
            with suppress(OSError):
                if path in _LOCAL_ONLY:
                    self._send_json_response({'ok': False, 'err': reason}, status)
                else:
                    self._send_json_response({'error': reason}, status)
    return dispatch


def _http_get_bytes(url, headers, timeout=12):
    req = urllib.request.Request(url, headers=headers)
    with _open_http(req, timeout=timeout) as r:
        return port_utils.read_http_body(r), dict(r.headers)


# ==================== QQ 逐字歌词（QRC）第一方链路（已拆至 backend/resolver/qq_qrc_client.py） ====================
def _qq_song_detail(songmid='', songid=''):
    return _fetch_qq_song_detail(
        songmid=songmid,
        songid=songid,
        open_http=lambda req, timeout: _open_http(req, timeout=timeout),
    )


def _qq_song_id(songmid):
    """songmid → 数字 songid（lyric_download 只认数字 id）。匿名可查。"""
    return str(_qq_song_detail(songmid=songmid).get('id') or '')


def _qq_song_mid(songid):
    """数字 songid → songmid，供缺 mid 时不依赖公网 vkeys 直通自建 QQ 服务。"""
    return str(_qq_song_detail(songid=songid).get('mid') or '')


def _qq_fetch_qrc(songmid='', songid=''):
    return _fetch_qq_qrc(
        songmid=songmid,
        songid=songid,
        open_http=lambda req, timeout: _open_http(req, timeout=timeout),
    )



def _probe_audio_url(url, extra_headers=None):
    """轻量探测音频URL可播性: Range 读首2KB即断，不落盘不转发。
    返回 {ok, status, contentType, total}；total 为完整文件字节数
    （从 Content-Range 'bytes 0-2047/N' 或 Content-Length 解析，未知则 0）。
    超时控制在 <=3.5s 内，避免单次死链探测拖慢整条取链瀑布流。"""
    h = {'User-Agent': UA_DESKTOP, 'Accept': '*/*', 'Range': 'bytes=0-2047'}
    if not _valid_http_url(url):
        return {'ok': False, 'err': 'invalid url'}
    if extra_headers:
        h.update(extra_headers)
    last_err = ''
    for attempt, t_out in enumerate((2.0, 1.4)):
        try:
            req = urllib.request.Request(url, headers=h)
            with _open_http(req, timeout=t_out) as r:
                data = r.read(2048)
                ctype = (r.headers.get('Content-Type') or '').lower()
                # 2xx 且有数据且非HTML错误页才算可播
                ok = len(data) > 0 and r.status in (200, 206) and 'text/html' not in ctype
                total = 0
                cr = r.headers.get('Content-Range') or ''
                m = __import__('re').search(r'/\s*(\d+)\s*$', cr)
                if m:
                    total = int(m.group(1))
                elif r.status == 200:
                    cl = r.headers.get('Content-Length')
                    if cl and cl.isdigit():
                        total = int(cl)
                return {'ok': ok, 'status': r.status,
                        'contentType': r.headers.get('Content-Type', ''),
                        'total': total}
        except urllib.error.HTTPError as e:
            return {'ok': False, 'status': e.code, 'err': 'upstream HTTP error'}
        except Exception as e:
            last_err = type(e).__name__
            if attempt == 0:
                continue
    return {'ok': False, 'err': last_err}


# ==================== 部分缓存(.tmp)真实总长记录 ====================
# 首次从上游回源时会把 Content-Range 中 '/' 后的总字节数写入 <id>.mp3.meta。
# seek 直读 .tmp 部分缓存时以此作为 Content-Range 分母，浏览器才能做
# 时间→字节映射即时跳到任意位置；否则部分缓存会被当成完整文件（秒开失效）。
# 具体读写与 MIME 规范化已拆至 backend/audio/meta.py 并于顶部重导出。


@contextmanager
def _cached_audio_reader(clean_id, cache_path, url):
    """校验和登记不可被清理打断。发送响应期间只保留引用，不持锁。"""
    readers = local_music_server.AUDIO_CACHE_READERS
    with _AUDIO_WRITERS_LOCK:
        info = _cached_audio_info(cache_path, url)
        if info:
            readers[clean_id] += 1
            with suppress(OSError):
                os.utime(cache_path + '.ok', None)
    try:
        yield info
    finally:
        if info:
            with _AUDIO_WRITERS_LOCK:
                readers[clean_id] -= 1
                if not readers[clean_id]:
                    del readers[clean_id]


def _open_audio_response(url, headers, opener):
    try:
        resp = opener(urllib.request.Request(url, headers=headers), timeout=20)
    except urllib.error.HTTPError as exc:
        exc.close()
        raise
    # 已建立连接后只等 5 秒，静默超时交给浏览器重试。
    try:
        fp = getattr(resp, 'fp', None)
        sock = getattr(getattr(fp, 'raw', fp), '_sock', None)
        if sock is not None:
            sock.settimeout(5.0)
    except OSError:
        pass
    return resp


def _promote_audio_cache(clean_id, cache_path, total, url, ctype):
    """前台、后台走同一道完整性门；仅已知整长且写满的从头响应才有资格晋升。"""
    tmp = cache_path + '.tmp'
    if not total or os.path.getsize(tmp) != total:
        return
    if not _write_meta_audio(cache_path, total, url, ctype):
        return
    os.replace(tmp, cache_path)
    with open(cache_path + '.ok', 'w') as f:
        f.write(str(total))
    local_music_server.cleanup_audio_cache(keep_id=clean_id, rotate=True)


def _release_audio_writer(clean_id, cache_path):
    # 不拼接旧残片；仅当前 owner 能清理自己的未完成文件。
    with suppress(OSError):
        os.remove(cache_path + '.tmp')
    with _AUDIO_WRITERS_LOCK:
        _AUDIO_CACHE_WRITERS.discard(clean_id)


def _launch_bg_audio_download(clean_id, cache_path, out, resp, total, url, ctype):
    """同时移交当前响应、已写好本块的文件和 writer 认领权，不重开文件或重读本块。"""
    def _bg():
        try:
            with out:
                remaining = total - out.tell()
                while remaining > 0:
                    chunk = resp.read(min(65536, remaining))
                    if not chunk:
                        return
                    out.write(chunk)
                    remaining -= len(chunk)
            _promote_audio_cache(clean_id, cache_path, total, url, ctype)
        except Exception as e:
            dbg(f"[{clean_id}] 后台续传中断({type(e).__name__})")
        finally:
            with suppress(Exception):
                resp.close()
            _release_audio_writer(clean_id, cache_path)

    threading.Thread(target=_bg, daemon=True, name=f"bg-audio-{clean_id[:10]}").start()


# ==================== 榜单兜底（已拆至 backend/resolver/rankings.py 并重导出） ====================


class LyricServerHandler(http.server.SimpleHTTPRequestHandler):
    # ★ 启用 HTTP/1.1 长连接（Keep-Alive）：避免冷启动百余个 JS/CSS/字体/图标请求
    #   每次新建/拆除 TCP 连接；缺 Content-Length 的流式响应在 end_headers 自动降级 Connection: close。
    protocol_version = 'HTTP/1.1'
    timeout = 60
    # ★ 榜单结果服务端短缓存（90s，进程内）；键 = "action|rid"
    _RANK_CACHE = OrderedDict()
    _RANK_LOCK = threading.Lock()
    _RANK_MAX = 128
    _RANK_BYTES = 16 * 1024 * 1024
    _RANK_CACHE_TTL = 90
    """静态文件服务 + CORS 代理 + 本地音乐管理 API"""

    def __init__(self, *args, **kwargs):
        self._audio_open = _open_http
        self._resp_status = 200
        self._has_content_length = False
        self._has_cache_control = False
        self._has_cors = False
        self._has_connection = False
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def send_response(self, code, message=None):
        self._resp_status = code
        self._has_content_length = False
        self._has_cache_control = False
        self._has_cors = False
        self._has_connection = False
        super().send_response(code, message)

    def send_header(self, keyword, value):
        if _CONTROL.search(str(value)) or _CONTROL.search(keyword):
            raise ValueError('invalid response header')
        low = keyword.lower()
        if low == 'content-length':
            self._has_content_length = True
        elif low == 'cache-control':
            self._has_cache_control = True
        elif low == 'access-control-allow-origin':
            self._has_cors = True
        elif low == 'connection':
            self._has_connection = True
        super().send_header(keyword, value)

    def send_error(self, code, message=None, explain=None):
        if getattr(self, 'path', '').startswith('/api/') and code >= 400:
            self.close_connection = True
            return self._send_json_response({'error': self.responses.get(code, ('request failed',))[0]}, code)
        super().send_error(code, message, explain)

    def _is_loopback_client(self):
        if (not getattr(self, 'client_address', None)
                or self.client_address[0] not in ('127.0.0.1', '::1', '::ffff:127.0.0.1')):
            return False
        # localhost 页面请求 127.0.0.1 时浏览器也可能标记为 cross-site。
        origins = [v for k, v in self.headers.items() if k.lower() == 'origin']
        if origins:
            return len(origins) == 1 and origins[0] in (
                f'http://localhost:{PORT}', f'http://127.0.0.1:{PORT}')
        return self.headers.get('Sec-Fetch-Site') != 'cross-site'

    def _shutdown_later(self):
        timer = threading.Timer(0.25, _graceful_exit)
        timer.daemon = True
        timer.start()

    def _handle_shutdown(self):
        """优雅退出入口（Tauri 关窗时由 lib.rs 触发）：
        先回 200，再在后台线程执行「清 shazam → 清自建 vendor → 强退」。
        不走 httpd.shutdown()+atexit 链路，避免 serve_forever 未就绪时挂死；
        vendor 清理显式调用 selfhost_service.shutdown_all()（进程树 taskkill）。"""
        # ★ 仅允许回环来源触发关机：服务可能绑定 0.0.0.0（局域网可达），
        #   若不对来源做校验，同网段任何设备 curl /api/shutdown 即可关掉本应用
        if (not getattr(self, 'client_address', None)
                or self.client_address[0] not in ('127.0.0.1', '::1', '::ffff:127.0.0.1')
                or self.headers.get('Sec-Fetch-Site') == 'cross-site'):
            self._send_json_response({'error': 'forbidden: localhost only'}, status_code=403)
            return
        try:
            self._send_json_response({'ok': True})
        except Exception:
            pass
        threading.Thread(target=_graceful_exit, daemon=True,
                         name='graceful-exit').start()

    def guess_type(self, path):
        """★ MIME 强制映射：Windows/PyInstaller 下 Python mimetypes 可能未注册
        .mjs（乃至 .js/.css）扩展 → 回落 text/plain，导致 <script type="module">
        被浏览器按 MIME 拒绝、整条模块链不执行，应用卡死启动屏（实测根因）。
        前端资源走本机 8001，必须显式声明正确 MIME 才能跑 ESM。"""
        ext = os.path.splitext(path)[1].lower()
        if ext == '.mjs':
            return 'application/javascript; charset=utf-8'
        if ext == '.js':
            return 'application/javascript; charset=utf-8'
        if ext == '.css':
            return 'text/css; charset=utf-8'
        if ext == '.html':
            return 'text/html; charset=utf-8'
        return super().guess_type(path)

    def _handle_cover_query(self):
        """全网补封面：网易云搜索为主，QQ 兜底，返回 {ok, cover}。"""
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        query = ('%s %s' % ((q.get('title') or [''])[0], (q.get('artist') or [''])[0])).strip()
        title_only = (q.get('title') or [''])[0].strip()
        if not query:
            return {'ok': False, 'err': '缺少关键词', 'cover': ''}
        import urllib.request as _ur
        hdrs = {'User-Agent': UA_DESKTOP, 'Referer': 'https://music.163.com/'}
        # 1) 网易云
        for s_query in ('"%s"' % query, query, title_only):
            try:
                url = ('https://music.163.com/api/search/get?s=%s&type=1&limit=8&offset=0'
                       % urllib.parse.quote(s_query))
                req = _ur.Request(url, headers=hdrs)
                with _open_http(req, timeout=8) as r:
                    d = json.loads(port_utils.read_http_body(r).decode('utf-8', 'replace'))
                songs = (d.get('result') or {}).get('songs') or []
                for one in songs[:8]:
                    pic = (((one or {}).get('album') or {}).get('picUrl')) or ''
                    if pic:
                        return {'ok': True, 'cover': pic}
            except Exception:
                continue
        # 2) QQ（走自建 vendor /getSearchByKey，返回 albummid 拼封面）
        try:
            import selfhost_service
            for s_query in ('"%s"' % query, query):
                st, parsed, _ = selfhost_service.proxy_drop_in(
                    'qq', 'GET', '/getSearchByKey?key=%s' % urllib.parse.quote(s_query))
                lst = (((((parsed or {}).get('response') or {}).get('data') or {}).get('song') or {}).get('list')) or []
                for one in lst[:5]:
                    am = ((one or {}).get('albummid')) or ''
                    if am:
                        return {'ok': True, 'cover': 'https://y.gtimg.cn/music/photo_new/T002R300x300M000%s.jpg' % am}
        except Exception:
            pass
        return {'ok': False, 'err': '未找到封面', 'cover': ''}

    def log_message(self, fmt, *args):
        # BaseHTTPRequestHandler 默认打印完整 URL，查询串可能带有签名和登录参数。
        super().log_message('%s %s', getattr(self, 'command', '') or '-', getattr(self, '_resp_status', '-'))

    def translate_path(self, path):
        raw = path.partition('?')[0].partition('#')[0]
        if not raw.startswith('/'):
            raise _BadRequest('invalid file path', 403)
        relative = raw[1:]
        target = _asset_path(self.directory, relative)
        # SimpleHTTPRequestHandler.send_head 会在目录下自行拼接两个索引名。
        if os.path.isdir(target):
            for index in ('index.html', 'index.htm'):
                _asset_path(self.directory, relative + ('/' if relative else '') + index)
        return target

    def _read_post(self, handler, length):
        path = self.path.partition('?')[0]
        upload = path.startswith(('/api/local-music/', '/api/ai-audio/', '/api/mods/', '/api/font/save',
                                  '/api/audio/recognize'))
        limit = _MAX_UPLOAD if upload else _MAX_BODY
        if path == '/api/local-music/open-external':
            limit = 256 * 1024
        elif path == '/api/remote/cmd':
            limit = 4096
        elif path == '/api/remote/state':
            limit = remote_bus.MAX_PAYLOAD_BYTES
        if length is not None and length > limit:
            raise _BadRequest('request too large', 413)
        if not length:
            if path == '/api/local-music/open-external':
                raise _BadRequest('missing path')
            # 预热、签到、启停等操作由浏览器直接 POST，无 JSON 正文。
            if (path in ('/api/config/save', '/api/recognize/cache', '/api/mods/splash', '/api/audio/recognize',
                         '/api/ai-audio/transcribe')
                    or path.startswith(('/api/local-music/', '/api/font/'))
                    or (path.startswith('/api/selfhost/') and path.endswith(('/config', '/login', '/setcookie', '/check')))):
                raise _BadRequest('missing body', 411 if length is None else 400)
            return handler(self, {}, b'')
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise _BadRequest('incomplete body')
        try:
            data = json.loads(raw.decode('utf-8'), parse_constant=_reject_constant, parse_float=_finite_float)
            if not isinstance(data, dict):
                raise ValueError
        except (ValueError, RecursionError):
            raise _BadRequest('expected JSON object') from None
        # 独立模块仍按原契约从 rfile 读取，不能再消费下一条请求。
        if path.startswith(('/api/remote/', '/api/room/', '/api/sources/', '/api/mods/')) and path != '/api/mods/splash':
            stream = self.rfile
            with io.BytesIO(raw) as self.rfile:
                try:
                    return handler(self, None, raw)
                finally:
                    self.rfile = stream
        return handler(self, data, raw)

    @_guard_request
    def do_HEAD(self):
        path = self.path.partition('?')[0]
        if path == '/api/audio/stream':
            return self._handle_audio_stream()
        if path == '/api/local-music/external-file':
            return self._external_file()
        if not path.startswith('/api/'):
            filepath = self.translate_path(self.path)
            if os.path.isfile(filepath):
                return self._serve_file_with_range(filepath)
        return super().do_HEAD()

    def _external_file(self):
        query = urllib.parse.parse_qs(self.path.partition('?')[2])
        token = query.get('token', [''])[0]
        with _EXTERNAL_LOCK:
            path = _EXTERNAL_FILES.get(token)
        if not path or _external_path(path) != path:
            return self._send_json_response({'ok': False, 'err': 'file not found'}, 404)
        return self._serve_file_with_range(path)

    @_guard_request
    def do_GET(self):
        path, _, query = self.path.partition('?')
        if path == '/api/local-music/poll-external':
            with _EXTERNAL_LOCK:
                items = _EXTERNAL_PENDING.copy()
                _EXTERNAL_PENDING.clear()
            return self._send_json_response({'ok': True, 'items': items})
        if path == '/api/local-music/external-file':
            return self._external_file()
        if path == '/api/update/check':
            return self._send_json_response(_UPDATER.check(urllib.parse.parse_qs(query).get('force') == ['1']))
        if path == '/api/update/status':
            return self._send_json_response(_UPDATER.status())
        # 手机遥控器总线（todos #17）：/api/remote/* 交 remote_bus 统一处理
        if self.path.startswith('/api/remote/'):
            remote_bus.handle(self)
            return
        # 一起听 · 共振空间房间总线：/api/room/*
        if self.path.startswith('/api/room/'):
            room_bus.handle(self)
            return

        # 构建版本信息查询：/api/version 或 /version.json
        if self.path in ('/api/version', '/version.json', '/build_info.json'):
            self._handle_version_api()
            return

        # 优雅退出：/api/shutdown（Tauri 关窗/网页版退出时通知，触发本进程清理副进程后退出）
        if self.path.partition('?')[0] == '/api/shutdown':
            self._handle_shutdown()
            return

        # 代理请求：/proxy?url=<编码后的URL>
        if self.path.partition('?')[0] == '/proxy':
            self._handle_proxy()
            return
        
        # 本地音乐列表：/api/local-music/list
        if self.path.startswith('/api/local-music/list'):
            self._send_json_response(local_music_server.list_local_songs())
            return
        # ★ 全网补封面：/api/cover?title=&artist=（网易云优先，QQ 兜底）
        if self.path.startswith('/api/cover'):
            self._send_json_response(self._handle_cover_query())
            return

        # 本地字体列表：/api/font/list
        if self.path.startswith('/api/font/list'):
            self._send_json_response(local_music_server.list_local_fonts())
            return

        # 用户全量配置：/api/config/load
        if self.path.startswith('/api/config/load'):
            self._send_json_response(local_music_server.load_user_config())
            return

        # 听歌识曲 isrc 本地化缓存：/api/recognize/cache
        if self.path.startswith('/api/recognize/cache'):
            self._send_json_response(local_music_server.load_recognize_cache())
            return

        # 在线音频流式代理：/api/audio/stream?url=<URL>&songId=<ID>
        if self.path.startswith('/api/audio/stream'):
            self._handle_audio_stream()
            return

        # 在线音频播放性校验：/api/audio/check?url=<URL>&songId=<ID>
        # 轻量探测目标URL是否真的可播（读首2KB即断），用于取链结果的前置过滤
        if self.path.startswith('/api/audio/check'):
            self._handle_audio_check()
            return

        # 咪咕音乐源：/api/migu/search?keyword=<关键词> / /api/migu/url?contentId=&copyrightId=
        if self.path.startswith('/api/migu/'):
            self._handle_migu()
            return

        # QQ音乐解析池：/api/qq/resolve?mid=<songMid>&dur=<官方时长秒>  (debug: &stats=1)
        # QQ 逐字歌词（QRC 解密，详见 qq_qrc.py）：
        #   /api/qq/lyric?mid=<songmid>[&songid=<数字id>]
        if self.path.startswith('/api/qq/lyric'):
            self._handle_qq_lyric()
            return

        if self.path.startswith('/api/qq/mid'):
            self._handle_qq_mid()
            return

        if self.path.startswith('/api/qq/resolve'):
            self._handle_qq_resolve()
            return

        # 聚合跨源兜底：/api/agg/resolve?title=<歌名>&artist=<歌手>  (debug: &stats=1)
        if self.path.startswith('/api/agg/resolve'):
            self._handle_agg_resolve()
            return

        # 酷我独立源：/api/kuwo/search?word=&num= | /api/kuwo/url?id=&q= | /api/kuwo/pic?id=
        if self.path.startswith('/api/kuwo/'):
            self._handle_kuwo()
            return

        # 榜单代理：/api/rank/qq | /api/rank/kugou | /api/rank/ncm[?id=榜单id]
        if self.path.startswith('/api/rank/'):
            self._handle_rank()
            return

        # 自建音乐服务副进程：/api/selfhost/<platform>/<action>
        if self.path.startswith('/api/selfhost/'):
            self._handle_selfhost('GET')
            return

        # 全 11 平台按需音源中心：/api/sources/<platform>/<action>
        if self.path.startswith('/api/sources/'):
            extra_sources.handle_http(self, 'GET')
            return

        # 本地轻量 GPU 音频 AI 侧车 (<=180MB VRAM)：分轨文件 Range 静态服务 + 状态/进度代理
        if self.path.startswith('/api/ai-audio/stems/'):
            rel = self.path.partition('?')[0][len('/api/ai-audio/stems/'):]
            path = _asset_path(os.path.join(_PROJECT_DIR, 'cache', 'stems'), rel, 2)
            if os.path.isfile(path):
                self._serve_file_with_range(path)
                return
            self.send_error(404, "Stem file not found")
            return
        if self.path.startswith('/api/ai-audio/'):
            self._proxy_ai_audio('GET')
            return

        # 零服务器模组市场与本地模组管理器：/api/mods/<action>
        if self.path.startswith('/api/mods/'):
            mods_manager.handle_http(self, 'GET')
            return

        # 按需扩展包与 AI 模型管理器：/api/addons/<action>
        if self.path.startswith('/api/addons/'):
            addons_manager.handle_http(self, 'GET')
            return

        # 按需资产透明回退：日文分词词典（缺失时后台静默触发下载，本轮返回 404 走 Intl.Segmenter 兜底）
        _clean_path = self.path.partition('?')[0]
        if _clean_path.startswith('/src/vendor/kuromoji/dict/'):
            _kfile = urllib.parse.unquote(_clean_path[len('/src/vendor/kuromoji/dict/'):])
            _kpath = addons_manager.resolve_kuromoji_dict_file(_kfile)
            if _kpath:
                self._serve_file_with_range(_kpath)
                return
            addons_manager.trigger_auto_install_once('kuromoji-dict')
            self.send_error(404, "Kuromoji dict downloading in background")
            return

        # 按需字体包透明回退：cache/addons/fonts/
        if _clean_path.startswith('/src/font/'):
            _fname = urllib.parse.unquote(_clean_path[len('/src/font/'):])
            _web_font = _asset_path(os.path.join(self.directory, 'src', 'font'), _fname, 1)
            if os.path.isfile(_web_font):
                self._serve_file_with_range(_web_font)
                return
            _addon_font = addons_manager.resolve_addon_font_file(_fname)
            if _addon_font:
                self._serve_file_with_range(_addon_font)
                return

        # Aria 应用图标：从 src-tauri/icons 目录提供（标题栏 Logo / favicon 用）
        if self.path.startswith('/icons/'):
            icons_dir = os.path.join(_PROJECT_DIR, 'src-tauri', 'icons')
            ipath = _asset_path(icons_dir, self.path.partition('?')[0][len('/icons/'):], 1)
            if os.path.isfile(ipath):
                self._serve_file_with_range(ipath)
                return
            self.send_error(404, "Icon not found")
            return

        # ★ 本地音乐静态资源（音频/封面/歌词）：web 目录外的 local_music/ 需显式映射
        # （DIRECTORY 指向 web/，translate_path 无法命中项目根下的 local_music/）
        if self.path.startswith('/local_music/'):
            rel = self.path.partition('?')[0][len('/local_music/'):]
            path = _asset_path(local_music_server.LOCAL_MUSIC_DIR, rel, 2)
            if os.path.isfile(path):
                self._serve_file_with_range(path)
                return
            self.send_error(404, "Local music file not found")
            return

        # 静态文件或音频文件请求（支持 Range 206 断点与时间轴拖拽跳转）
        filepath = self.translate_path(self.path)
        if os.path.isfile(filepath):
            self._serve_file_with_range(filepath)
            return

        # 目录等其他请求
        super().do_GET()

    def _handle_version_api(self):
        """返回服务端构建与版本信息"""
        base_dir = os.path.dirname(os.path.abspath(__file__))
        ver_file = os.path.join(base_dir, 'version.json')
        if os.path.exists(ver_file):
            try:
                with open(ver_file, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                data['port'] = PORT
                data['shazam_port'] = _SHAZAM_PORT
                data['ai_audio_port'] = _AI_AUDIO_PORT
                self._send_json_response(data)
                return
            except Exception:
                pass
        self._send_json_response({
            "server_version": SERVER_VERSION,
            "tauri_supported": True,
            "port": PORT,
            "shazam_port": _SHAZAM_PORT,
            "ai_audio_port": _AI_AUDIO_PORT,
        })

    def _serve_file_with_range(self, path, total_override=None, content_type=None):
        """支持 HTTP 206 Partial Content (Range) 断点与时间轴拖拽。
        total_override: 部分缓存(.tmp)直读时传入 .meta 记录的真实文件总长，
        使浏览器的 Content-Range 分母=真实长度（时间↔字节映射），缺省以本地文件大小为准
        content_type: 音频直读时传入 .meta 记录的上游真实 Content-Type（ogg/flac 等），
        避免 .mp3 扩展名导致 audio/mpeg 与真实容器不符、浏览器解码循环停滞"""
        if not os.path.exists(path) or os.path.isdir(path):
            self.send_error(404, "File not found")
            return

        ctype = content_type or self.guess_type(path)
        st = os.stat(path)
        file_size = st.st_size
        total_size = file_size
        if total_override and total_override > file_size:
            total_size = total_override
        range_header = self.headers.get('Range')
        ext = os.path.splitext(path)[1].lower()
        # 代码文件强制重验证（配合 ETag 实现未改动秒回 304，改码即刻生效）；
        # HTML 禁缓存（no-store）；大体积不可变静态资源（字体/图片/词典）启用长缓存。
        is_html_ext = ext in ('.html', '.htm')
        no_cache_ext = ext in ('.js', '.css', '.json', '.svg', '.mjs')
        compressible = (range_header is None and total_override is None
                        and (no_cache_ext or is_html_ext) and 1024 <= file_size <= 4 * 1024 * 1024)
        long_cache_ext = ext in ('.ttf', '.otf', '.woff', '.woff2', '.png', '.jpg', '.jpeg', '.webp', '.ico', '.gz')
        etag = None
        if total_override is None and not is_html_ext:
            etag = f'"{st.st_mtime_ns:x}-{file_size:x}"'

        if range_header and range_header.startswith('bytes='):
            if not re.fullmatch(r'bytes=(?:[0-9]{1,20}-[0-9]{0,20}|-[0-9]{1,20})', range_header):
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{total_size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            # 解析 Range: bytes=start-end
            ranges = range_header[6:].split('-')
            start_str = ranges[0].strip()
            end_str = ranges[1].strip() if len(ranges) > 1 else ''

            try:
                if start_str and end_str:
                    start = int(start_str)
                    end = min(int(end_str), total_size - 1)
                elif start_str:
                    start = int(start_str)
                    end = total_size - 1
                elif end_str:
                    start = max(0, total_size - int(end_str))
                    end = total_size - 1
                else:
                    start = 0
                    end = total_size - 1
            except ValueError:
                start = 0
                end = total_size - 1

            if start >= total_size or start > end:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{total_size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return

            # ★ 部分缓存直读：end 封顶到本地实际字节数，绝不虚构超出已下载范围的数据
            end = min(end, file_size - 1)
            if end < start:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{total_size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return

            length = end - start + 1
            self.send_response(206)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Range', f'bytes {start}-{end}/{total_size}')
            self.send_header('Content-Length', str(length))
            self.send_header('Accept-Ranges', 'bytes')
            if etag:
                self.send_header('ETag', etag)
            if is_html_ext:
                self.send_header('Cache-Control', 'no-store, must-revalidate')
            elif no_cache_ext:
                self.send_header('Cache-Control', 'no-cache')
            elif long_cache_ext and total_override is None:
                self.send_header('Cache-Control', 'public, max-age=604800')
            self.send_header('Access-Control-Allow-Headers', '*')
            self.send_header('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges')
            self.end_headers()
            if getattr(self, 'command', '') == 'HEAD':
                return

            try:
                with open(path, 'rb') as f:
                    f.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk_size = min(65536, remaining)
                        chunk = f.read(chunk_size)
                        if not chunk:
                            self.close_connection = True
                            break
                        self.wfile.write(chunk)
                        self.wfile.flush()
                        remaining -= len(chunk)
            except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
                self.close_connection = True
        else:
            # ★ ETag 协商缓存：JS/CSS/字体等静态文件未变更时直接回 304，省去磁盘读取与全量传输
            if etag:
                inm = self.headers.get('If-None-Match')
                if inm:
                    tokens = [t.strip() for t in inm.split(',')]
                    if '*' in tokens or any(t == etag or t == f'W/{etag}' for t in tokens):
                        self.send_response(304)
                        self.send_header('ETag', etag)
                        if compressible:
                            self.send_header('Vary', 'Accept-Encoding')
                        if no_cache_ext:
                            self.send_header('Cache-Control', 'no-cache')
                        elif long_cache_ext:
                            self.send_header('Cache-Control', 'public, max-age=604800')
                        self.end_headers()
                        return

            # 本机回环直接零压缩直传（省去 353 个 ES 模块的 Python gzip + WebView2 解压双份 CPU/GIL 开销）；
            # 局域网（--lan 手机/平板）仍走 fast gzip 缓存省带宽
            client_ip = (self.client_address[0] if getattr(self, 'client_address', None) else '')
            is_loopback = client_ip in ('127.0.0.1', '::1', 'localhost')
            compressed = None
            if (compressible and not is_loopback and file_size >= 2048
                    and _accepts_gzip(self.headers.get('Accept-Encoding', ''))):
                compressed = _gzip_asset(path, st.st_mtime_ns, file_size)
            self.send_response(200)
            self.send_header('Content-Type', ctype)
            if compressible:
                self.send_header('Vary', 'Accept-Encoding')
            if compressed is not None:
                self.send_header('Content-Encoding', 'gzip')
            self.send_header('Content-Length', str(len(compressed) if compressed is not None else file_size))
            self.send_header('Accept-Ranges', 'bytes')
            if etag:
                self.send_header('ETag', etag)
            if is_html_ext:
                self.send_header('Cache-Control', 'no-store, must-revalidate')
            elif no_cache_ext:
                self.send_header('Cache-Control', 'no-cache')
            elif long_cache_ext and total_override is None:
                self.send_header('Cache-Control', 'public, max-age=604800')
            self.send_header('Access-Control-Allow-Headers', '*')
            self.send_header('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges')
            self.end_headers()
            if getattr(self, 'command', '') == 'HEAD':
                return

            try:
                if compressed is not None:
                    self.wfile.write(compressed)
                    return
                if compressible and file_size <= 131072:
                    raw_cached = _raw_asset(path, st.st_mtime_ns, file_size)
                    if raw_cached is not None:
                        self.wfile.write(raw_cached)
                        self.wfile.flush()
                        return
                with open(path, 'rb') as f:
                    # 热更新时文件可能在 stat 后变长或变短，不能污染下一条 HTTP 响应。
                    remaining = file_size
                    while remaining:
                        chunk = f.read(min(65536, remaining))
                        if not chunk:
                            self.close_connection = True
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
                self.wfile.flush()
            except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
                self.close_connection = True

    def _handle_audio_stream(self):
        """在线音频流式代理：边从上游下载边转发给浏览器（首包不必等整首下载完）。

        浏览器首次请求通常带 Range: bytes=0-，我们实时回源并边读边写响应，
        使 canplay 在得到开头若干字节即触发，避免此前"整首落盘后才返回"的秒级冷启动。
        - 首次从头拉取（bytes=0-）时同时写 .tmp 缓存，完整读完才 replace 为正式缓存。
        - seek / 中途接续（Range > 0）若本地缓存不完整，则实时回源对应区间，不依赖本地文件。
        - 本地缓存已完整存在时，直接走 _serve_file_with_range（秒开且支持拖拽）。
        """
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        target_url = params.get('url', [''])[0]
        song_id = params.get('songId', [''])[0]
        # nc=1 (no-cache)：前端播放失败重试时强制绕过全部本地缓存（完整缓存+.tmp残片），
        # 直接回源重新拉流，杜绝"旧残片/旧URL反复导致连续play失败"的循环
        no_cache = params.get('nc', [''])[0] == '1'
        if target_url and not _valid_http_url(target_url):
            self._send_json_response({'error': 'invalid url'}, 400)
            return
        if not target_url or not song_id:
            self.send_error(400, "Missing url or songId")
            return

        clean_id = _stream_cache_id(song_id, target_url)
        cache_path = os.path.join(local_music_server.AUDIO_CACHE_DIR, f"{clean_id}.mp3")

        range_header = self.headers.get('Range') or 'bytes=0-'
        if not re.fullmatch(r'bytes=(?:[0-9]{1,20}-[0-9]{0,20}|-[0-9]{1,20})', range_header, re.I):
            self._send_json_response({'error': 'invalid range'}, 400)
            return
        opener = getattr(self, '_audio_open', urllib.request.urlopen)
        if not no_cache:
            with _cached_audio_reader(clean_id, cache_path, target_url) as cached:
                if cached:
                    self._serve_file_with_range(cache_path, content_type=cached[1])
                    return

        headers = {'User-Agent': UA_DESKTOP, 'Accept': '*/*', 'Range': range_header}
        if 'qq.com' in urllib.parse.urlparse(target_url).netloc.lower():
            headers['Referer'] = 'https://y.qq.com/'

        resp = out = None
        is_writer = handoff = headers_sent = False
        head_only = getattr(self, 'command', '') == 'HEAD'
        try:
            try:
                resp = _open_audio_response(target_url, headers, opener)
            except urllib.error.HTTPError as exc:
                # 仅首个请求可转发有效的 416，续传失败时不能再写响应头。
                cr = (exc.headers or {}).get('Content-Range', '').strip()
                if exc.code != 416 or not re.fullmatch(r'bytes \*/[0-9]+', cr, re.I):
                    raise
                self.send_response(416)
                self.send_header('Content-Range', cr)
                self.send_header('Content-Length', '0')
                headers_sent = True
                self.end_headers()
                return
            # 原生播放器根据首块的 206 决定是否继续按块读取。上游忽略 Range 时
            # 必须透传完整 200，否则下一块会从不支持随机访问的上游读到错误位置。
            native_full = (resp.status == 200 and range_header.lower().startswith('bytes=0-')
                           and self.headers.get('X-Aria-Range-Probe') == '1')
            start, stop, total = _audio_response_span(resp, 'bytes=0-' if native_full else range_header)
            if (total or stop or 0) > _MAX_AUDIO:
                raise ValueError('audio too large')
            ctype = _sanitize_audio_ctype(target_url, resp.headers.get('Content-Type', ''))
            etag = resp.headers.get('ETag', '')
            validator = 'ETag' if etag and not etag.startswith('W/') else 'Last-Modified'
            version = resp.headers.get(validator)

            # 只有完整的 0..total 响应才可当 writer。有限前缀、后缀和未知长度都只转发。
            if not head_only and start == 0 and total is not None and total > 10240 and stop == total:
                is_writer = _try_claim_writer(clean_id, start, cache_path)
                if is_writer:
                    try:
                        out = open(cache_path + '.tmp', 'wb')
                    except OSError:
                        dbg(f"[{clean_id}] 无法打开音频缓存，仅转发")

            partial = resp.status == 206 or stop != total
            self.send_response(206 if partial else 200)
            self.send_header('Content-Type', ctype)
            if partial:
                self.send_header('Content-Range', f"bytes {start}-{stop - 1}/{total or '*'}")
            if stop is not None:
                self.send_header('Content-Length', str(stop - start))
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Access-Control-Allow-Headers', '*')
            self.send_header('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges')
            headers_sent = True
            self.end_headers()
            if head_only:
                return

            # cursor 始终是下一字节在原曲中的绝对位置，并非已转发字节数。
            cursor, retries = start, 0
            exhausted = False
            while stop is None or cursor < stop:
                try:
                    size = 65536 if stop is None else min(65536, stop - cursor)
                    chunk = b'' if exhausted else resp.read(size)
                except http.client.IncompleteRead as exc:
                    # 分块传输中断时，partial 仍是本次读到的有效前缀。消费后再续传。
                    chunk = exc.partial
                    exhausted = True
                except ConnectionError:
                    chunk = b''  # 上游提前断开；从上次完整收到的位置重试
                if not chunk:
                    if total is None or retries >= 3:
                        break
                    retries += 1
                    with suppress(Exception):
                        resp.close()
                    resp = None
                    retry = dict(headers, Range=f'bytes={cursor}-{stop - 1}')
                    if version:
                        retry['If-Range'] = version
                    resp = _open_audio_response(target_url, retry, opener)
                    exhausted = False
                    if (resp.status != 206
                            or _audio_response_span(resp, retry['Range']) != (cursor, stop, total)
                            or (version and resp.headers.get(validator, version) != version)):
                        raise ValueError('mismatched audio continuation')
                    continue

                if stop is not None and len(chunk) > stop - cursor:
                    raise ValueError('audio response exceeded declared range')
                cursor += len(chunk)
                if cursor > _MAX_AUDIO:
                    raise ValueError('audio too large')
                if out is not None:
                    try:
                        # read 已消费了本块，必须先写缓存，不能等客户端 write/flush 成功。
                        out.write(chunk)
                    except OSError:
                        with suppress(OSError):
                            out.close()
                        out = None  # 缓存失败不应中断播放
                try:
                    self.wfile.write(chunk)
                    self.wfile.flush()
                except OSError:
                    self.close_connection = True
                    if out is not None and cursor < total and not exhausted:
                        _launch_bg_audio_download(clean_id, cache_path, out, resp, total, target_url, ctype)
                        handoff = True  # 仅在线程启动成功后放弃所有权
                        return
                    break  # 最后一块已写入时直接在前台晋升

            if stop is not None and cursor != stop:
                self.close_connection = True  # 不能让下一条 HTTP 响应混进未送满的音频体
            elif out is not None:
                out.close()
                out = None
                _promote_audio_cache(clean_id, cache_path, total, target_url, ctype)
            dbg(f"[{clean_id}] Range='{range_header}' pos={cursor}/{stop} total={total} writer={is_writer}")
        except Exception as e:
            dbg(f"[{clean_id}] 音频转发中断({type(e).__name__})")
            if headers_sent:
                self.close_connection = True  # 头已发出，不可在音频中追加第二个错误响应
            else:
                with suppress(OSError):
                    self.send_error(502, 'Failed to stream audio')
        finally:
            if not handoff:
                if resp is not None:
                    with suppress(Exception):
                        resp.close()
                if out is not None:
                    with suppress(OSError):
                        out.close()
                if is_writer:
                    _release_audio_writer(clean_id, cache_path)

    def _handle_audio_check(self):
        """在线音频播放性校验：本地有完整缓存直接 ok；否则探测目标URL首块（读2KB即断）"""
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        target_url = params.get('url', [''])[0]
        song_id = params.get('songId', [''])[0]
        referer = params.get('referer', [''])[0]
        if (target_url and not _valid_http_url(target_url)) or _CONTROL.search(referer):
            self._send_json_response({'ok': False, 'err': 'invalid audio request'})
            return

        if not target_url:
            self._send_json_response({'ok': False, 'err': 'missing url'})
            return

        result = None
        if song_id:
            clean_id = _stream_cache_id(song_id, target_url)
            cache_path = os.path.join(local_music_server.AUDIO_CACHE_DIR, f"{clean_id}.mp3")
            cached = _cached_audio_info(cache_path, target_url)
            if cached:
                result = {'ok': True, 'cached': True, 'total': cached[0]}

        if result is None:
            extra = {'Referer': referer} if referer else None
            result = _probe_audio_url(target_url, extra)
        # 试听预览判定：期望整曲时长 + 探测到 total 明显过短 → 视为不可播，让前端回退其他源
        expected_sec = params.get('expectedSec', [''])[0]
        if result.get('ok') and expected_sec:
            try:
                if _is_preview_probe(result, int(float(expected_sec))):
                    result['ok'] = False
                    result['preview'] = True
            except Exception:
                pass
        self._send_json_response(result)

    def _handle_migu(self):
        """咪咕音乐源：/api/migu/search 搜索 / /api/migu/url 取链（官方接口+免登录兜底）"""
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)

        if self.path.startswith('/api/migu/search'):
            keyword = (params.get('keyword', [''])[0] or '').strip()
            if not keyword:
                self._send_json_response({'ok': False, 'err': 'missing keyword'})
                return
            q = urllib.parse.urlencode({
                'text': keyword, 'pageNo': 1, 'pageSize': 20, 'isCopyright': 1, 'sort': 1,
                'searchSwitch': '{"song":1,"album":0,"singer":0,"tagSong":1,"mvSong":0,"bestShow":1}'})
            try:
                raw, _hh = _http_get_bytes(
                    'https://c.musicapp.migu.cn/v1.0/content/search_all.do?' + q,
                    _migu_headers())
                data = json.loads(raw.decode('utf-8'))
                results = (data.get('songResultData') or {}).get('result') or []
                songs = []
                for it in results:
                    try:
                        cid = str(it.get('contentId') or '')
                        cpr = str(it.get('copyrightId') or '')
                        if not cid or not cpr:
                            continue
                        songs.append({
                            'contentId': cid,
                            'copyrightId': cpr,
                            'name': it.get('name') or it.get('songName') or '',
                            'singer': '/'.join(s.get('name', '') for s in (it.get('singers') or []) if isinstance(s, dict)),
                            'album': it.get('albumName') or '',
                        })
                    except Exception:
                        continue
                print(f"[Migu] search '{keyword}' -> {len(songs)} 首")
                self._send_json_response({'ok': True, 'songs': songs})
            except Exception as e:
                print(f"[Migu] search 失败: {type(e).__name__}")
                self._send_json_response({'ok': False, 'err': type(e).__name__})
            return

        # /api/migu/url
        content_id = (params.get('contentId', [''])[0] or '').strip()
        copyright_id = (params.get('copyrightId', [''])[0] or '').strip()
        if not content_id or not copyright_id:
            self._send_json_response({'ok': False, 'err': 'missing contentId/copyrightId'})
            return

        url = None
        quality = ''
        h2 = _migu_headers({'Content-Type': 'application/json;charset=UTF-8',
                            'birth': 'h5page', 'signature': '1'})
        for ft in ('HQ', 'SQ', 'ZQ24', 'PQ'):
            qp = urllib.parse.urlencode([
                ('contentId', content_id), ('copyrightId', copyright_id),
                ('resourceType', '2'), ('netType', '01'), ('toneFlag', ft),
                ('scene', ''), ('lowerQualityContentId', content_id)])
            try:
                raw2, hh2 = _http_get_bytes(
                    'https://c.musicapp.migu.cn/strategy/listen-url/h5/v2.4?' + qp, h2)
                dj = _migu_decrypt(raw2, hh2)
                u = ((dj.get('data') or {}).get('url')) or ''
                if u:
                    st = _probe_audio_url(u)
                    if st.get('ok'):
                        url, quality = u, ft
                        break
                    print(f"[Migu] listen-url {ft} 有URL但探测失败: {st.get('status')} {st.get('err', '')[:80]}")
            except Exception as e2:
                print(f"[Migu] listen-url {ft} err: {type(e2).__name__}")

        # 免登录兜底模板（实测独立可播）
        if not url:
            fb = (f'https://app.pd.nf.migu.cn/MIGUM3.0/v1.0/content/sub/listenSong.do?channel=mx'
                  f'&copyrightId={copyright_id}&contentId={content_id}&toneFlag=PQ&resourceType=2'
                  f'&userId=15548614588710179085069&netType=00')
            st = _probe_audio_url(fb)
            if st.get('ok'):
                url, quality = fb, 'PQ-fallback'

        print(f"[Migu] url {content_id} -> {'OK ' + quality if url else 'FAILED'}")
        self._send_json_response({'ok': bool(url), 'url': url or '', 'quality': quality})

    def _handle_qq_resolve(self):
        """QQ音乐解析池：多API竞速 + 分层降级 + 防试听校验 + 15min缓存（详见 qq_resolver.py）"""
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        if params.get('stats', [''])[0] == '1':
            self._send_json_response({'ok': True, 'health': qq_resolver.stats(),
                                      'cache_size': len(qq_resolver._CACHE)})
            return
        mid = (params.get('mid', [''])[0] or '').strip()
        quality = (params.get('q', [''])[0] or '').strip()
        # skip_cache=1：播放失败重试时前端强制重新解析（服务端成功后会写入新缓存）
        skip_cache = params.get('skip_cache', [''])[0] == '1'
        try:
            dur = float(params.get('dur', ['0'])[0] or 0)
            if not math.isfinite(dur) or dur < 0:
                dur = 0.0
        except ValueError:
            dur = 0.0
        if not mid:
            self._send_json_response({'ok': False, 'err': 'missing mid'})
            return
        result = qq_resolver.resolve(mid, dur=dur or None, quality=quality or None,
                                     skip_cache=skip_cache)
        self._send_json_response(result)

    def _handle_qq_mid(self):
        """数字 songid -> songmid，避免缺 mid 的 QQ 曲目被迫依赖公网 vkeys 才调得到自建服务。"""
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        songid = (params.get('id', [''])[0] or params.get('songid', [''])[0] or '').strip()
        if not songid:
            self._send_json_response({'ok': False, 'err': 'missing id'})
            return
        try:
            mid = _qq_song_mid(songid)
            if mid:
                self._send_json_response({'ok': True, 'mid': mid, 'id': str(songid)})
            else:
                self._send_json_response({'ok': False, 'err': 'mid_not_found'})
        except Exception as e:
            self._send_json_response({'ok': False, 'err': type(e).__name__})

    def _handle_qq_lyric(self):
        """QQ 逐字歌词 + 翻译 + 罗马音（解密实现见 qq_qrc.py）。

        GET /api/qq/lyric?mid=<songmid>[&songid=<数字id>]

        ★ 与 selfhost 的 QQ vendor 是两条路，别合并：vendor /getLyric 只有普通
          LRC（翻译恒空），逐字只在 lyric_download.fcg?lrctype=4 且是加密的。
        """
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        mid = (params.get('mid', [''])[0] or '').strip()
        songid = (params.get('songid', [''])[0] or '').strip()
        if not mid and not songid:
            self._send_json_response({'ok': False, 'err': 'missing mid'})
            return
        try:
            result = _qq_fetch_qrc(mid, songid)
        except Exception as e:
            result = {'ok': False, 'err': 'internal: %s' % type(e).__name__}
        self._send_json_response(result)

    def _handle_agg_resolve(self):
        """聚合跨源兜底：gdstudio 多源（酷我→网易）搜索+取链+校验（详见 agg_resolver.py）"""
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        if params.get('stats', [''])[0] == '1':
            self._send_json_response({'ok': True, 'health': agg_resolver.stats(),
                                      'cache_size': len(agg_resolver._CACHE)})
            return
        title = (params.get('title', [''])[0] or '').strip()
        artist = (params.get('artist', [''])[0] or '').strip()
        try:
            dur = float(params.get('dur', ['0'])[0] or 0)
            if not math.isfinite(dur) or dur < 0:
                dur = 0.0
        except ValueError:
            dur = 0.0
        if not title:
            self._send_json_response({'ok': False, 'err': 'missing title'})
            return
        result = agg_resolver.resolve_same_song(title, artist, exp_dur=dur or None)
        print(f"[Agg] {title} / {artist or '?'} -> "
              f"{'OK ' + result.get('provider', '') + ' ' + result.get('song', '') if result.get('ok') else result.get('err')}"
              f"{' [歌手不符]' if result.get('artist_mismatch') else ''}")
        self._send_json_response(result)

    def _handle_kuwo(self):
        """酷我独立源（gdstudio 通道，详见 agg_resolver.py）：
        /api/kuwo/search?word=<关键词>&num=<条数>
        /api/kuwo/url?id=<歌曲id>&q=<master|flac|320|128>
        /api/kuwo/pic?id=<歌曲id>"""
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        action = parsed.path.rsplit('/', 1)[-1]

        if action == 'search':
            word = (params.get('word', [''])[0] or '').strip()
            try:
                num = max(1, min(int(params.get('num', ['99'])[0] or 99), 99))   # gdstudio 实测上限 99
            except ValueError:
                num = 99
            try:
                page = max(1, int(params.get('page', ['1'])[0] or 1))    # 真实后端翻页
            except ValueError:
                page = 1
            if not word:
                self._send_json_response({'ok': False, 'err': 'missing word'})
                return
            try:
                items = agg_resolver.search_kuwo(word, num, page)
            except Exception as e:
                self._send_json_response({'ok': False, 'err': type(e).__name__})
                return
            # 归一化为前端搜索结果通用字段（与 vkeys 条目同构）；cover 来自 pic_id 拼接
            out = [{'song': it['name'], 'singer': it['artist'], 'id': str(it['id']),
                    'source': 'kuwo', 'interval': '',
                    'cover': it.get('cover', ''), 'album': it.get('album', '')} for it in items]
            print(f"[Kuwo] 搜索 '{word}' -> {len(out)} 条")
            self._send_json_response({'ok': True, 'list': out})
            return

        if action == 'url':
            sid = (params.get('id', [''])[0] or '').strip()
            quality = (params.get('q', [''])[0] or '').strip()
            if not sid:
                self._send_json_response({'ok': False, 'err': 'missing id'})
                return
            result = agg_resolver.resolve_kuwo_song(sid, quality=quality or None)
            print(f"[Kuwo] 取链 {sid}(q={quality or 'auto'}) -> "
                  f"{'OK br=' + str(result.get('quality')) if result else '未命中'}")
            self._send_json_response(result or {'ok': False, 'err': 'no_url'})
            return

        if action == 'pic':
            sid = (params.get('id', [''])[0] or '').strip()
            url = agg_resolver.kuwo_pic(sid) if sid else ''
            self._send_json_response({'ok': bool(url), 'url': url})
            return

        if action == 'lyric':
            sid = (params.get('id', [''])[0] or '').strip()
            lrc = agg_resolver.kuwo_lyric(sid) if sid else ''
            self._send_json_response({'ok': bool(lrc), 'lrc': lrc})
            return

        if action == 'detail':
            sid = (params.get('id', [''])[0] or '').strip()
            detail = agg_resolver.kuwo_detail(sid) if sid else {'ok': False, 'err': 'missing id'}
            self._send_json_response(detail)
            return

        self._send_json_response({'ok': False, 'err': 'unknown action'})

    def _handle_selfhost(self, method, body=None):
        """自建音乐服务副进程代理：/api/selfhost/<platform>/<action>
        action: status | qr | check | logout | proxy(?path=<上游路径>)
        平台未 vendor / 端口被占用时均安全降级为 JSON 报错，不影响主服务。"""
        body = body or {}

        rest = self.path.split('/api/selfhost/', 1)[1].split('?', 1)[0]
        parts = [p for p in rest.split('/') if p]
        # 顶层状态：/api/selfhost/status（聚合三平台）
        if parts and parts[0] == 'status':
            self._send_json_response(selfhost_service.status_all())
            return
        if len(parts) < 2:
            self._send_json_response({'error': 'bad path'}, 400)
            return
        platform, action = parts[0], parts[1]
        if platform not in selfhost_service._SERVICES:
            self._send_json_response({'error': 'unknown platform'}, 404)
            return
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)

        if action == 'status':
            self._send_json_response(selfhost_service.status_all())
        elif action == 'config':
            if method == 'POST':
                if 'config' in body and not isinstance(body['config'], dict):
                    raise _BadRequest('invalid service configuration')
                restart = bool(body.get('restart'))
                cfg = body.get('config') if isinstance(body.get('config'), dict) else body
                self._send_json_response(
                    selfhost_service.set_service_config(platform, cfg, restart=restart))
            else:
                self._send_json_response({'ok': True, 'config': selfhost_service.get_service_config(platform)})
        elif action in ('start', 'restart'):
            self._send_json_response(
                selfhost_service.start_service(platform, restart=(action == 'restart')))
        elif action == 'qr':
            qr_type = None
            if platform == 'qq':
                qr_type = query.get('qr_type', [None])[0]
                try: qr_type = int(qr_type)
                except Exception: qr_type = None
            self._send_json_response(
                selfhost_service.get_login_qr(platform, qr_type=qr_type))
        elif action == 'check':
            key = body.get('key', {})
            if not isinstance(key, dict):
                raise _BadRequest('invalid login key')
            self._send_json_response(selfhost_service.poll_login(platform, key))
        elif action == 'checkin' and platform == 'kugou':
            sub = parts[2] if len(parts) > 2 else ''
            if sub == 'status':
                self._send_json_response(selfhost_service.kugou_checkin_status())
            else:
                self._send_json_response(selfhost_service.start_kugou_checkin())
        elif action == 'login' and platform == 'netease':
            mode = body.get('mode') or 'phone'
            self._send_json_response(
                selfhost_service.login_netease_account(platform, mode, body))
        elif action == 'login' and platform == 'kugou':
            # 手机号 + 短信验证码登录（绕过 v_type=38 那条路，见 selfhost_service 注释）
            self._send_json_response(
                selfhost_service.login_kugou_cellphone(
                    platform, body.get('mobile'), body.get('code')))
        elif action == 'captcha' and platform == 'kugou':
            mobile = body.get('mobile') or (query.get('mobile') or [''])[0]
            self._send_json_response(
                selfhost_service.kugou_send_captcha(platform, mobile))
        elif action == 'logout':
            self._send_json_response(selfhost_service.logout(platform))
        elif action == 'setcookie':
            self._send_json_response(
                selfhost_service.set_cookie(platform, body.get('cookie', '')))
        elif action == 'proxy':
            tpath = (query.get('path') or ['/'])[0]  # parse_qs 已解码外层参数
            status, parsed, raw = selfhost_service.proxy_drop_in(
                platform, method, tpath, body=(body if method == 'POST' else None))
            ctype = ('application/json; charset=utf-8'
                     if isinstance(parsed, (dict, list)) else 'text/plain; charset=utf-8')
            # ★ 错误路径必须回传响应体：_proxy_raw 失败时返回 (502, {'error': ...}, b'')，
            #   raw 为空 —— 若照旧只写 raw，客户端只拿到「502 + 0 字节」，前端只能报
            #   "HTTP 502" 而看不到「副进程未运行」这类真正原因（实测就是这样）。
            body_bytes = raw
            if not body_bytes:
                if isinstance(parsed, (dict, list)):
                    body_bytes = json.dumps(parsed, ensure_ascii=False).encode('utf-8')
                elif isinstance(parsed, str):
                    body_bytes = parsed.encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(body_bytes)))
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(body_bytes)
        else:
            self._send_json_response({'error': 'unknown action'}, 404)

    @_guard_request
    def do_POST(self, data, raw):
        path = self.path.partition('?')[0]
        if path == '/api/local-music/open-external':
            audio = _external_path(data.get('path'))
            if not audio:
                return self._send_json_response({'ok': False, 'err': 'invalid audio file'}, 400)
            return self._send_json_response({'ok': True, 'item': _queue_external(audio)})
        if path == '/api/update/download':
            return self._send_json_response(_UPDATER.download())
        if path == '/api/update/cancel':
            return self._send_json_response(_UPDATER.cancel())
        if path == '/api/update/launch':
            result = _UPDATER.launch()
            try:
                self._send_json_response(result)
            finally:
                if result.get('launched'):
                    self._shutdown_later()
            return
        if self.path.startswith('/api/remote/'):
            remote_bus.handle(self)
            return
        # 一起听 · 共振空间房间总线：/api/room/*
        if self.path.startswith('/api/room/'):
            room_bus.handle(self)
            return
        # 自建音乐服务副进程：/api/selfhost/<platform>/<action>
        if self.path.startswith('/api/selfhost/'):
            self._handle_selfhost('POST', data)
            return
        # 全 11 平台按需音源中心：/api/sources/<platform>/<action>
        if self.path.startswith('/api/sources/'):
            extra_sources.handle_http(self, 'POST')
            return
        # 本地轻量 GPU 音频 AI 侧车 (<=180MB VRAM)：/api/ai-audio/*
        if self.path.startswith('/api/ai-audio/'):
            # 已运行的音频服务也可能被另一个端口的主服务复用。相对路径属于本次请求。
            audio_url = data.get('audioUrl')
            if isinstance(audio_url, str) and audio_url.startswith('/'):
                data['audioUrl'] = f'http://127.0.0.1:{PORT}{audio_url}'
                raw = json.dumps(data, ensure_ascii=False).encode('utf-8')
            self._proxy_ai_audio('POST', raw or b'{}')
            return
        # 启动屏外观主题快照落盘：供 Tauri 启动屏 (tauri://localhost) 读取，消除跨源失配
        if self.path == '/api/mods/splash':
            snap = data
            try:
                os.makedirs(os.path.join(_PROJECT_DIR, 'cache'), exist_ok=True)
                sp_path = os.path.join(_PROJECT_DIR, 'cache', 'splash_theme.json')
                if isinstance(snap, dict) and snap.get('modId'):
                    with open(sp_path, 'w', encoding='utf-8') as f:
                        json.dump(snap, f, ensure_ascii=False, indent=2)
                elif os.path.isfile(sp_path):
                    os.remove(sp_path)
            except Exception:
                pass
            self._send_json_response({'ok': True})
            return
        # 零服务器模组市场与本地模组管理器：/api/mods/<action>
        if self.path.startswith('/api/mods/'):
            mods_manager.handle_http(self, 'POST')
            return
        # 按需扩展包与 AI 模型管理器：/api/addons/<action>
        if self.path.startswith('/api/addons/'):
            addons_manager.handle_http(self, 'POST', data)
            return

        if self.path.startswith('/api/local-music/'):
            _check_music_files(self.path, data)
        if self.path in ('/api/local-music/upload', '/api/audio/recognize') and 'filename' in data:
            _local_child(local_music_server.LOCAL_MUSIC_DIR, data['filename'])
        if self.path in ('/api/font/delete', '/api/font/save'):
            _local_child(local_music_server.FONT_DIR, data.get('fileName'))
        if self.path == '/api/local-music/upload':
            result = local_music_server.handle_upload(data)
            self._send_json_response(result)
        elif self.path == '/api/audio/ensure-shazam':
            threading.Thread(target=_ensure_shazam_sidecar, kwargs={'wait_ready': False}, daemon=True, name='shazam-lazy').start()
            self._send_json_response({'ok': True})
        elif self.path == '/api/audio/recognize':
            # 听歌识曲全流程（按需唤醒 18089 Shazam 声学指纹 → Vosk 语音转写+歌词反查 → ID3/文件名回退）
            _ensure_shazam_sidecar(wait_ready=True)
            result = local_music_server.handle_recognize_raw_audio(data)
            self._send_json_response(result)
        elif self.path == '/api/local-music/recognize':
            _ensure_shazam_sidecar(wait_ready=True)
            result = local_music_server.handle_recognize_song(data)
            self._send_json_response(result)
        elif self.path == '/api/local-music/save':
            _prepare_cover(data)
            result = local_music_server.handle_save_song(data)
            self._send_json_response(result)
        elif self.path == '/api/local-music/upload-custom-lrc':
            result = local_music_server.handle_upload_custom_lrc(data)
            self._send_json_response(result)
        elif self.path == '/api/local-music/delete':
            result = local_music_server.handle_delete_song(data)
            self._send_json_response(result)
        elif self.path == '/api/font/save':
            result = local_music_server.handle_save_font(data)
            self._send_json_response(result)
        elif self.path == '/api/font/delete':
            result = local_music_server.handle_delete_font(data)
            self._send_json_response(result)
        elif self.path == '/api/config/save':
            result = local_music_server.save_user_config(data)
            self._send_json_response(result)
        elif self.path == '/api/recognize/cache':
            result = local_music_server.save_recognize_cache(data)
            self._send_json_response(result)
        elif self.path == '/api/audio/cleanup':
            keep_id = data.get('keepId')
            local_music_server.cleanup_audio_cache(keep_id)
            self._send_json_response({'success': True})
        else:
            self.send_error(404, "API endpoint not found")

    def _proxy_ai_audio(self, method, body=None):
        """按需拉起本地轻量 GPU 音频 AI 侧车 (127.0.0.1:18090, <=180MB VRAM) 并转发请求。"""
        if not _ensure_ai_audio_worker(wait_ready=True):
            self._send_json_response({
                'ok': False,
                'error': '本地 AI 音频引擎未能启动，请检查 Python / numpy 或运行 scripts/setup-ai-audio.bat',
            }, status_code=503)
            return
        sub = self.path[len('/api/ai-audio'):]
        target = f'http://127.0.0.1:{_AI_AUDIO_PORT}{sub}'
        headers = {'Content-Type': 'application/json; charset=utf-8'} if body else {}
        try:
            req = urllib.request.Request(target, data=body, headers=headers, method=method)
            try:
                response = port_utils._LOCAL_OPENER.open(req, timeout=180)
            except urllib.error.HTTPError as exc:
                response = exc
            with response as resp:
                raw = port_utils.read_http_body(resp)
                ctype = resp.headers.get('Content-Type', 'application/json; charset=utf-8')
                if _CONTROL.search(ctype):
                    raise ValueError
                status = resp.getcode()
        except Exception:
            self._send_json_response({'ok': False, 'error': 'audio worker failed'}, status_code=502)
            return
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(raw)

    def _send_json_response(self, data, status_code=200):
        body = json.dumps(data, ensure_ascii=False, allow_nan=False).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        # ★ 禁止浏览器缓存 API 响应：无此头时 Chrome 会对 GET 做启发式缓存，
        #   扫码刷新拿到缓存旧码 → 显示旧码但轮询新 key → 扫码永远"等待"。
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.end_headers()
        if getattr(self, 'command', '') != 'HEAD':
            self.wfile.write(body)

    @_guard_request
    def do_OPTIONS(self):
        """处理 CORS 预检请求"""
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def _handle_proxy(self):
        target_url = urllib.parse.unquote(self.path.partition('/proxy?url=')[2])
        if not _valid_http_url(target_url):
            return self._send_json_response({'error': 'invalid proxy url'}, 400)
        origins = [v for k, v in self.headers.items() if k.lower() == 'origin']
        if origins and (len(origins) != 1 or not _valid_http_url(origins[0])
                        or not re.fullmatch(r'http://(?:localhost|127\.0\.0\.1)(?::[0-9]+)?', origins[0], re.I)):
            return self._send_json_response({'error': 'proxy origin rejected'}, 403)
        try:
            req = urllib.request.Request(target_url, headers={'User-Agent': UA_DESKTOP, 'Accept': '*/*'})
            with _open_http(req, timeout=15) as resp:
                content_type = resp.headers.get('Content-Type', 'text/plain; charset=utf-8')
                if _CONTROL.search(content_type):
                    raise ValueError
                content = port_utils.read_http_body(resp, _MAX_BODY)
        except urllib.error.HTTPError as exc:
            # 保留 AMLL 查询未命中的 200 空正文契约。
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Content-Length', '0')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('X-Proxy-Status', str(exc.code))
            self.end_headers()
            return
        except Exception:
            return self._send_json_response({'error': 'proxy request failed'}, 502)
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Access-Control-Allow-Origin', '*')
        # 远端 HTML/SVG 不应作为本机同源活动文档执行。
        self.send_header('Content-Security-Policy', "sandbox; default-src 'none'")
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        self.wfile.write(content)

    @classmethod
    def _rank_cache(cls, key, body=None):
        with cls._RANK_LOCK:
            now = time.monotonic()
            cache = cls._RANK_CACHE
            while cache and now - next(iter(cache.values()))[0] >= cls._RANK_CACHE_TTL:
                cache.popitem(last=False)
            if body is None:
                return cache.get(key)
            if len(body) <= cls._RANK_BYTES:
                cache[key] = (now, body)
                cache.move_to_end(key)
                size = sum(len(value) for _, value in cache.values())
                while len(cache) > cls._RANK_MAX or size > cls._RANK_BYTES:
                    size -= len(cache.popitem(last=False)[1][1])

    def _handle_rank(self):
        """音乐榜单代理：QQ/网易云 优先本地 vendor（时延最短），失败才回退外部 ygking/viki；
        酷狗直接本进程打 mobilecdnbj 官方接口（vendor 内部同源，此即最短路径）。
        服务端统一控制超时、UA、Referer，并把酷狗「HTML 裹 JSON」提取为纯 JSON。"""
        action = self.path.split('/api/rank/', 1)[1].split('?', 1)[0]
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        rid = (q.get('id') or [''])[0]
        KG_HDRS = {'User-Agent': ('Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) '
                                  'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'),
                   'Referer': 'http://m.kugou.com/'}
        _send_body = lambda body: (self.send_response(200),
                                   self.send_header('Content-Type', 'application/json; charset=utf-8'),
                                   self.send_header('Cache-Control', 'no-cache'),
                                   self.send_header('Content-Length', str(len(body))),
                                   self.send_header('Access-Control-Allow-Origin', '*'),
                                   self.end_headers(), self.wfile.write(body))
        # ★ 榜单结果服务端短缓存（90s）：连续进入/切源秒回，减轻 mobilecdnbj 冷启动抖动
        _ckey = action + '|' + rid
        _chit = self._rank_cache(_ckey)
        if _chit:
            _send_body(_chit[1])
            return
        try:
            # ★ vendor 优先：本地副进程（QQ 3200 / 网易云 3201）时延最短，先取；空才走外部
            if action == 'qq':
                _body = _rank_fallback_qq(rid)
                if len(_body) > 20:
                    _send_body(_body)
                    return
            elif action == 'ncm':
                _body = _rank_fallback_ncm(rid)
                if len(_body) > 20:
                    _send_body(_body)
                    return

            kg_rid = ''
            if action == 'qq':
                url = 'https://api.ygking.top/api/top'
                headers = {'User-Agent': UA_DESKTOP, 'Accept': 'application/json'}
            elif action == 'kugou':
                kg_rid = rid
                if kg_rid:
                    # 传入榜单 id：先取最新期号(vol)，再拉该期全量歌曲(最多 100 首)
                    vol_url = ('http://mobilecdnbj.kugou.com/api/v3/rank/vol?ranktype=2&plat=0'
                               f'&rankid={urllib.parse.quote(kg_rid)}&with_res_tag=1')
                    volid = ''
                    try:
                        vreq = urllib.request.Request(vol_url, headers=KG_HDRS)
                        with _open_http(vreq, timeout=20) as vresp:
                            vtxt = port_utils.read_http_body(vresp)
                        vs = vtxt.find(b'{')
                        ve = vtxt.rfind(b'}')
                        vol_obj = json.loads(vtxt[vs:ve + 1]) if (vs >= 0 and ve > vs) else {}
                        vol_list = (vol_obj.get('data', {}).get('info') or [])
                        if vol_list and vol_list[0].get('vols'):
                            volid = str(vol_list[0]['vols'][0].get('volid', ''))
                    except Exception:
                        volid = ''
                    url = ('http://mobilecdnbj.kugou.com/api/v3/rank/song?version=9108&ranktype=2&plat=0&pagesize=100'
                           '&area_code=1&page=1'
                           + (f'&volid={volid}' if volid else '')
                           + f'&rankid={urllib.parse.quote(kg_rid)}&with_res_tag=1')
                    headers = KG_HDRS
                else:
                    url = ('http://mobilecdnbj.kugou.com/api/v3/rank/list?version=9108&plat=0&showtype=2'
                           '&parentid=0&apiver=6&area_code=1&withsong=1&with_res_tag=1')
                    headers = KG_HDRS
            elif action == 'ncm':
                url = ('https://60s.viki.moe/v2/ncm-rank/list'
                       if not rid else f'https://60s.viki.moe/v2/ncm-rank/song/{urllib.parse.quote(rid)}')
                headers = {'User-Agent': UA_DESKTOP, 'Accept': 'application/json'}
            else:
                raise ValueError('unknown rank action')
            req = urllib.request.Request(url, headers=headers)
            # 网易云榜单歌曲端点在 60s.viki.moe 上慢且不稳：收紧到 25s，避免长时间转圈
            probe_to = 25 if (action == 'ncm' and rid) else 45
            body = b''
            for _rtry in range(2):
                try:
                    with _open_http(req, timeout=probe_to) as resp:
                        body = port_utils.read_http_body(resp)
                    break
                except Exception:
                        if _rtry == 1:
                            body = b''  # 主源彻底失败：留空交由下方 vendor 兜底
            if action == 'kugou':
                def _kg_extract(bd):
                    s = bd.find(b'{')
                    e = bd.rfind(b'}')
                    p = bd[s:e + 1] if (s >= 0 and e > s) else b'{}'
                    try:
                        o = json.loads(p)
                        if kg_rid:
                            inf = (o.get('data') or {}).get('info') or []
                            if not inf:
                                return b''
                            # ★ 附带真实歌曲总数 total（供前端卡片回填"500 首"等）
                            total = (o.get('data') or {}).get('total') or 0
                            return json.dumps({'code': 0, 'data': inf, 'total': total}).encode('utf-8')
                        return p  # p 已是剥好的 bytes，勿再 .encode()
                    except Exception:
                        return b''
                body = _kg_extract(body)
                # ★ 首请求为空（CDN 冷启动/限流）：立即补一次「不带 volid」的请求——
                #   无 volid 的 rank/song 同样返回最新一期（本地实测 data.info 100 首）
                if kg_rid and not body:
                    no_vol_url = ('http://mobilecdnbj.kugou.com/api/v3/rank/song?version=9108&ranktype=2&plat=0'
                                  '&pagesize=100&area_code=1&page=1'
                                  f'&rankid={urllib.parse.quote(kg_rid)}&with_res_tag=1')
                    try:
                        with _open_http(urllib.request.Request(no_vol_url, headers=KG_HDRS),
                                                    timeout=probe_to) as nr:
                            body = _kg_extract(port_utils.read_http_body(nr))
                    except Exception:
                        body = b''
                if not body:
                    body = json.dumps({'code': 0, 'data': []}).encode('utf-8')
            # 注：QQ/网易云的 vendor 已在函数开头优先尝试，外部路径仅作 vendor 空时兜底
            # ★ 只缓存有效响应：空/失败结果不缓存，避免上游抖动被"冻住"90 秒
            if len(body) > 4:
                self._rank_cache(_ckey, body)
        except Exception:
            if getattr(self, '_sent', False):
                raise
            body = b'{}'
        _send_body(body)

    def end_headers(self):
        self._sent = True
        # 为静态文件响应附加 CORS 头（避免重复写）
        if not self._has_cors:
            self.send_header('Access-Control-Allow-Origin', '*')
        # ★ 缓存控制：HTML 禁止缓存（no-store），JS/CSS 每次强制重验证（no-cache）。
        #   防止 WebView2/浏览器用陈旧 HTML 引用旧版本模块 URL，导致同一模块双实例。
        if not self._has_cache_control:
            try:
                path = self.path.split('?')[0].split('#')[0].lower()
                last = path.rsplit('/', 1)[-1]
                if path.endswith('.html') or path in ('/', '') or '.' not in last:
                    self.send_header('Cache-Control', 'no-store, must-revalidate')
                elif last.endswith(('.js', '.mjs', '.css')):
                    self.send_header('Cache-Control', 'no-cache')
            except Exception:
                pass
        # ★ HTTP/1.1 安全守卫：无 body 的状态码（1xx/204/304）允许继续复用长连接；
        #   其余响应若缺少 Content-Length（例如未知长度的上游音频转发流），必须显式
        #   Connection: close 并断开连接，否则浏览器会一直等待响应体结束而挂起。
        status = getattr(self, '_resp_status', 200)
        bodyless = (status in (204, 304)) or (100 <= status < 200) or (getattr(self, 'command', '') == 'HEAD')
        if self.protocol_version == 'HTTP/1.1' and not bodyless and not self._has_content_length:
            self.close_connection = True
            if not self._has_connection:
                self.send_header('Connection', 'close')
        super().end_headers()


class ReusableThreadingTCPServer(socketserver.ThreadingTCPServer):
    # Windows 的 SO_REUSEADDR 会允许多个进程同时绑定同一端口。
    allow_reuse_address = os.name != 'nt'
    daemon_threads = True
    # 启动期浏览器并发请求 350+ ES 模块，默认 backlog=5 会导致 Windows SYN 队列丢包重试卡顿
    request_queue_size = 128

    def server_bind(self):
        if os.name == 'nt':
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def get_request(self):
        conn, addr = super().get_request()
        with suppress(OSError):
            conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        return conn, addr


def _prewarm_selfhost_vendors():
    """自建服务 vendor 后台预启动：仅预热已启用且带已保存登录态（cookie）的平台，
    未登录平台按需拉起（首次打开设置/扫码/调用时自动启动），避免开机白占 150~250MB 空闲 Node 内存。"""
    try:
        import selfhost_service as _sh
        for _n in ('netease', 'kugou', 'qq'):
            try:
                has_login = bool((_sh._STATE[_n].cookie or '').strip())
                if has_login and _sh.is_platform_enabled(_n) and os.path.isdir(_sh._SERVICES[_n]['dir']):
                    _sh._ensure_running_async(_n)
            except Exception:
                pass
    except Exception:
        pass
    try:
        extra_sources.prewarm_enabled_extras()
    except Exception:
        pass


_SHAZAM_PROC = None
_SHAZAM_LOCK = threading.Lock()
_SIDECAR_EXIT = threading.Event()


_SHAZAM_PORT = int(os.environ.get('SHAZAM_PORT', '18089') or '18089')


def _ensure_shazam_sidecar(wait_ready=False):
    """按需拉起识曲 sidecar（默认 18089，冲突时自动顺延空闲端口；未打开识曲时 0 内存占用）：
    用同一套 node 解析（ARIA_NODE → runtime/node.exe → PATH），失败仅静默
    （识曲不可用，不影响主服务/自建三平台）。"""
    global _SHAZAM_PROC, _SHAZAM_PORT
    try:
        def _alive(p=None):
            return port_utils.probe_local_http(p or _SHAZAM_PORT, '/health', 'aria-recognize-node', timeout=0.8)

        if _alive():
            return True

        with _SHAZAM_LOCK:
            if _SIDECAR_EXIT.is_set():
                return False
            if _SHAZAM_PROC is None or _SHAZAM_PROC.poll() is not None:
                node = selfhost_service._find_node()
                if not node:
                    return False
                script = os.path.join(_PROJECT_DIR, 'scripts', 'shazam-server.mjs')
                if not os.path.isfile(script):
                    return False
                chosen, st = port_utils.find_available_port(
                    _SHAZAM_PORT, '127.0.0.1', max_offset=99,
                    exclude={PORT, _AI_AUDIO_PORT},
                    is_ours=lambda p: port_utils.probe_local_http(p, '/health', 'aria-recognize-node', timeout=0.5),
                )
                if st == 'ours':
                    _SHAZAM_PORT = chosen
                    return True
                if st == 'fallback':
                    print(f"[!] 识曲端口 {_SHAZAM_PORT} 被其他软件占用，已自动切换至空闲端口 {chosen}")
                _SHAZAM_PORT = chosen
                import subprocess as _sp
                env = dict(os.environ)
                env['SHAZAM_PORT'] = str(_SHAZAM_PORT)
                _ff = addons_manager.resolve_ffmpeg_bin()
                if _ff:
                    env['ARIA_FFMPEG'] = _ff
                if _SIDECAR_EXIT.is_set():
                    return False
                _SHAZAM_PROC = _sp.Popen(
                    [node, script], cwd=_PROJECT_DIR, shell=False, env=env,
                    stdout=_sp.DEVNULL, stderr=_sp.DEVNULL,
                    creationflags=getattr(_sp, 'CREATE_NO_WINDOW', 0),
                )

        if wait_ready:
            deadline = time.time() + 3.5
            while time.time() < deadline:
                if _alive():
                    return True
                time.sleep(0.15)
        return _alive()
    except Exception:
        return False


_AI_AUDIO_PROC = None
_AI_AUDIO_LOCK = threading.Lock()
_AI_AUDIO_PORT = int(os.environ.get('ARIA_AI_AUDIO_PORT', '18090') or '18090')


def _ensure_ai_audio_worker(wait_ready=True):
    """按需拉起轻量本地 GPU 音频 AI 侧车（默认 18090，冲突时自动顺延；<=180MB 显存红线，空闲自动退出归 0）。
    优先使用独立隔离环境 .venv-ai/Scripts/python.exe，回退当前 Python 解释器。"""
    global _AI_AUDIO_PROC, _AI_AUDIO_PORT
    try:
        def _alive(p=None):
            return port_utils.probe_local_http(p or _AI_AUDIO_PORT, '/health', 'aria-ai-audio-worker', timeout=0.8)

        if _alive():
            return True

        with _AI_AUDIO_LOCK:
            if _SIDECAR_EXIT.is_set():
                return False
            if _AI_AUDIO_PROC is None or _AI_AUDIO_PROC.poll() is not None:
                script = os.path.join(_PROJECT_DIR, 'scripts', 'ai_audio_worker.py')
                if not os.path.isfile(script):
                    return False
                chosen, st = port_utils.find_available_port(
                    _AI_AUDIO_PORT, '127.0.0.1', max_offset=99,
                    exclude={PORT, _SHAZAM_PORT},
                    is_ours=lambda p: port_utils.probe_local_http(p, '/health', 'aria-ai-audio-worker', timeout=0.5),
                )
                if st == 'ours':
                    _AI_AUDIO_PORT = chosen
                    return True
                if st == 'fallback':
                    print(f"[!] AI 音频侧车端口 {_AI_AUDIO_PORT} 被其他软件占用，已自动切换至空闲端口 {chosen}")
                _AI_AUDIO_PORT = chosen
                py_candidates = [
                    os.path.join(_PROJECT_DIR, '.venv-ai', 'Scripts', 'python.exe'),
                    os.path.join(_PROJECT_DIR, '.venv-ai', 'bin', 'python'),
                    '' if getattr(sys, 'frozen', False) else sys.executable,
                ]
                py_bin = next((p for p in py_candidates if p and os.path.isfile(p)), None)
                if not py_bin or _SIDECAR_EXIT.is_set():
                    return False  # 打包后的 sys.executable 是 server.exe，不能递归启动
                import subprocess as _sp
                env = dict(os.environ)
                env['ARIA_AI_AUDIO_PORT'] = str(_AI_AUDIO_PORT)
                # bind 时可能已经顺延，不能沿用启动前的环境值。
                env['ARIA_PORT'] = str(PORT)
                _AI_AUDIO_PROC = _sp.Popen(
                    [py_bin, script], cwd=_PROJECT_DIR, shell=False, env=env,
                    stdout=_sp.DEVNULL, stderr=_sp.DEVNULL,
                    creationflags=getattr(_sp, 'CREATE_NO_WINDOW', 0),
                )

        if wait_ready:
            deadline = time.time() + 6.0
            while time.time() < deadline:
                if _alive():
                    return True
                time.sleep(0.15)
        return _alive()
    except Exception:
        return False


# ==================== 进程退出清理 ====================
# ★ 关窗/退出后副进程残留是历史硬缺陷（node vendor 3100/3200/3201、shazam 18089
#   全部变孤儿，只能靠 StopAria.bat 手动清）。这里统一：任何正常退出路径都清干净。
_MAIN_HTTPD = None     # main() 里绑定后赋值，供 /api/shutdown 引用


def _shutdown_server_process():
    """网页版/桌面版后端退出时的统一清理：只停掉本进程拉起的 shazam / ai_audio 副进程，
    绝不误杀用户机器上其他软件。自建 vendor 由 selfhost_service.shutdown_all() 清理。"""
    _SIDECAR_EXIT.set()
    for lock, key in ((_SHAZAM_LOCK, '_SHAZAM_PROC'), (_AI_AUDIO_LOCK, '_AI_AUDIO_PROC')):
        if not lock.acquire(timeout=3):
            continue
        try:
            proc, globals()[key] = globals()[key], None
        finally:
            lock.release()
        selfhost_service._kill_proc_tree(proc)


def _graceful_exit():
    """/api/shutdown 触发的后台退出线程：清 shazam → 清自建与扩展 vendor → 强退。
    用 os._exit 兜底保证即使 serve_forever 尚未就绪也能退出；
    vendor 清理显式调用 shutdown_all()（内含 Windows 进程树 taskkill）。"""
    _shutdown_server_process()
    try:
        selfhost_service.shutdown_all(final=True)
    except Exception:
        pass
    try:
        extra_sources.shutdown_all()
    except Exception:
        pass
    os._exit(0)


atexit.register(_shutdown_server_process)


if __name__ == '__main__':
    # ★ 构建时间戳：取自 server.py 本身的最后修改时间，写入 version.json / build_info.json
    #   供 Web 端与 Tauri 桌面端并行读取与版本校验（隔离测试模式下跳过，避免污染工作区文件）
    if not os.environ.get('ARIA_USER_DATA_DIR', '').strip():
        try:
            from datetime import datetime as _dt
            _mtime = os.path.getmtime(os.path.abspath(__file__))
            _build_stamp = _dt.fromtimestamp(_mtime).strftime('%Y年%m月%d日 %H:%M:%S')
            _iso_stamp = _dt.fromtimestamp(_mtime).isoformat()
            _base_dir = _PROJECT_DIR

            _ver_info = {
                "build_time": _build_stamp,
                "timestamp": _iso_stamp,
                "server_version": SERVER_VERSION,
                "tauri_supported": True
            }
            for _fname in ('build_info.json', 'version.json'):
                try:
                    with open(os.path.join(_base_dir, _fname), 'w', encoding='utf-8') as _vf:
                        json.dump(_ver_info, _vf, ensure_ascii=False, indent=2)
                except Exception:
                    pass
        except Exception:
            _build_stamp = '未知'
    else:
        _build_stamp = '测试隔离'

    # 桌面壳已选好端口，若被抢占则停止启动，避免窗口和服务指向不同端口。
    httpd = port_utils.bind_server(
        ReusableThreadingTCPServer, LyricServerHandler, BIND_HOST, PORT,
        strict=os.environ.get('ARIA_STRICT_PORT') == '1',
    )
    if PORT != httpd.server_address[1]:
        print(f"[!] 端口 {PORT} 不可用，改用 {httpd.server_address[1]}")
        PORT = httpd.server_address[1]
    _MAIN_HTTPD = httpd

    # ★ 2026-11-29 内存优化：18089 识曲 sidecar 不再随启动常驻（省 ~20.5MB Node 内存），
    #   改为用户首次打开听歌识曲或调用 /api/audio/recognize 时按需拉起；退出时自动回收。

    # ★ 自建服务 vendor 后台预启动：仅预热已保存登录态的平台，未登录平台按需拉起
    threading.Thread(target=_prewarm_selfhost_vendors, daemon=True,
                     name='selfhost-prewarm').start()

    with httpd:
        print(f"{'=' * 50}")
        print(f"  歌词播放器本地服务器（含 CORS 代理 + Tauri 支持）")
        print(f"{'=' * 50}")
        print(f"  服务端构建时间: {_build_stamp}")
        print(f"  服务器地址:  http://127.0.0.1:{PORT}")
        print(f"  主界面地址:  http://localhost:{PORT}/index.html (模块化版)")
        print(f"  监听地址:    {BIND_HOST}:{PORT}")
        if LAN_MODE:
            print()
            print(f"  [!] --lan 已开启：服务对整个局域网开放，同网段任何设备均可访问")
            print(f"      /proxy、/api/selfhost/*（携带平台登录态）、/api/local-music/list、")
            print(f"      /api/config/load（含 AI Key 等配置）。仅在可信网络下使用。")
            print(f"      手机访问入口： http://{_lan_ip_hint() or '<本机局域网IP>'}:{PORT}/index.html")
        else:
            print(f"  仅本机可访问（需要手机/平板连接时加 --lan 参数重新启动）")
        print(f"  web 根目录:  {WEB_DIR}")
        if not os.path.isfile(os.path.join(WEB_DIR, 'index.html')):
            print(f"[警告] {WEB_DIR} 下找不到 index.html！")
            print(f"        请确认 web 文件夹与 server.exe 放在同一目录（绿色版整包解压）。")
            print(f"        若已整包解压仍报错，请重新解压 zip（推荐 7-Zip，勿用部分解压）。")
        print(f"{'=' * 50}")
        print(f"  按 Ctrl+C 停止服务器")
        print()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n服务器已停止")
            sys.exit(0)
