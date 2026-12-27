"""Pure-stdlib HTTP validation, redirect safety, and path-traversal guards."""
import math
import os
import re
import urllib.parse
import urllib.request

_CONTROL = re.compile(r'[\x00-\x1f\x7f]')
_DEVICE = re.compile(
    r'^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)',
    re.I,
)


def _reject_constant(value):
    raise ValueError('invalid JSON number')


def _finite_float(value):
    number = float(value)
    if not math.isfinite(number):
        raise ValueError('invalid JSON number')
    return number


class _BadRequest(ValueError):
    def __init__(self, reason, status=400):
        super().__init__(reason)
        self.status = status


def _valid_http_url(url):
    # urlsplit 会静默丢弃 CR/LF；必须在解析前检查原串。
    if not isinstance(url, str) or not url or _CONTROL.search(url) or '\\' in url or ' ' in url:
        return False
    try:
        p = urllib.parse.urlsplit(url)
        return (p.scheme in ('http', 'https') and bool(p.hostname)
                and p.username is None and '%' not in p.netloc
                and not p.netloc.endswith(':') and p.port != 0)
    except ValueError:
        return False


class _HttpRedirect(urllib.request.HTTPRedirectHandler):
    """只跟随有限次 HTTP(S) GET。不能沿用 urllib 默认的无限制 fp.read()。"""
    def http_error_302(self, req, fp, code, msg, headers):
        fp.close()
        location = headers.get('Location', '')
        if not location or _CONTROL.search(location):
            raise ValueError('invalid redirect')
        url = urllib.parse.urljoin(req.full_url, location)
        hops = getattr(req, '_hops', 0)
        if (hops >= 5 or not _valid_http_url(url) or req.get_method() != 'GET'
                or (req.type == 'https' and not url.startswith('https://'))):
            raise ValueError('unexpected redirect')
        # 仅保留媒体请求必需的头，登录态绝不随重定向传出。
        safe = {k: v for k, v in req.headers.items()
                if k.lower() in ('user-agent', 'accept', 'range', 'if-range', 'referer')}
        nxt = urllib.request.Request(url, headers=safe)
        nxt._hops = hops + 1
        return self.parent.open(nxt, timeout=req.timeout)

    http_error_301 = http_error_303 = http_error_307 = http_error_308 = http_error_302


def _asset_path(root, relative, depth=None):
    """所有文件入口在解码一次后检查，包括 Windows 盘符、设备、ADS 和目录联接。"""
    try:
        decoded = urllib.parse.unquote(relative, errors='strict')
        parts = [p for p in decoded.split('/') if p]
        if (decoded.startswith('/') or '\\' in decoded or ':' in decoded or _CONTROL.search(decoded)
                or (depth and len(parts) != depth)
                or any(p.endswith(('.', ' ')) or _DEVICE.match(p) for p in parts)):
            raise ValueError
        root = os.path.realpath(root)
        path = os.path.realpath(os.path.join(root, *parts))
        if os.path.commonpath([root, path]) != root:
            raise ValueError
        return path
    except (ValueError, OSError):
        raise _BadRequest('invalid file path', 403) from None


def _local_child(root, name):
    # JSON 中的名称是原始文件名，不做 URL 解码。写入、移动和删除均禁止链接别名。
    if not isinstance(name, str) or not name or '/' in name or '\\' in name:
        raise _BadRequest('invalid file name')
    real = _asset_path(root, urllib.parse.quote(name), 1)
    expected = os.path.join(os.path.realpath(root), name)
    if os.path.normcase(real) != os.path.normcase(expected):
        raise _BadRequest('invalid file name', 403)
    return real
