"""Pure-stdlib audio cache ID, MIME sanitization, and .meta/.ok helpers."""
import hashlib
import json
import os
import urllib.parse

_AUDIO_EXT_CTYPE = {
    '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg',
    '.flac': 'audio/flac', '.fla': 'audio/flac',
    '.mp3': 'audio/mpeg',
    '.aac': 'audio/aac',
    '.m4a': 'audio/mp4', '.mp4': 'audio/mp4',
    '.wav': 'audio/wav', '.wave': 'audio/wav',
}


def _stream_cache_id(song_id, url):
    """跨平台数字 ID 可能相同，同一 ID 也可能换源、换版本或重新取链。
    文件、哨兵、残片、写入锁、播放探测必须绑定同一个实际请求，不能只看 songId。
    不剥离查询串（部分平台仅凭查询串区分曲目/试听）；新签名保守地重新验证。
    """
    key = json.dumps([str(song_id), url], ensure_ascii=False, separators=(',', ':'))
    return 'stream_v2_' + hashlib.sha256(key.encode('utf-8')).hexdigest()


def _read_meta_total(cache_path):
    try:
        with open(cache_path + '.meta', 'r') as f:
            t = int(json.load(f).get('total', 0))
            return t if t > 0 else None
    except Exception:
        return None


def _read_meta_url(cache_path):
    """读取 .meta 记录的首次回源 upstream URL，用于部分缓存直读的来源一致性校验。"""
    try:
        with open(cache_path + '.meta', 'r') as f:
            return json.load(f).get('url', '')
    except Exception:
        return ''


def _audio_ctype_from_url(url):
    """按上游 URL 扩展名推断容器类型，兜底 CDN 返回错误 Content-Type。"""
    try:
        path = urllib.parse.urlparse(url or '').path.lower()
        ext = os.path.splitext(path)[1]
    except Exception:
        ext = ''
    return _AUDIO_EXT_CTYPE.get(ext, '')


def _sanitize_audio_ctype(url, upstream_ctype):
    """从回源响应 Header 得到可靠音频 Content-Type。"""
    raw = (upstream_ctype or '').strip().lower()
    if raw.startswith('audio/'):
        return raw
    if raw in ('application/octet-stream',):
        return raw
    if raw in ('application/ogg', 'application/x-ogg'):
        return 'audio/ogg'
    return _audio_ctype_from_url(url) or 'audio/mpeg'


def _audio_meta_ctype(meta):
    raw = (meta.get('ctype', '') or '').strip().lower()
    if raw.startswith('audio/') or raw == 'application/octet-stream':
        return raw
    if raw in ('application/ogg', 'application/x-ogg'):
        return 'audio/ogg'
    return ''


def _read_meta_ctype(cache_path):
    """读取 .meta 记录的上游真实 Content-Type，过滤旧版误存的错误类型。"""
    try:
        with open(cache_path + '.meta', 'r') as f:
            return _audio_meta_ctype(json.load(f))
    except Exception:
        return ''


def _write_meta_audio(cache_path, total, url, content_type=''):
    try:
        with open(cache_path + '.meta', 'w') as f:
            json.dump({'total': int(total), 'url': url or '', 'ctype': content_type or ''}, f)
        return True
    except (OSError, ValueError):
        return False


def _cached_audio_info(cache_path, target_url):
    """播放和探测共用：哨兵、实际长度、来源和声明总长必须一致。"""
    try:
        size = os.path.getsize(cache_path)
        if size <= 10240:
            return None
        with open(cache_path + '.ok') as f:
            if f.read().strip() != str(size):
                return None
        with open(cache_path + '.meta') as f:
            meta = json.load(f)
        if meta.get('total') == size and meta.get('url') == target_url:
            ctype = _audio_meta_ctype(meta)
            if ctype:
                return size, ctype
    except (OSError, ValueError, AttributeError):
        pass
    return None
