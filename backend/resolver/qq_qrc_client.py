"""QQ Music first-party QRC lyric fetch and songid <-> songmid cache client."""
import json
import threading
import urllib.parse
import urllib.request
from collections import OrderedDict

import port_utils
import qq_qrc
import selfhost_service
from backend.resolver.migu import UA_DESKTOP

_QQ_LYRIC_URL = (
    'https://c.y.qq.com/qqmusic/fcgi-bin/lyric_download.fcg'
    '?version=15&miniversion=82&lrctype=4&musicid={sid}'
    '&format=json&inCharset=utf8&outCharset=utf-8&songtype=0'
)

_QQ_ID_MID_CACHE = OrderedDict()
_QQ_ID_MID_LOCK = threading.Lock()
_QQ_ID_MID_MAX = 512


def _qq_music_cookie():
    """取 QQ 自建服务的登录 cookie；拿不到就空串（匿名也能用）。"""
    try:
        return selfhost_service._STATE['qq'].cookie or ''
    except Exception:
        return ''


def fetch_qq_song_detail(songmid='', songid='', *, open_http):
    """查询 QQ 官方 get_song_detail_yqq 并双向缓存 id <-> mid。"""
    mid_k = f'mid:{songmid}' if songmid else ''
    id_k = f'id:{songid}' if songid else ''
    with _QQ_ID_MID_LOCK:
        for k in (mid_k, id_k):
            if k and k in _QQ_ID_MID_CACHE:
                _QQ_ID_MID_CACHE.move_to_end(k)
                return _QQ_ID_MID_CACHE[k]
    sid_int = 0
    if songid:
        try:
            sid_int = int(str(songid).strip())
        except ValueError:
            sid_int = 0
    if not songmid and not sid_int:
        return {}
    payload = {
        'comm': {'uin': '0', 'format': 'json', 'ct': 24, 'cv': 0},
        'req': {
            'module': 'music.pf_song_detail_svr',
            'method': 'get_song_detail_yqq',
            'param': {'song_type': 0, 'song_mid': songmid or '', 'song_id': sid_int},
        },
    }
    url = (
        'https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data='
        + urllib.parse.quote(json.dumps(payload))
    )
    h = {'User-Agent': UA_DESKTOP, 'Referer': 'https://y.qq.com/'}
    cookie = _qq_music_cookie()
    if cookie:
        h['Cookie'] = cookie
    req = urllib.request.Request(url, headers=h)
    with open_http(req, timeout=6) as r:
        data = json.loads(port_utils.read_http_body(r).decode('utf-8', 'replace'))
    info = ((data.get('req') or {}).get('data') or {}).get('track_info') or {}
    out = {'id': str(info.get('id') or sid_int or ''), 'mid': str(info.get('mid') or songmid or '')}
    if out['id'] and out['mid']:
        with _QQ_ID_MID_LOCK:
            _QQ_ID_MID_CACHE[f"mid:{out['mid']}"] = out
            _QQ_ID_MID_CACHE[f"id:{out['id']}"] = out
            while len(_QQ_ID_MID_CACHE) > _QQ_ID_MID_MAX:
                _QQ_ID_MID_CACHE.popitem(last=False)
    return out


def fetch_qq_qrc(songmid='', songid='', *, open_http):
    """拉取并解密 QQ 歌词。返回 {ok, qrc, trans, roma, err?}。"""
    if not songid and songmid:
        try:
            songid = str(fetch_qq_song_detail(songmid=songmid, open_http=open_http).get('id') or '')
        except Exception as e:
            return {'ok': False, 'err': 'songid 解析失败: %s' % type(e).__name__}
    if not songid:
        return {'ok': False, 'err': 'missing songid'}

    h = {'User-Agent': UA_DESKTOP, 'Referer': 'https://y.qq.com/'}
    cookie = _qq_music_cookie()
    if cookie:
        h['Cookie'] = cookie
    try:
        req = urllib.request.Request(_QQ_LYRIC_URL.format(sid=songid), headers=h)
        with open_http(req, timeout=10) as r:
            body = port_utils.read_http_body(r).decode('utf-8', 'replace')
    except Exception as e:
        return {'ok': False, 'err': '拉取失败: %s' % type(e).__name__}

    try:
        blocks = qq_qrc.parse_response(body)
    except Exception as e:
        return {'ok': False, 'err': '解密失败: %s' % type(e).__name__}

    if not blocks.get('qrc'):
        return {'ok': False, 'err': '上游未提供逐字歌词'}
    return {
        'ok': True,
        'songid': songid,
        'qrc': blocks.get('qrc', ''),
        'trans': blocks.get('trans', ''),
        'roma': blocks.get('roma', ''),
    }
