#!/usr/bin/env python3
"""
extra_sources.py — 全 11 平台统一音源注册表、按需副进程生命周期与零进程直连客户端
================================================================================
纯 Python 标准库实现（PyInstaller 绿色包友好），提供两类能力：

1. 全 11 平台开关与资源管控（关闭即杀进程树、默认关闭新增平台，避免后台占内存/CPU）：
   · 原三平台（netease / qq / kugou）：委托给 selfhost_service.py 管理进程与登录态；
   · 5 个 GitHub/本地按需 Node 侧车（仅在开启时启动，仅绑 127.0.0.1）：
       - bodian  (:3202) -> Mintcolour/bodian-music-api + scripts/bodian-server.mjs
       - qishui  (:3203) -> guowenye/qishui-api (Express 5)
       - ytmusic (:3204) -> LuanRT/YouTube.js + scripts/ytmusic-server.mjs
       - lx      (:3205) -> 洛雪自定义源沙箱宿主 scripts/lx-source-host.mjs（用户自导脚本）
       - spotify (:3206) -> spotify/spotify-web-api-ts-sdk + scripts/spotify-server.mjs
   · 3 个零后台进程纯 Python 直连源（0 MB 常驻进程开销）：
       - navidrome -> OpenSubsonic / Subsonic REST API
       - feiniu    -> 飞牛 NAS 音乐 (fnOS trim.music /music/api/v1)
       - apple     -> Apple Music Storefront API + iTunes 搜索 + TTML 逐字歌词

所有新增平台均严格使用本机 GitHub 仓库或用户自建服务端，不调用第三方公网在线源。
"""
import atexit
import base64
import hashlib
import json
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

import selfhost_service

if getattr(sys, 'frozen', False):
    PROJECT_DIR = os.path.dirname(sys.executable)
else:
    PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))

_USER_DATA_DIR_OVERRIDE = os.environ.get('ARIA_USER_DATA_DIR', '').strip()
_DATA_DIR = (
    os.path.abspath(_USER_DATA_DIR_OVERRIDE)
    if _USER_DATA_DIR_OVERRIDE
    else os.path.join(PROJECT_DIR, 'cache')
)
_CONFIG_PATH = os.path.join(_DATA_DIR, 'extra_sources_config.json')
_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
_START_WAIT = 14
_PROXY_TIMEOUT = 18

# ==================== 11 平台统一元数据目录 ====================
PLATFORM_ORDER = (
    'netease', 'kugou', 'qq', 'bodian',
    'ytmusic', 'spotify', 'qishui', 'apple',
    'feiniu', 'lx', 'navidrome',
)

PLATFORM_META = {
    'netease': {
        'id': 'netease', 'label': '网易云音乐', 'kind': 'core', 'port': 3201,
        'zeroProcess': False, 'group': 'main',
        'repo': 'nooblong/NeteaseCloudMusicApiBackup',
        'caps': '搜索 · 逐字歌词 · 日推 · 热门歌单 · 云端歌单 · 高音质播放',
    },
    'kugou': {
        'id': 'kugou', 'label': '酷狗音乐', 'kind': 'core', 'port': 3100,
        'zeroProcess': False, 'group': 'main',
        'repo': 'MakcRe/KuGouMusicApi',
        'caps': '搜索 · KRC 逐字歌词 · 日推 · 热门歌单 · 签到领 VIP',
    },
    'qq': {
        'id': 'qq', 'label': 'QQ 音乐', 'kind': 'core', 'port': 3200,
        'zeroProcess': False, 'group': 'main',
        'repo': 'sansenjian/qq-music-api',
        'caps': '搜索 · 逐字歌词 · 日推 · 热门歌单 · 高音质播放',
    },
    'bodian': {
        'id': 'bodian', 'label': '波点音乐', 'kind': 'node', 'port': 3202,
        'zeroProcess': False, 'group': 'main',
        'repo': 'Mintcolour/bodian-music-api',
        'vendorDir': os.path.join(PROJECT_DIR, '_eval', 'bodian-music-api'),
        'script': os.path.join(PROJECT_DIR, 'scripts', 'bodian-server.mjs'),
        'caps': '搜索 · AWLRC 逐字歌词 · 扫码登录 · 歌单 · 音频直链',
    },
    'ytmusic': {
        'id': 'ytmusic', 'label': 'YouTube Music', 'kind': 'node', 'port': 3204,
        'zeroProcess': False, 'group': 'main',
        'repo': 'LuanRT/YouTube.js',
        'vendorDir': os.path.join(PROJECT_DIR, '_eval', 'ytmusic-api'),
        'script': os.path.join(PROJECT_DIR, 'scripts', 'ytmusic-server.mjs'),
        'caps': '搜索 · 歌词 · 音频流代理 · 歌单（支持 HTTP 代理与 Cookie）',
    },
    'spotify': {
        'id': 'spotify', 'label': 'Spotify', 'kind': 'node', 'port': 3206,
        'zeroProcess': False, 'group': 'main',
        'repo': 'spotify/spotify-web-api-ts-sdk',
        'vendorDir': os.path.join(PROJECT_DIR, '_eval', 'spotify-api'),
        'script': os.path.join(PROJECT_DIR, 'scripts', 'spotify-server.mjs'),
        'caps': '搜索 · 同步歌词 · 歌单 · 试听（全曲需自备 Premium/librespot）',
    },
    'qishui': {
        'id': 'qishui', 'label': '汽水音乐', 'kind': 'node_qishui', 'port': 3203,
        'zeroProcess': False, 'group': 'main',
        'repo': 'guowenye/qishui-api',
        'vendorDir': os.path.join(PROJECT_DIR, '_eval', 'qishui-api'),
        'script': os.path.join(PROJECT_DIR, '_eval', 'qishui-api', 'app.js'),
        'caps': '搜索 · 推荐歌单 · 歌词 · 抖音扫码 · 本地 AES-CTR 解密播放',
    },
    'apple': {
        'id': 'apple', 'label': 'Apple Music', 'kind': 'python', 'port': 0,
        'zeroProcess': True, 'group': 'main',
        'repo': 'Apple Storefront API + MusicKit JS',
        'caps': '零后台进程 · 目录搜索 · 试听 · 逐字 TTML 歌词（完整播放需 Token）',
    },
    'feiniu': {
        'id': 'feiniu', 'label': '飞牛音乐', 'kind': 'python', 'port': 0,
        'zeroProcess': True, 'group': 'main',
        'repo': 'MaYunFei/mygo-music-feiniu (协议适配)',
        'caps': '零后台进程 · 直连飞牛 NAS 曲库 · 歌单 · 歌词 · 无损原流播放',
    },
    'lx': {
        'id': 'lx', 'label': '洛雪音源', 'kind': 'node', 'port': 3205,
        'zeroProcess': False, 'group': 'main',
        'repo': 'lyswhut/lx-music-desktop (自定义源协议宿主)',
        'vendorDir': os.path.join(PROJECT_DIR, 'scripts'),
        'script': os.path.join(PROJECT_DIR, 'scripts', 'lx-source-host.mjs'),
        'caps': '本地 vm 沙箱运行用户自行导入的 .js 音源脚本（Aria 不内置第三方脚本）',
    },
    'navidrome': {
        'id': 'navidrome', 'label': 'Navidrome', 'kind': 'python', 'port': 0,
        'zeroProcess': True, 'group': 'server',
        'repo': 'navidrome/navidrome (OpenSubsonic API)',
        'caps': '零后台进程 · 直连自建 Subsonic/OpenSubsonic 音乐服务器 · 歌词与原流',
    },
}

_DEFAULT_EXTRA_CFG = {
    'bodian': {'enabled': False},
    'qishui': {'enabled': False, 'sessionid': '', 'cookie': ''},
    'ytmusic': {'enabled': False, 'proxy': '', 'cookie': '', 'lang': 'zh-CN', 'location': 'US'},
    'lx': {'enabled': False},
    'spotify': {'enabled': False, 'clientId': '', 'clientSecret': '', 'accessToken': '', 'spDc': '', 'market': 'US', 'proxy': ''},
    'apple': {'enabled': False, 'storefront': 'cn', 'developerToken': '', 'mediaUserToken': ''},
    'feiniu': {'enabled': False, 'serverUrl': '', 'username': '', 'password': '', 'accessCode': '', 'token': '', 'user': None, 'deviceId': ''},
    'navidrome': {'enabled': False, 'serverUrl': '', 'username': '', 'password': ''},
}

_CFG = {k: dict(v) for k, v in _DEFAULT_EXTRA_CFG.items()}
_CFG_LOCK = threading.Lock()


class _ExtraProc:
    __slots__ = ('proc', 'alive', 'starting', 'err', 'port')

    def __init__(self, port):
        self.proc = None
        self.alive = False
        self.starting = False
        self.err = ''
        self.port = port


_PROCS = {
    pid: _ExtraProc(meta['port'])
    for pid, meta in PLATFORM_META.items()
    if meta['kind'] in ('node', 'node_qishui')
}
_PROC_LOCK = threading.Lock()

# Apple storefront 公共 token 短期缓存
_APPLE_TOKEN_CACHE = {'token': '', 'at': 0.0}
# Qishui 已解密音频短期缓存（支持 Range 拖拽，最多保留 8 首）
_QISHUI_AUDIO_CACHE = {}


# ==================== 配置持久化 ====================
def _load_cfg():
    try:
        with open(_CONFIG_PATH, 'r', encoding='utf-8') as f:
            raw = json.load(f)
        if isinstance(raw, dict):
            for k, defs in _DEFAULT_EXTRA_CFG.items():
                if isinstance(raw.get(k), dict):
                    merged = dict(defs)
                    merged.update(raw[k])
                    _CFG[k] = merged
    except Exception:
        pass


def _save_cfg():
    try:
        os.makedirs(os.path.dirname(_CONFIG_PATH), exist_ok=True)
        with open(_CONFIG_PATH, 'w', encoding='utf-8') as f:
            json.dump(_CFG, f, ensure_ascii=False, indent=2)
    except Exception:
        pass


_load_cfg()


def is_enabled(pid):
    if pid in selfhost_service._SERVICES:
        return selfhost_service.is_platform_enabled(pid)
    return bool((_CFG.get(pid) or {}).get('enabled', False))


def _is_installed(pid):
    meta = PLATFORM_META.get(pid)
    if not meta:
        return False
    if meta['kind'] == 'core':
        return os.path.isdir(selfhost_service._SERVICES[pid]['dir'])
    if meta['kind'] == 'python':
        return True
    if pid == 'lx':
        return os.path.isfile(meta['script'])
    vdir = meta.get('vendorDir') or ''
    script = meta.get('script') or ''
    if not (os.path.isdir(vdir) and os.path.isfile(script)):
        return False
    if pid in ('bodian', 'qishui', 'ytmusic', 'spotify'):
        return os.path.isdir(os.path.join(vdir, 'node_modules'))
    return True


# ==================== Node 侧车按需生命周期 ====================
def _probe_port(port):
    try:
        with _LOCAL_OPENER.open(f'http://127.0.0.1:{port}/health', timeout=1.0) as r:
            return r.status in (200, 404)
    except Exception:
        return False


def _probe_health_json(port):
    try:
        with _LOCAL_OPENER.open(f'http://127.0.0.1:{port}/health', timeout=1.2) as r:
            raw = r.read()
            return json.loads(raw.decode('utf-8'))
    except Exception:
        return None


def stop_extra_service(pid):
    st = _PROCS.get(pid)
    if not st:
        return
    with _PROC_LOCK:
        selfhost_service._kill_proc_tree(st.proc)
        st.proc = None
        st.alive = False
        st.starting = False


def ensure_extra_running(pid):
    if pid not in _PROCS:
        return False
    if not is_enabled(pid):
        _PROCS[pid].err = '平台未启用'
        return False
    meta = PLATFORM_META[pid]
    st = _PROCS[pid]
    if not _is_installed(pid):
        st.alive = False
        st.err = f'缺少本地仓库依赖（请运行 scripts/setup-vendors.bat 安装 {meta["repo"]}）'
        return False
    if st.alive and _probe_port(st.port):
        return True
    st.starting = True
    try:
        with _PROC_LOCK:
            if st.alive and _probe_port(st.port):
                st.err = ''
                return True
            node = selfhost_service._find_node()
            if not node:
                st.alive = False
                st.err = '未检测到 Node.js'
                return False
            env = dict(os.environ)
            env['PORT'] = str(st.port)
            env['HOST'] = '127.0.0.1'
            env['ARIA_VENDOR_HOST'] = '127.0.0.1'
            if _USER_DATA_DIR_OVERRIDE:
                env['ARIA_USER_DATA_DIR'] = _USER_DATA_DIR_OVERRIDE
            pcfg = _CFG.get(pid) or {}
            if pid == 'ytmusic':
                if pcfg.get('proxy'):
                    env['YTMUSIC_PROXY'] = str(pcfg['proxy'])
                else:
                    sys_proxies = urllib.request.getproxies() or {}
                    sp = sys_proxies.get('https') or sys_proxies.get('http') or ''
                    if sp:
                        env['ARIA_SYSTEM_PROXY'] = str(sp)
                if pcfg.get('cookie'):
                    env['YTMUSIC_COOKIE'] = str(pcfg['cookie'])
                if pcfg.get('lang'):
                    env['YTMUSIC_LANG'] = str(pcfg['lang'])
                if pcfg.get('location'):
                    env['YTMUSIC_LOCATION'] = str(pcfg['location'])
            elif pid == 'spotify':
                if pcfg.get('proxy'):
                    env['SPOTIFY_PROXY'] = str(pcfg['proxy'])
                else:
                    sys_proxies = urllib.request.getproxies() or {}
                    sp = sys_proxies.get('https') or sys_proxies.get('http') or ''
                    if sp:
                        env['ARIA_SYSTEM_PROXY'] = str(sp)
                if pcfg.get('clientId'):
                    env['SPOTIFY_CLIENT_ID'] = str(pcfg['clientId'])
                if pcfg.get('clientSecret'):
                    env['SPOTIFY_CLIENT_SECRET'] = str(pcfg['clientSecret'])
                if pcfg.get('accessToken'):
                    env['SPOTIFY_ACCESS_TOKEN'] = str(pcfg['accessToken'])
                if pcfg.get('spDc'):
                    env['SPOTIFY_SP_DC'] = str(pcfg['spDc'])
                if pcfg.get('market'):
                    env['SPOTIFY_MARKET'] = str(pcfg['market'])
            cwd = meta['vendorDir'] if meta['kind'] == 'node_qishui' else PROJECT_DIR
            if meta['kind'] == 'node_qishui':
                guard_abs = os.path.join(PROJECT_DIR, 'scripts', 'vendor-loopback-guard.cjs')
                if os.path.isfile(guard_abs):
                    prev = env.get('NODE_OPTIONS', '')
                    env['NODE_OPTIONS'] = f'{prev} --require ../../scripts/vendor-loopback-guard.cjs'.strip()
            selfhost_service._kill_proc_tree(st.proc)
            try:
                st.proc = subprocess.Popen(
                    [node, meta['script']],
                    cwd=cwd,
                    shell=False,
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
                )
            except Exception as e:
                st.alive = False
                st.err = f'启动进程失败：{e}'
                return False
        dead = time.time() + _START_WAIT
        while time.time() < dead:
            if _probe_port(st.port):
                st.alive = True
                st.err = ''
                return True
            if st.proc is not None and st.proc.poll() is not None:
                st.alive = False
                st.err = f'侧车启动后退出 (code={st.proc.poll()})'
                return False
            time.sleep(0.35)
        st.alive = False
        st.err = f'等待端口 :{st.port} 响应超时'
        return False
    finally:
        st.starting = False


def _ensure_extra_async(pid):
    st = _PROCS.get(pid)
    if not st or st.starting or not is_enabled(pid) or not _is_installed(pid):
        return
    st.starting = True

    def _run():
        try:
            ensure_extra_running(pid)
        except Exception as e:
            st.err = str(e)[:160]
        finally:
            st.starting = False

    threading.Thread(target=_run, daemon=True, name=f'extra-{pid}').start()


def prewarm_enabled_extras():
    """仅预热用户已显式开启的额外侧车；未开启的绝不启动，零资源占用。"""
    for pid in _PROCS:
        if is_enabled(pid) and _is_installed(pid):
            _ensure_extra_async(pid)


def shutdown_all():
    for pid in list(_PROCS.keys()):
        stop_extra_service(pid)


atexit.register(shutdown_all)


def _call_sidecar_json(pid, method, path_and_query, body=None, headers=None, timeout=_PROXY_TIMEOUT):
    if not ensure_extra_running(pid):
        return (502, {'ok': False, 'err': _PROCS[pid].err or f'{PLATFORM_META[pid]["label"]} 服务未运行'})
    port = _PROCS[pid].port
    url = f'http://127.0.0.1:{port}{path_and_query}'
    hdrs = {'Accept': 'application/json'}
    if headers:
        hdrs.update(headers)
    data = None
    if body is not None:
        hdrs['Content-Type'] = 'application/json'
        data = json.dumps(body, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with _LOCAL_OPENER.open(req, timeout=timeout) as r:
            raw = r.read()
            try:
                return (r.status, json.loads(raw.decode('utf-8')))
            except Exception:
                return (r.status, {'ok': False, 'raw': raw.decode('utf-8', 'replace')})
    except urllib.error.HTTPError as e:
        raw = e.read() if hasattr(e, 'read') else b''
        try:
            return (e.code, json.loads(raw.decode('utf-8')))
        except Exception:
            return (e.code, {'ok': False, 'err': f'HTTP {e.code}'})
    except Exception as e:
        return (502, {'ok': False, 'err': str(e)[:180]})


# ==================== 1. Navidrome (OpenSubsonic / Subsonic) ====================
def _norm_base_url(raw):
    s = str(raw or '').strip()
    if not s:
        return ''
    if not re.match(r'^https?://', s, re.I):
        s = 'http://' + s
    return s.rstrip('/')


def _navidrome_params(extra=None):
    c = _CFG['navidrome']
    user = str(c.get('username') or '').strip()
    pwd = str(c.get('password') or '')
    salt = secrets.token_hex(6)
    token = hashlib.md5((pwd + salt).encode('utf-8')).hexdigest()
    params = {
        'u': user,
        't': token,
        's': salt,
        'v': '1.16.1',
        'c': 'Aria',
        'f': 'json',
    }
    if extra:
        params.update(extra)
    return params


def _navidrome_call(endpoint, extra=None, timeout=12):
    base = _norm_base_url(_CFG['navidrome'].get('serverUrl'))
    if not base:
        return {'ok': False, 'err': '请先填写 Navidrome 服务器地址'}
    if not _CFG['navidrome'].get('username'):
        return {'ok': False, 'err': '请先填写 Navidrome 用户名与密码'}
    qs = urllib.parse.urlencode(_navidrome_params(extra))
    url = f'{base}/rest/{endpoint}.view?{qs}'
    req = urllib.request.Request(url, headers={'User-Agent': 'Aria/3.0'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            obj = json.loads(r.read().decode('utf-8'))
        sr = obj.get('subsonic-response') or {}
        if sr.get('status') != 'ok':
            err = (sr.get('error') or {}).get('message') or 'Subsonic 接口返回失败'
            return {'ok': False, 'err': str(err)}
        return {'ok': True, 'data': sr}
    except Exception as e:
        return {'ok': False, 'err': f'连接 Navidrome 失败：{str(e)[:140]}'}


def _navidrome_track(s):
    sid = str(s.get('id') or '').strip()
    title = str(s.get('title') or '').strip()
    if not sid or not title:
        return None
    artist = str(s.get('artist') or '未知歌手').strip()
    cov_id = str(s.get('coverArt') or sid).strip()
    return {
        'source': 'navidrome',
        'id': sid,
        'song': title,
        'singer': artist,
        'title': title,
        'artist': artist,
        'album': str(s.get('album') or '').strip(),
        'cover': f'/api/sources/navidrome/cover?id={urllib.parse.quote(cov_id)}' if cov_id else '',
        'interval': int(s.get('duration') or 0),
    }


def _navidrome_search(q, page=1, limit=30):
    offset = max(0, (page - 1) * limit)
    r = _navidrome_call('search3', {
        'query': q,
        'songCount': limit,
        'songOffset': offset,
        'artistCount': 0,
        'albumCount': 0,
    })
    if not r['ok']:
        return {'ok': False, 'list': [], 'err': r['err']}
    songs = ((r['data'].get('searchResult3') or {}).get('song')) or []
    out = [t for t in (_navidrome_track(x) for x in songs) if t]
    return {'ok': True, 'list': out, 'hasMore': len(out) >= limit}


def _navidrome_playlists():
    r = _navidrome_call('getPlaylists')
    if not r['ok']:
        return {'ok': False, 'list': [], 'err': r['err']}
    pls = ((r['data'].get('playlists') or {}).get('playlist')) or []
    out = []
    for p in pls:
        pid = str(p.get('id') or '').strip()
        if not pid:
            continue
        cov = str(p.get('coverArt') or '').strip()
        out.append({
            'source': 'navidrome',
            'id': pid,
            'title': str(p.get('name') or '未命名歌单'),
            'cover': f'/api/sources/navidrome/cover?id={urllib.parse.quote(cov)}' if cov else '',
            'creator': str(p.get('owner') or 'Navidrome'),
            'trackCount': int(p.get('songCount') or 0),
            'playCount': 0,
        })
    return {'ok': True, 'list': out}


def _navidrome_playlist_tracks(pid):
    r = _navidrome_call('getPlaylist', {'id': pid})
    if not r['ok']:
        return {'ok': False, 'list': [], 'err': r['err']}
    entries = ((r['data'].get('playlist') or {}).get('entry')) or []
    return {'ok': True, 'list': [t for t in (_navidrome_track(x) for x in entries) if t]}


def _ms_to_lrc(ms):
    total = max(0, int(ms or 0))
    m, rem = divmod(total, 60000)
    s, rem2 = divmod(rem, 1000)
    return f'[{m:02d}:{s:02d}.{rem2 // 10:02d}]'


def _navidrome_lyric(sid, title='', artist=''):
    r = _navidrome_call('getLyricsBySongId', {'id': sid})
    if r['ok']:
        ll = ((r['data'].get('lyricsList') or {}).get('structuredLyrics')) or []
        if ll:
            first = ll[0] or {}
            lines = first.get('line') or []
            if first.get('synced') and lines:
                lrc = '\n'.join(f'{_ms_to_lrc(ln.get("start"))}{ln.get("value", "")}' for ln in lines)
                return {'ok': True, 'lrc': lrc}
            text = '\n'.join(str(ln.get('value') or '') for ln in lines).strip()
            if text:
                return {'ok': True, 'lrc': text}
    if title:
        r2 = _navidrome_call('getLyrics', {'artist': artist, 'title': title})
        if r2['ok']:
            val = str(((r2['data'].get('lyrics') or {}).get('value')) or '').strip()
            if val:
                return {'ok': True, 'lrc': val}
    return {'ok': False, 'lrc': ''}


# ==================== 2. 飞牛音乐 (fnOS trim.music) ====================
def _feiniu_base():
    raw = _norm_base_url(_CFG['feiniu'].get('serverUrl'))
    return re.sub(r'/music/api/v1$', '', raw, flags=re.I).rstrip('/')


def _feiniu_headers():
    c = _CFG['feiniu']
    hdrs = {'Accept': 'application/json', 'User-Agent': 'Aria/3.0'}
    tok = str(c.get('token') or '').strip()
    if tok:
        hdrs['Cookie'] = tok if '=' in tok else f'music-token={tok}'
    ac = str(c.get('accessCode') or '').strip()
    if ac:
        hdrs['x-access-code'] = base64.b64encode(ac.encode('utf-8')).decode('ascii')
        hdrs['x-access-source'] = 'app'
    return hdrs


def _feiniu_login():
    c = _CFG['feiniu']
    base = _feiniu_base()
    user = str(c.get('username') or '').strip()
    pwd = str(c.get('password') or '')
    if not base:
        return {'ok': False, 'err': '请先填写飞牛音乐服务器地址'}
    if not user or not pwd:
        if c.get('token'):
            return {'ok': True, 'token': c['token']}
        return {'ok': False, 'err': '请填写飞牛音乐账号密码或手动 Token'}
    dev_id = str(c.get('deviceId') or '').strip()
    if not re.match(r'^[0-9a-f]{32}$', dev_id, re.I):
        dev_id = secrets.token_hex(16)
        c['deviceId'] = dev_id
    hdrs = _feiniu_headers()
    hdrs['Content-Type'] = 'application/json'
    body = json.dumps({
        'username': user,
        'password': hashlib.sha256(pwd.encode('utf-8')).hexdigest(),
        'deviceId': dev_id,
    }).encode('utf-8')
    req = urllib.request.Request(f'{base}/music/api/v1/user/password-login', data=body, headers=hdrs, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=12) as r:
            obj = json.loads(r.read().decode('utf-8'))
        if int(obj.get('code', -1)) != 0:
            return {'ok': False, 'err': str(obj.get('msg') or '飞牛音乐登录失败')}
        data = obj.get('data') or {}
        token = str(data.get('userToken') or '').strip()
        if not token:
            return {'ok': False, 'err': '飞牛音乐未返回登录令牌'}
        c['token'] = token
        uobj = data.get('user') or {}
        c['user'] = {'id': str(uobj.get('guid') or user), 'name': str(uobj.get('name') or user)}
        _save_cfg()
        return {'ok': True, 'token': token, 'user': c['user']}
    except Exception as e:
        return {'ok': False, 'err': f'连接飞牛音乐失败：{str(e)[:140]}'}


def _feiniu_call(path, query=None, method='GET', body=None):
    base = _feiniu_base()
    if not base:
        return {'ok': False, 'err': '请先配置飞牛音乐地址'}
    if not _CFG['feiniu'].get('token'):
        lr = _feiniu_login()
        if not lr['ok']:
            return lr
    qs = urllib.parse.urlencode({k: v for k, v in (query or {}).items() if v is not None and v != ''})
    url = f'{base}/music/api/v1{path}' + (f'?{qs}' if qs else '')
    hdrs = _feiniu_headers()
    raw_body = None
    if body is not None:
        hdrs['Content-Type'] = 'application/json'
        raw_body = json.dumps(body).encode('utf-8')
    req = urllib.request.Request(url, data=raw_body, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=14) as r:
            obj = json.loads(r.read().decode('utf-8'))
        if int(obj.get('code', -1)) != 0:
            return {'ok': False, 'err': str(obj.get('msg') or f'错误码 {obj.get("code")}')}
        return {'ok': True, 'data': obj.get('data') or {}}
    except Exception as e:
        return {'ok': False, 'err': f'飞牛音乐请求失败：{str(e)[:140]}'}


def _feiniu_track(t):
    guid = str(t.get('guid') or '').strip()
    title = str(t.get('title') or '').strip()
    if not guid or not title:
        return None
    alb = t.get('album') or {}
    cov_id = str(t.get('coverId') or alb.get('coverId') or '').strip()
    artists = t.get('artists') or []
    singer = ' / '.join(str(a.get('name') or '').strip() for a in artists if a.get('name')) or '未知歌手'
    return {
        'source': 'feiniu',
        'id': guid,
        'song': title,
        'singer': singer,
        'title': title,
        'artist': singer,
        'album': str(alb.get('name') or '').strip(),
        'cover': f'/api/sources/feiniu/cover?id={urllib.parse.quote(cov_id)}' if cov_id else '',
        'interval': int(t.get('duration') or 0),
    }


def _feiniu_search(q, page=1, limit=30):
    r = _feiniu_call('/search/track', {'q': q, 'page': page, 'size': limit})
    if not r['ok']:
        return {'ok': False, 'list': [], 'err': r['err']}
    rows = (r['data'].get('list')) or []
    total = int(r['data'].get('total') or 0)
    out = [t for t in (_feiniu_track(x) for x in rows) if t]
    return {'ok': True, 'list': out, 'hasMore': page * limit < total}


def _feiniu_playlists():
    r = _feiniu_call('/playlist/list', {'page': 1, 'size': -1})
    if not r['ok']:
        return {'ok': False, 'list': [], 'err': r['err']}
    out = []
    for p in (r['data'].get('list') or []):
        guid = str(p.get('guid') or '').strip()
        if not guid:
            continue
        cov = str(p.get('coverId') or '').strip()
        out.append({
            'source': 'feiniu',
            'id': guid,
            'title': str(p.get('name') or '未命名歌单'),
            'cover': f'/api/sources/feiniu/cover?id={urllib.parse.quote(cov)}' if cov else '',
            'creator': '飞牛音乐',
            'trackCount': int(p.get('trackCount') or 0),
            'playCount': 0,
        })
    return {'ok': True, 'list': out}


def _feiniu_playlist_tracks(guid):
    r = _feiniu_call('/track/playlist-detail/list', {'playlistGUID': guid, 'page': 1, 'size': 500})
    if not r['ok']:
        return {'ok': False, 'list': [], 'err': r['err']}
    return {'ok': True, 'list': [t for t in (_feiniu_track(x) for x in (r['data'].get('list') or [])) if t]}


def _feiniu_lyric(guid):
    r = _feiniu_call('/lyric/list', {'trackGUID': guid})
    if not r['ok']:
        return {'ok': False, 'lrc': ''}
    items = r['data'].get('list') or []
    if not items:
        return {'ok': False, 'lrc': ''}
    pref = str(r['data'].get('preferred') or '')
    chosen = next((x for x in items if str(x.get('guid') or '') == pref), items[0])
    content = str((chosen or {}).get('content') or '').strip()
    return {'ok': bool(content), 'lrc': content}


# ==================== 3. Apple Music (Storefront + iTunes + TTML) ====================
def _apple_dev_token():
    custom = str(_CFG['apple'].get('developerToken') or '').strip()
    if custom:
        return custom
    if _APPLE_TOKEN_CACHE['token'] and time.time() - _APPLE_TOKEN_CACHE['at'] < 3600:
        return _APPLE_TOKEN_CACHE['token']
    try:
        req = urllib.request.Request('https://music.apple.com/us/browse', headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=8) as r:
            html = r.read().decode('utf-8', 'replace')
        m = re.search(r'src="(/assets/index[~-][^"]+\.js)"', html)
        if m:
            js_req = urllib.request.Request('https://music.apple.com' + m.group(1), headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(js_req, timeout=10) as r2:
                js = r2.read().decode('utf-8', 'replace')
            tm = re.search(r'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6[^"\'\s]+', js)
            if tm:
                _APPLE_TOKEN_CACHE['token'] = tm.group(0)
                _APPLE_TOKEN_CACHE['at'] = time.time()
                return tm.group(0)
    except Exception:
        pass
    return ''


def _apple_headers():
    tok = _apple_dev_token()
    hdrs = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Origin': 'https://music.apple.com',
        'Referer': 'https://music.apple.com/',
    }
    if tok:
        hdrs['Authorization'] = f'Bearer {tok}'
    mut = str(_CFG['apple'].get('mediaUserToken') or '').strip()
    if mut:
        hdrs['Music-User-Token'] = mut
    return hdrs


def _apple_art_url(art, size=400):
    u = str((art or {}).get('url') or '').strip()
    if not u:
        return ''
    return u.replace('{w}', str(size)).replace('{h}', str(size))


def _apple_search(q, page=1, limit=25):
    sf = str(_CFG['apple'].get('storefront') or 'cn').strip().lower() or 'cn'
    offset = max(0, (page - 1) * limit)
    tok = _apple_dev_token()
    if tok:
        url = (
            f'https://amp-api.music.apple.com/v1/catalog/{urllib.parse.quote(sf)}/search'
            f'?term={urllib.parse.quote(q)}&types=songs&limit={limit}&offset={offset}'
        )
        try:
            req = urllib.request.Request(url, headers=_apple_headers())
            with urllib.request.urlopen(req, timeout=10) as r:
                obj = json.loads(r.read().decode('utf-8'))
            songs = (((obj.get('results') or {}).get('songs') or {}).get('data')) or []
            out = []
            for s in songs:
                attr = s.get('attributes') or {}
                sid = str(s.get('id') or '').strip()
                title = str(attr.get('name') or '').strip()
                if not sid or not title:
                    continue
                previews = attr.get('previews') or []
                out.append({
                    'source': 'apple',
                    'id': sid,
                    'song': title,
                    'singer': str(attr.get('artistName') or 'Apple Music'),
                    'title': title,
                    'artist': str(attr.get('artistName') or 'Apple Music'),
                    'album': str(attr.get('albumName') or ''),
                    'cover': _apple_art_url(attr.get('artwork'), 400),
                    'interval': int(round(int(attr.get('durationInMillis') or 0) / 1000)),
                    'previewUrl': str((previews[0] or {}).get('url') or '') if previews else '',
                })
            if out:
                return {'ok': True, 'list': out, 'hasMore': len(out) >= limit}
        except Exception:
            pass
    # 官方公开 iTunes Catalog API 兜底（免令牌直查目录与官方试听）
    try:
        itu = (
            f'https://itunes.apple.com/search?term={urllib.parse.quote(q)}'
            f'&country={urllib.parse.quote(sf)}&media=music&entity=song&limit={limit}&offset={offset}'
        )
        req = urllib.request.Request(itu, headers={'User-Agent': 'Aria/3.0'})
        with urllib.request.urlopen(req, timeout=10) as r:
            obj = json.loads(r.read().decode('utf-8'))
        out = []
        for s in (obj.get('results') or []):
            sid = str(s.get('trackId') or '').strip()
            title = str(s.get('trackName') or '').strip()
            if not sid or not title:
                continue
            cov = str(s.get('artworkUrl100') or '').replace('100x100bb', '400x400bb')
            out.append({
                'source': 'apple',
                'id': sid,
                'song': title,
                'singer': str(s.get('artistName') or 'Apple Music'),
                'title': title,
                'artist': str(s.get('artistName') or 'Apple Music'),
                'album': str(s.get('collectionName') or ''),
                'cover': cov,
                'interval': int(round(int(s.get('trackTimeMillis') or 0) / 1000)),
                'previewUrl': str(s.get('previewUrl') or ''),
            })
        return {'ok': True, 'list': out, 'hasMore': len(out) >= limit}
    except Exception as e:
        return {'ok': False, 'list': [], 'err': f'Apple Music 搜索失败：{str(e)[:120]}'}


def _parse_ttml_time_ms(raw):
    s = str(raw or '').strip()
    if not s:
        return 0
    if s.endswith('s') and ':' not in s:
        try:
            return int(round(float(s[:-1]) * 1000))
        except Exception:
            return 0
    parts = s.split(':')
    try:
        if len(parts) == 3:
            return int(round((int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])) * 1000))
        if len(parts) == 2:
            return int(round((int(parts[0]) * 60 + float(parts[1])) * 1000))
        return int(round(float(parts[0]) * 1000))
    except Exception:
        return 0


def ttml_to_lrc(ttml_xml):
    """把 Apple Music TTML 歌词转为标准 LRC 文本（纯标准库 ElementTree）。"""
    if not ttml_xml or '<' not in ttml_xml:
        return ''
    try:
        root = ET.fromstring(ttml_xml)
    except Exception:
        return ''
    lines = []
    for elem in root.iter():
        tag = elem.tag.rsplit('}', 1)[-1].lower()
        if tag != 'p':
            continue
        begin = elem.attrib.get('begin') or ''
        txt = ''.join(elem.itertext()).strip()
        txt = re.sub(r'\s+', ' ', txt)
        if not txt:
            continue
        lines.append(f'{_ms_to_lrc(_parse_ttml_time_ms(begin))}{txt}')
    return '\n'.join(lines)


def _apple_lyric(sid):
    if not (_apple_dev_token() and _CFG['apple'].get('mediaUserToken')):
        return {'ok': False, 'lrc': '', 'ttml': ''}
    sf = str(_CFG['apple'].get('storefront') or 'cn').strip().lower() or 'cn'
    for ep in ('syllable-lyrics', 'lyrics'):
        url = f'https://amp-api.music.apple.com/v1/catalog/{urllib.parse.quote(sf)}/songs/{urllib.parse.quote(sid)}/{ep}'
        try:
            req = urllib.request.Request(url, headers=_apple_headers())
            with urllib.request.urlopen(req, timeout=10) as r:
                obj = json.loads(r.read().decode('utf-8'))
            data = obj.get('data') or []
            ttml = str(((data[0] or {}).get('attributes') or {}).get('ttml') or '') if data else ''
            if ttml:
                return {'ok': True, 'ttml': ttml, 'lrc': ttml_to_lrc(ttml)}
        except Exception:
            continue
    return {'ok': False, 'lrc': '', 'ttml': ''}


def _apple_resolve(sid):
    sf = str(_CFG['apple'].get('storefront') or 'cn').strip().lower() or 'cn'
    try:
        itu = f'https://itunes.apple.com/lookup?id={urllib.parse.quote(sid)}&country={urllib.parse.quote(sf)}'
        req = urllib.request.Request(itu, headers={'User-Agent': 'Aria/3.0'})
        with urllib.request.urlopen(req, timeout=10) as r:
            obj = json.loads(r.read().decode('utf-8'))
        res = (obj.get('results') or [None])[0]
        if res and res.get('previewUrl'):
            return {
                'ok': True,
                'url': res['previewUrl'],
                'quality': 'preview',
                'isPreview': True,
                'note': 'Apple Music 全曲受 FairPlay DRM 保护，当前返回官方试听流；完整播放需订阅授权',
            }
    except Exception:
        pass
    return {'ok': False, 'drmRequired': True, 'err': 'Apple Music 全曲受 DRM 保护，未找到官方试听链接'}


def _apple_playlists():
    if not (_apple_dev_token() and _CFG['apple'].get('mediaUserToken')):
        return {'ok': True, 'list': []}
    try:
        req = urllib.request.Request('https://amp-api.music.apple.com/v1/me/library/playlists?limit=50', headers=_apple_headers())
        with urllib.request.urlopen(req, timeout=10) as r:
            obj = json.loads(r.read().decode('utf-8'))
        out = []
        for p in (obj.get('data') or []):
            attr = p.get('attributes') or {}
            out.append({
                'source': 'apple',
                'id': str(p.get('id') or ''),
                'title': str(attr.get('name') or 'Apple 歌单'),
                'cover': _apple_art_url(attr.get('artwork'), 400),
                'creator': 'Apple Music',
                'trackCount': 0,
                'playCount': 0,
            })
        return {'ok': True, 'list': out}
    except Exception as e:
        return {'ok': False, 'list': [], 'err': str(e)[:120]}


# ==================== 4. 汽水音乐 (guowenye/qishui-api 适配) ====================
def _qishui_headers():
    c = _CFG['qishui']
    ck = str(c.get('cookie') or '').strip()
    if not ck and c.get('sessionid'):
        ck = f'sessionid={c["sessionid"]}'
    return {'Cookie': ck} if ck else {}


def _qishui_norm_track(it):
    if not isinstance(it, dict):
        return None
    t = it.get('track') if isinstance(it.get('track'), dict) else it
    tid = str(t.get('id') or t.get('track_id') or '').strip()
    name = str(t.get('name') or t.get('title') or '').strip()
    if not tid or not name:
        return None
    arts = t.get('artists') or []
    singer = ' / '.join(str(a.get('name') or '') for a in arts if isinstance(a, dict) and a.get('name'))
    if not singer:
        singer = str(t.get('artist') or t.get('artist_name') or '汽水音乐')
    alb = t.get('album') if isinstance(t.get('album'), dict) else {}
    cov = ''
    if isinstance(alb.get('url_cover'), dict):
        cov = str(alb['url_cover'].get('uri') or alb['url_cover'].get('url') or '')
    cov = cov or str(t.get('cover') or t.get('cover_url') or '')
    dur = int(t.get('duration') or 0)
    return {
        'source': 'qishui',
        'id': tid,
        'song': name,
        'singer': singer,
        'title': name,
        'artist': singer,
        'album': str(alb.get('name') or t.get('album_name') or ''),
        'cover': cov,
        'interval': round(dur / 1000) if dur > 1000 else dur,
    }


def _qishui_search(q, page=1, limit=25):
    qs = urllib.parse.urlencode({'keyword': q, 'q': q, 'count': limit, 'cursor': (page - 1) * limit})
    st, obj = _call_sidecar_json('qishui', 'GET', f'/search/mixed?{qs}', headers=_qishui_headers())
    if st >= 400 or not isinstance(obj, dict) or obj.get('code', 0) != 0:
        st, obj = _call_sidecar_json('qishui', 'GET', f'/search?{qs}', headers=_qishui_headers())
    if st >= 400 or not isinstance(obj, dict):
        return {'ok': False, 'list': [], 'err': (obj or {}).get('message') or (obj or {}).get('err') or '汽水搜索失败'}
    data = obj.get('data') or {}
    candidates = []
    for k in ('tracks', 'songs', 'list', 'items', 'result_groups'):
        v = data.get(k)
        if isinstance(v, list):
            candidates.extend(v)
    flat = []
    for item in candidates:
        if isinstance(item, dict) and isinstance(item.get('data'), list):
            flat.extend(item['data'])
        else:
            flat.append(item)
    out = [t for t in (_qishui_norm_track(x) for x in flat) if t]
    return {'ok': True, 'list': out, 'hasMore': len(out) >= limit}


def _qishui_resolve_bytes(track_id):
    hit = _QISHUI_AUDIO_CACHE.get(track_id)
    if hit and time.time() - hit['at'] < 600:
        return hit['bytes'], hit['ctype']
    qs = urllib.parse.urlencode({'track_id': track_id})
    st, info = _call_sidecar_json('qishui', 'GET', f'/audio/info?{qs}', headers=_qishui_headers())
    data = (info.get('data') or {}) if isinstance(info, dict) else {}
    audio_url = str(data.get('url') or data.get('audio_url') or data.get('main_url') or '').strip()
    spade_a = str(data.get('spade_a') or '').strip()
    if not audio_url:
        st2, dl = _call_sidecar_json('qishui', 'GET', f'/download/url?{qs}', headers=_qishui_headers())
        d2 = (dl.get('data') or {}) if isinstance(dl, dict) else {}
        audio_url = str(d2.get('url') or d2.get('audio_url') or '').strip()
        spade_a = spade_a or str(d2.get('spade_a') or '').strip()
    if not audio_url:
        return None, ''
    if spade_a:
        st3, dec = _call_sidecar_json('qishui', 'POST', '/audio/decrypt', body={
            'spade_a': spade_a,
            'audio_url': audio_url,
            'return_base64': True,
        }, headers=_qishui_headers(), timeout=30)
        d3 = (dec.get('data') or {}) if isinstance(dec, dict) else {}
        b64 = d3.get('audio_base64') or d3.get('base64') or ''
        if b64:
            raw = base64.b64decode(b64)
            if len(_QISHUI_AUDIO_CACHE) >= 8:
                oldest = min(_QISHUI_AUDIO_CACHE.items(), key=lambda kv: kv[1]['at'])[0]
                _QISHUI_AUDIO_CACHE.pop(oldest, None)
            _QISHUI_AUDIO_CACHE[track_id] = {'bytes': raw, 'ctype': 'audio/mp4', 'at': time.time()}
            return raw, 'audio/mp4'
    # 未加密直链
    return audio_url, 'redirect'


# ==================== 5. 统一对外动作接口 ====================
def _masked_config(pid):
    if pid in selfhost_service._SERVICES:
        return selfhost_service.get_service_config(pid)
    raw = dict(_CFG.get(pid) or {})
    out = {}
    for k, v in raw.items():
        if k in ('password', 'clientSecret', 'accessToken', 'spDc', 'developerToken', 'mediaUserToken', 'cookie', 'token', 'sessionid'):
            out[k] = '' if not v else '••••••'
            out[f'has_{k}'] = bool(v)
        else:
            out[k] = v
    return out


def registry_status():
    core_st = selfhost_service.status_all()
    items = []
    for pid in PLATFORM_ORDER:
        meta = PLATFORM_META[pid]
        kind = meta['kind']
        if kind == 'core':
            cs = core_st.get(pid) or {}
            items.append({
                'id': pid,
                'label': meta['label'],
                'group': meta['group'],
                'kind': kind,
                'port': meta['port'],
                'zeroProcess': False,
                'repo': meta['repo'],
                'caps': meta['caps'],
                'enabled': bool(cs.get('enabled', True)),
                'installed': bool(cs.get('hasSource', False)),
                'alive': bool(cs.get('alive', False)),
                'starting': bool(cs.get('starting', False)),
                'loggedIn': bool(cs.get('loggedIn', False)),
                'nickname': cs.get('nickname', ''),
                'error': cs.get('error', ''),
                'config': _masked_config(pid),
            })
        elif kind == 'python':
            en = is_enabled(pid)
            c = _CFG.get(pid) or {}
            if pid == 'navidrome':
                logged = bool(c.get('serverUrl') and c.get('username'))
            elif pid == 'feiniu':
                logged = bool(c.get('serverUrl') and (c.get('token') or (c.get('username') and c.get('password'))))
            else:
                logged = bool(c.get('mediaUserToken') or c.get('developerToken'))
            items.append({
                'id': pid,
                'label': meta['label'],
                'group': meta['group'],
                'kind': kind,
                'port': 0,
                'zeroProcess': True,
                'repo': meta['repo'],
                'caps': meta['caps'],
                'enabled': en,
                'installed': True,
                'alive': en,
                'starting': False,
                'loggedIn': logged,
                'nickname': str(((c.get('user') or {}).get('name')) or c.get('username') or ''),
                'error': '',
                'config': _masked_config(pid),
            })
        else:
            st = _PROCS[pid]
            en = is_enabled(pid)
            inst = _is_installed(pid)
            alive = False
            health = None
            if en and inst and (st.proc is not None or st.alive or st.starting):
                alive = _probe_port(st.port)
                if alive:
                    st.alive = True
                    st.err = ''
                    health = _probe_health_json(st.port)
                else:
                    st.alive = False
            if en and inst and not alive and not st.starting and not st.err:
                _ensure_extra_async(pid)
            logged = bool(health and health.get('loggedIn'))
            if pid == 'qishui':
                logged = bool(_CFG['qishui'].get('sessionid') or _CFG['qishui'].get('cookie'))
            items.append({
                'id': pid,
                'label': meta['label'],
                'group': meta['group'],
                'kind': kind,
                'port': st.port,
                'zeroProcess': False,
                'repo': meta['repo'],
                'caps': meta['caps'],
                'enabled': en,
                'installed': inst,
                'alive': alive,
                'starting': bool(st.starting) if not alive else False,
                'loggedIn': logged,
                'nickname': str((health or {}).get('nickname') or (health or {}).get('activeName') or ''),
                'error': '' if alive else (st.err or ''),
                'extra': health or {},
                'config': _masked_config(pid),
            })
    return {'ok': True, 'platforms': items}


def toggle_platform(pid, enabled):
    if pid not in PLATFORM_META:
        return {'ok': False, 'err': '未知音源平台'}
    en = bool(enabled)
    if pid in selfhost_service._SERVICES:
        res = selfhost_service.set_platform_enabled(pid, en)
        return {'ok': bool(res.get('ok')), 'id': pid, 'enabled': en, 'alive': bool(res.get('alive')), 'err': res.get('err', '')}
    with _CFG_LOCK:
        _CFG[pid]['enabled'] = en
        _save_cfg()
    if pid in _PROCS:
        if en:
            _PROCS[pid].err = ''
            ok = ensure_extra_running(pid)
            return {'ok': True, 'id': pid, 'enabled': True, 'alive': bool(ok), 'err': '' if ok else _PROCS[pid].err}
        stop_extra_service(pid)
        return {'ok': True, 'id': pid, 'enabled': False, 'alive': False, 'err': ''}
    return {'ok': True, 'id': pid, 'enabled': en, 'alive': en, 'err': ''}


def update_platform_config(pid, patch):
    if pid not in _CFG or not isinstance(patch, dict):
        return {'ok': False, 'err': '不支持配置该平台'}
    with _CFG_LOCK:
        cur = _CFG[pid]
        for k, v in patch.items():
            if k == 'enabled':
                continue
            if k in _DEFAULT_EXTRA_CFG[pid]:
                if v == '••••••':
                    continue
                cur[k] = v
        _save_cfg()
    if pid == 'navidrome':
        test = _navidrome_call('ping')
        return {'ok': test['ok'], 'err': '' if test['ok'] else test['err'], 'config': _masked_config(pid)}
    if pid == 'feiniu':
        _CFG['feiniu']['token'] = str(patch.get('token') or '').strip() if 'token' in patch and patch.get('token') != '••••••' else ''
        lr = _feiniu_login()
        return {'ok': lr['ok'], 'err': '' if lr['ok'] else lr.get('err', ''), 'config': _masked_config(pid)}
    if pid == 'apple':
        _APPLE_TOKEN_CACHE['token'] = ''
        return {'ok': True, 'config': _masked_config(pid)}
    if pid in ('ytmusic', 'spotify') and is_enabled(pid):
        st, resp = _call_sidecar_json(pid, 'POST', '/auth/config', body=patch)
        ok = st < 400 and bool((resp or {}).get('ok', True))
        return {'ok': ok, 'err': '' if ok else str((resp or {}).get('err') or ''), 'config': _masked_config(pid)}
    return {'ok': True, 'config': _masked_config(pid)}


def search_platform(pid, q, page=1, limit=25):
    q = str(q or '').strip()
    if not q:
        return {'ok': True, 'list': [], 'hasMore': False}
    if not is_enabled(pid):
        return {'ok': False, 'list': [], 'err': f'{PLATFORM_META.get(pid, {}).get("label", pid)} 未启用，请在 设置 → 音源 中开启'}
    if pid == 'navidrome':
        return _navidrome_search(q, page, limit)
    if pid == 'feiniu':
        return _feiniu_search(q, page, limit)
    if pid == 'apple':
        return _apple_search(q, page, limit)
    if pid == 'qishui':
        return _qishui_search(q, page, limit)
    if pid in ('bodian', 'ytmusic', 'spotify', 'lx'):
        qs = urllib.parse.urlencode({'q': q, 'page': page, 'limit': limit})
        _, data = _call_sidecar_json(pid, 'GET', f'/search?{qs}')
        return data if isinstance(data, dict) else {'ok': False, 'list': [], 'err': '搜索失败'}
    return {'ok': False, 'list': [], 'err': '不支持该平台搜索'}


def _norm_extra_quality(raw):
    q = str(raw or 'lossless').strip().lower()
    if q in ('standard', '128', '128k', 'low'):
        return 'standard'
    if q in ('high', '320', '320k', 'exhigh', 'higher'):
        return 'high'
    if q in ('hires', 'master', 'flac24bit'):
        return 'hires'
    return 'lossless'


def resolve_platform(pid, query_dict):
    if not is_enabled(pid):
        return {'ok': False, 'err': f'{PLATFORM_META.get(pid, {}).get("label", pid)} 未启用'}
    sid = str((query_dict.get('id') or [''])[0]).strip()
    raw_q = (query_dict.get('quality') or [''])[0]
    has_q = bool(str(raw_q or '').strip())
    q_tier = _norm_extra_quality(raw_q or 'lossless')
    q_suffix = f'&quality={urllib.parse.quote(q_tier)}' if has_q else ''
    if pid == 'navidrome':
        if not sid:
            return {'ok': False, 'err': '缺少曲目 ID'}
        return {
            'ok': True,
            'url': f'/api/sources/navidrome/stream?id={urllib.parse.quote(sid)}{q_suffix}',
            'quality': q_tier,
        }
    if pid == 'feiniu':
        if not sid:
            return {'ok': False, 'err': '缺少曲目 GUID'}
        return {
            'ok': True,
            'url': f'/api/sources/feiniu/stream?id={urllib.parse.quote(sid)}{q_suffix}',
            'quality': q_tier,
        }
    if pid == 'apple':
        return _apple_resolve(sid)
    if pid == 'qishui':
        if not sid:
            return {'ok': False, 'err': '缺少 track_id'}
        return {
            'ok': True,
            'url': f'/api/sources/qishui/stream?id={urllib.parse.quote(sid)}{q_suffix}',
            'quality': q_tier,
        }
    if pid in ('bodian', 'ytmusic', 'spotify', 'lx'):
        flat = {k: v[0] for k, v in query_dict.items() if v}
        flat['quality'] = q_tier
        qs = urllib.parse.urlencode(flat)
        _, data = _call_sidecar_json(pid, 'GET', f'/resolve?{qs}')
        return data if isinstance(data, dict) else {'ok': False, 'err': '解析失败'}
    return {'ok': False, 'err': '不支持该平台解析'}


def lyric_platform(pid, query_dict):
    if not is_enabled(pid):
        return {'ok': False, 'lrc': ''}
    sid = str((query_dict.get('id') or [''])[0]).strip()
    title = str((query_dict.get('title') or [''])[0]).strip()
    artist = str((query_dict.get('artist') or [''])[0]).strip()
    if pid == 'navidrome':
        return _navidrome_lyric(sid, title, artist)
    if pid == 'feiniu':
        return _feiniu_lyric(sid)
    if pid == 'apple':
        return _apple_lyric(sid)
    if pid == 'qishui':
        _, obj = _call_sidecar_json('qishui', 'GET', f'/lyric?track_id={urllib.parse.quote(sid)}', headers=_qishui_headers())
        data = (obj.get('data') or {}) if isinstance(obj, dict) else {}
        lrc = str(data.get('lrc') or data.get('lyric') or data.get('content') or '')
        return {'ok': bool(lrc), 'lrc': lrc}
    if pid in ('bodian', 'ytmusic', 'spotify'):
        qs = urllib.parse.urlencode({'id': sid, 'title': title, 'artist': artist})
        _, data = _call_sidecar_json(pid, 'GET', f'/lyric?{qs}')
        return data if isinstance(data, dict) else {'ok': False, 'lrc': ''}
    return {'ok': False, 'lrc': ''}


def playlists_platform(pid):
    if not is_enabled(pid):
        return {'ok': False, 'list': [], 'err': '平台未启用'}
    if pid == 'navidrome':
        return _navidrome_playlists()
    if pid == 'feiniu':
        return _feiniu_playlists()
    if pid == 'apple':
        return _apple_playlists()
    if pid == 'qishui':
        _, obj = _call_sidecar_json('qishui', 'GET', '/recommend/playlist?count=24', headers=_qishui_headers())
        data = (obj.get('data') or {}) if isinstance(obj, dict) else {}
        rows = data.get('playlists') or data.get('list') or (data if isinstance(data, list) else [])
        out = []
        for p in rows:
            if not isinstance(p, dict):
                continue
            pl_id = str(p.get('id') or p.get('playlist_id') or '').strip()
            title = str(p.get('title') or p.get('name') or '').strip()
            if not pl_id or not title:
                continue
            out.append({
                'source': 'qishui',
                'id': pl_id,
                'title': title,
                'cover': str(p.get('cover') or p.get('cover_url') or ''),
                'creator': str(p.get('creator') or '汽水音乐'),
                'trackCount': int(p.get('count_tracks') or p.get('track_count') or 0),
                'playCount': int(p.get('stats_count_played') or 0),
            })
        return {'ok': True, 'list': out}
    if pid in ('bodian', 'ytmusic', 'spotify'):
        _, data = _call_sidecar_json(pid, 'GET', '/playlists')
        return data if isinstance(data, dict) else {'ok': False, 'list': []}
    return {'ok': False, 'list': []}


def playlist_tracks_platform(pid, query_dict):
    if not is_enabled(pid):
        return {'ok': False, 'list': [], 'err': '平台未启用'}
    pl_id = str((query_dict.get('id') or [''])[0]).strip()
    if pid == 'navidrome':
        return _navidrome_playlist_tracks(pl_id)
    if pid == 'feiniu':
        return _feiniu_playlist_tracks(pl_id)
    if pid == 'qishui':
        _, obj = _call_sidecar_json('qishui', 'GET', f'/playlist/detail?playlist_id={urllib.parse.quote(pl_id)}', headers=_qishui_headers())
        data = (obj.get('data') or {}) if isinstance(obj, dict) else {}
        rows = data.get('tracks') or data.get('media_resources') or []
        return {'ok': True, 'list': [t for t in (_qishui_norm_track(x) for x in rows) if t]}
    if pid in ('bodian', 'ytmusic', 'spotify'):
        flat = {k: v[0] for k, v in query_dict.items() if v}
        _, data = _call_sidecar_json(pid, 'GET', f'/playlist/tracks?{urllib.parse.urlencode(flat)}')
        return data if isinstance(data, dict) else {'ok': False, 'list': []}
    return {'ok': False, 'list': []}


# ==================== 6. HTTP 路由总控（供 server.py 调用） ====================
def _send_bytes_range(handler, raw_bytes, ctype):
    total = len(raw_bytes)
    rng = handler.headers.get('Range') or ''
    if rng.startswith('bytes='):
        spec = rng[6:].split(',', 1)[0].strip()
        s_str, _, e_str = spec.partition('-')
        start = int(s_str) if s_str else 0
        end = int(e_str) if e_str else total - 1
        start = max(0, min(start, total - 1))
        end = max(start, min(end, total - 1))
        chunk = raw_bytes[start:end + 1]
        handler.send_response(206)
        handler.send_header('Content-Type', ctype)
        handler.send_header('Accept-Ranges', 'bytes')
        handler.send_header('Content-Range', f'bytes {start}-{end}/{total}')
        handler.send_header('Content-Length', str(len(chunk)))
        handler.send_header('Access-Control-Allow-Origin', '*')
        handler.end_headers()
        handler.wfile.write(chunk)
        return
    handler.send_response(200)
    handler.send_header('Content-Type', ctype)
    handler.send_header('Accept-Ranges', 'bytes')
    handler.send_header('Content-Length', str(total))
    handler.send_header('Access-Control-Allow-Origin', '*')
    handler.end_headers()
    handler.wfile.write(raw_bytes)


def _proxy_stream_upstream(handler, url, extra_headers=None, local_only=False):
    hdrs = {'User-Agent': 'Aria/3.0'}
    if extra_headers:
        hdrs.update(extra_headers)
    if handler.headers.get('Range'):
        hdrs['Range'] = handler.headers.get('Range')
    req = urllib.request.Request(url, headers=hdrs)
    opener = _LOCAL_OPENER if local_only else urllib.request.build_opener()
    try:
        with opener.open(req, timeout=25) as resp:
            handler.send_response(resp.status)
            ctype = resp.headers.get('Content-Type') or 'audio/mpeg'
            handler.send_header('Content-Type', ctype)
            handler.send_header('Accept-Ranges', resp.headers.get('Accept-Ranges') or 'bytes')
            if resp.headers.get('Content-Length'):
                handler.send_header('Content-Length', resp.headers.get('Content-Length'))
            if resp.headers.get('Content-Range'):
                handler.send_header('Content-Range', resp.headers.get('Content-Range'))
            handler.send_header('Access-Control-Allow-Origin', '*')
            handler.end_headers()
            while True:
                buf = resp.read(65536)
                if not buf:
                    break
                handler.wfile.write(buf)
    except Exception as e:
        handler._send_json_response({'ok': False, 'err': f'流媒体代理失败：{str(e)[:120]}'}, 502)


def handle_http(handler, method):
    """统一路由：/api/sources/..."""
    body = {}
    if method == 'POST':
        try:
            cl = int(handler.headers.get('Content-Length', 0))
            raw = handler.rfile.read(cl) if cl > 0 else b''
            if raw:
                body = json.loads(raw.decode('utf-8'))
        except Exception:
            body = {}

    rest = handler.path.split('/api/sources/', 1)[1].split('?', 1)[0]
    parts = [p for p in rest.split('/') if p]
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(handler.path).query)

    if not parts or parts[0] == 'registry':
        handler._send_json_response(registry_status())
        return

    pid = parts[0]
    action = '/'.join(parts[1:]) if len(parts) > 1 else 'status'

    if pid not in PLATFORM_META:
        handler._send_json_response({'ok': False, 'err': 'unknown source platform'}, 404)
        return

    if action == 'toggle' and method == 'POST':
        handler._send_json_response(toggle_platform(pid, body.get('enabled')))
        return
    if action == 'config' and method == 'POST':
        handler._send_json_response(update_platform_config(pid, body))
        return
    if action == 'search':
        q = (query.get('q') or [''])[0]
        page = int((query.get('page') or ['1'])[0] or 1)
        limit = int((query.get('limit') or ['25'])[0] or 25)
        handler._send_json_response(search_platform(pid, q, page, limit))
        return
    if action == 'resolve':
        handler._send_json_response(resolve_platform(pid, query))
        return
    if action == 'lyric':
        handler._send_json_response(lyric_platform(pid, query))
        return
    if action == 'playlists':
        handler._send_json_response(playlists_platform(pid))
        return
    if action == 'playlist/tracks':
        handler._send_json_response(playlist_tracks_platform(pid, query))
        return

    # 认证 / 扫码
    if action == 'auth/qr' and method == 'POST':
        if pid == 'bodian':
            _, data = _call_sidecar_json('bodian', 'POST', '/auth/qr')
            handler._send_json_response(data)
            return
        if pid == 'qishui':
            _, obj = _call_sidecar_json('qishui', 'GET', '/auth/qrcode')
            d = (obj.get('data') or {}) if isinstance(obj, dict) else {}
            qr = d.get('qrcode') or ''
            if qr and not qr.startswith('data:'):
                qr = 'data:image/png;base64,' + qr
            handler._send_json_response({'ok': bool(d.get('token')), 'key': d.get('token', ''), 'qrImg': qr, 'err': '' if d.get('token') else str((obj or {}).get('message') or '获取二维码失败')})
            return
        handler._send_json_response({'ok': False, 'err': '该平台不使用扫码登录'}, 400)
        return

    if action == 'auth/qr/check' and method == 'POST':
        if pid == 'bodian':
            _, data = _call_sidecar_json('bodian', 'POST', '/auth/qr/check', body=body)
            handler._send_json_response(data)
            return
        if pid == 'qishui':
            token = str(body.get('key') or body.get('token') or '').strip()
            _, obj = _call_sidecar_json('qishui', 'POST', '/auth/qrcode/status', body={'token': token})
            d = (obj.get('data') or {}) if isinstance(obj, dict) else {}
            auth = d.get('auth') or {}
            sid = str(auth.get('sessionid') or '').strip()
            if sid:
                _CFG['qishui']['sessionid'] = sid
                _CFG['qishui']['cookie'] = f'sessionid={sid}'
                _save_cfg()
            handler._send_json_response({'ok': True, 'status': d.get('status') or 'waiting', 'loggedIn': bool(sid)})
            return
        handler._send_json_response({'ok': False, 'err': '不支持'}, 400)
        return

    if action == 'auth/logout' and method == 'POST':
        if pid in ('bodian', 'ytmusic', 'spotify'):
            _call_sidecar_json(pid, 'POST', '/auth/logout')
        elif pid == 'qishui':
            _CFG['qishui']['sessionid'] = ''
            _CFG['qishui']['cookie'] = ''
            _save_cfg()
        elif pid == 'feiniu':
            _CFG['feiniu']['token'] = ''
            _CFG['feiniu']['user'] = None
            _save_cfg()
        elif pid == 'apple':
            _CFG['apple']['mediaUserToken'] = ''
            _save_cfg()
        handler._send_json_response({'ok': True})
        return

    # 洛雪自定义源脚本管理
    if pid == 'lx' and action.startswith('scripts'):
        sub = '/' + action
        _, data = _call_sidecar_json('lx', method, sub, body=(body if method == 'POST' else None))
        handler._send_json_response(data)
        return

    # 音频流代理（Range 支持）
    if action == 'stream':
        sid = str((query.get('id') or [''])[0]).strip()
        if not sid or not is_enabled(pid):
            handler._send_json_response({'ok': False, 'err': '参数无效或平台未启用'}, 400)
            return
        if pid == 'navidrome':
            base = _norm_base_url(_CFG['navidrome'].get('serverUrl'))
            q_tier = _norm_extra_quality((query.get('quality') or ['lossless'])[0])
            nav_extra = {'id': sid}
            if q_tier == 'standard':
                nav_extra['maxBitRate'] = '128'
            elif q_tier == 'high':
                nav_extra['maxBitRate'] = '320'
            qs = urllib.parse.urlencode(_navidrome_params(nav_extra))
            _proxy_stream_upstream(handler, f'{base}/rest/stream.view?{qs}')
            return
        if pid == 'feiniu':
            if not _CFG['feiniu'].get('token'):
                _feiniu_login()
            url = f'{_feiniu_base()}/music/api/v1/track/stream?guid={urllib.parse.quote(sid)}'
            _proxy_stream_upstream(handler, url, extra_headers=_feiniu_headers())
            return
        if pid == 'ytmusic':
            if not ensure_extra_running('ytmusic'):
                handler._send_json_response({'ok': False, 'err': 'YouTube Music 服务未运行'}, 502)
                return
            q_tier = _norm_extra_quality((query.get('quality') or ['high'])[0])
            url = f'http://127.0.0.1:{_PROCS["ytmusic"].port}/stream?id={urllib.parse.quote(sid)}&quality={urllib.parse.quote(q_tier)}'
            _proxy_stream_upstream(handler, url, local_only=True)
            return
        if pid == 'qishui':
            raw_or_url, ctype = _qishui_resolve_bytes(sid)
            if isinstance(raw_or_url, bytes):
                _send_bytes_range(handler, raw_or_url, ctype or 'audio/mp4')
                return
            if isinstance(raw_or_url, str) and raw_or_url:
                _proxy_stream_upstream(handler, raw_or_url)
                return
            handler._send_json_response({'ok': False, 'err': '无法解析汽水音频流'}, 502)
            return

    # 鉴权封面图代理（Navidrome / 飞牛）
    if action == 'cover':
        cid = str((query.get('id') or [''])[0]).strip()
        if not cid or not is_enabled(pid):
            handler.send_error(404)
            return
        if pid == 'navidrome':
            base = _norm_base_url(_CFG['navidrome'].get('serverUrl'))
            qs = urllib.parse.urlencode(_navidrome_params({'id': cid, 'size': '400'}))
            _proxy_stream_upstream(handler, f'{base}/rest/getCoverArt.view?{qs}')
            return
        if pid == 'feiniu':
            if not _CFG['feiniu'].get('token'):
                _feiniu_login()
            url = f'{_feiniu_base()}/music/api/v1/static/cover?coverId={urllib.parse.quote(cid)}&size=400'
            _proxy_stream_upstream(handler, url, extra_headers=_feiniu_headers())
            return

    handler._send_json_response({'ok': False, 'err': 'unknown action'}, 404)
