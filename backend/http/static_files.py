"""Static asset LRU caches and gzip negotiation helpers."""
import functools
import gzip
import re


@functools.lru_cache(maxsize=512)
def _raw_asset(path, mtime_ns, size):
    # 小体积静态资源（JS/CSS/JSON 等）内存直出，跳过重复 open/read 系统调用。
    with open(path, 'rb') as source:
        raw = source.read(size + 1)
    return raw if len(raw) == size else None


@functools.lru_cache(maxsize=512)
def _gzip_asset(path, mtime_ns, size):
    # mtime_ns participates in the cache key even for same-size edits.
    with open(path, 'rb') as source:
        raw = source.read(size + 1)
    return gzip.compress(raw, compresslevel=1) if len(raw) == size else None


def _accepts_gzip(header):
    for encoding in header.lower().split(','):
        name, _, params = encoding.partition(';')
        if name.strip() == 'gzip':
            return not re.fullmatch(r'\s*q\s*=\s*0(?:\.0*)?\s*', params)
    return False
