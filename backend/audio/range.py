"""Pure-stdlib audio Range validation and preview-duration heuristics."""
import re

import port_utils


def _is_preview_probe(result, expected_sec):
    """用 total 字节数与期望时长粗判试听预览：
    - expected_sec >= 60 时，低于按 128kbps 估算总长的 42%（~54kbps）判定为试听；
    - expected_sec >= 75 时，总字节不足 580KB（约 30s 试听体积）直接判定为试听。"""
    total = int((result or {}).get('total') or 0)
    if total <= 0:
        return False
    expected_sec = int(expected_sec or 0)
    if expected_sec < 60:
        return False  # 短歌不做试听判定，避免误伤
    if expected_sec >= 75 and total < 580000:
        return True
    bytes_full = expected_sec * 16 * 1024  # 128kbps 满时长约 16KB/秒
    return total < bytes_full * 0.42


def _audio_response_span(resp, requested):
    """验证单段响应；返回绝对半开区间 [start, stop) 和独立的整曲长度。
    206 的 Content-Length 指本段，不是整曲；未知整长可以转发，但不可晋升缓存。
    """
    length = port_utils.content_length(resp.headers)
    if length == 0:
        raise ValueError('invalid audio Content-Length')
    cr = resp.headers.get('Content-Range', '').strip()
    if resp.status == 206:
        match = re.fullmatch(r'bytes\s+([0-9]+)-([0-9]+)/([0-9]+|\*)', cr, re.I)
        if not match:
            raise ValueError('missing or invalid audio Content-Range')
        start, stop = int(match[1]), int(match[2]) + 1
        total = None if match[3] == '*' else int(match[3])
        if (start >= stop or (total is not None and stop > total)
                or (length is not None and length != stop - start)):
            raise ValueError('inconsistent audio bounds')
    elif resp.status == 200 and not cr:
        start, stop, total = 0, length, length
    else:
        raise ValueError('unexpected audio response')

    request = re.fullmatch(r'bytes=([0-9]*)-([0-9]*)', requested.strip(), re.I)
    if not request or not (request[1] or request[2]):
        raise ValueError('expected one byte range')
    if request[1]:
        if start != int(request[1]):
            raise ValueError('wrong audio range start')
        # 未知整长的 200 无法承诺任何字节区间。仅零起点保留原 200 流，不写缓存。
        if request[2] and stop is not None:
            limit = int(request[2]) + 1
            # 有些 CDN 忽略起始探测 Range 返回 200 全文；只转发请求的前缀。
            if resp.status == 200:
                stop = min(stop, limit)
            if stop > limit or start >= stop:
                raise ValueError('wrong audio range end')
    elif total is None or start != max(0, total - int(request[2])) or stop != total:
        raise ValueError('wrong audio suffix range')
    return start, stop, total
