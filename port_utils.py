#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
port_utils.py — Aria 纯标准库端口冲突检测与自动顺延分配工具

设计原则：
  1. 绝不误杀用户机器上其他软件占用的端口；
  2. 优先沿用默认端口（如 8001 / 3100 / 3200 / 3201 / 18089 / 18090）：
     - 端口空闲 → 直接使用；
     - 端口被占但探针确认是 Aria 自身服务 → 返回 status='ours' 由调用方复用或回收；
     - 端口被其他软件占用 → 向后自动扫描首个空闲端口并返回 status='fallback'。
  3. 本机回环探测一律绕过系统代理（ProxyHandler({})），避免 Clash/V2Ray 截胡 127.0.0.1。
"""

import errno
import os
import socket
import urllib.error
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """本机探针和携带登录态的请求不能离开原服务，也不读取重定向正文。"""
    def http_error_302(self, req, fp, code, msg, headers):
        fp.close()
        raise urllib.error.URLError('unexpected redirect')

    http_error_301 = http_error_303 = http_error_307 = http_error_308 = http_error_302


_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())


def content_length(headers):
    """区分未声明长度和非法/冲突的消息边界。"""
    if headers is None:
        return None
    lengths = [str(v).strip(' \t') for k, v in headers.items() if k.lower() == 'content-length']
    if not lengths:
        return None
    value = lengths[0]
    if (len(lengths) != 1 or not value.isascii() or not value.isdecimal()
            or len(value) > 20 or any(k.lower() == 'transfer-encoding' for k in headers)):
        raise ValueError('invalid Content-Length')
    return int(value)


def read_http_body(response, limit=16 * 1024 * 1024):
    """也限制没有 Content-Length 的响应（含 chunked），提前断开时拒绝残片。"""
    length = content_length(response.headers)
    if length is not None and length > limit:
        raise ValueError('response too large')
    data = response.read(limit + 1)
    if len(data) > limit or (length is not None and length != len(data)):
        raise ValueError('invalid response size')
    return data


def _port(value):
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise ValueError('invalid port')
    number = int(value)
    if not 1 <= number <= 65535:
        raise ValueError('invalid port')
    return number


def _tcp_listening_on_loopback(port, timeout=0.18):
    """快速探测 127.0.0.1 / ::1 是否有任意进程正在监听该端口。"""
    for family, addr in (
        (socket.AF_INET, ('127.0.0.1', int(port))),
        (socket.AF_INET6, ('::1', int(port))),
    ):
        s = None
        try:
            s = socket.socket(family, socket.SOCK_STREAM)
            s.settimeout(timeout)
            if s.connect_ex(addr) == 0:
                return True
        except OSError:
            pass
        finally:
            if s is not None:
                try:
                    s.close()
                except OSError:
                    pass
    return False


def is_port_available(port, host='127.0.0.1'):
    """判断指定端口是否真正空闲可用（不依赖 SO_REUSEADDR，Windows 下启用 SO_EXCLUSIVEADDRUSE）。"""
    try:
        port = _port(port)
    except ValueError:
        return False
    # 若 127.0.0.1 或 ::1 已经有进程在监听（包括绑 0.0.0.0 或 :: 的第三方软件），直接判忙
    if _tcp_listening_on_loopback(port):
        return False
    bind_host = host or '127.0.0.1'
    s = None
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if os.name == 'nt' and hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            try:
                s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            except OSError:
                pass
        s.bind((bind_host, port))
        return True
    except OSError:
        return False
    finally:
        if s is not None:
            try:
                s.close()
            except OSError:
                pass


def bind_server(factory, handler, host, preferred, *, strict=False):
    """Bind before announcing a port. Never issue HTTP requests to an existing listener."""
    first = _port(preferred)
    last = first if strict else min(first + 99, 65535)
    for port in range(first, last + 1):
        # localhost can resolve to ::1 first. Do not send a browser to an IPv6 listener.
        try:
            if socket.has_ipv6:
                try:
                    with socket.socket(socket.AF_INET6, socket.SOCK_STREAM) as check:
                        check.bind(('::1', port))
                except OSError as exc:
                    if exc.errno not in (errno.EAFNOSUPPORT, errno.EADDRNOTAVAIL):
                        raise
            return factory((host, port), handler)
        except OSError as exc:
            busy = exc.errno == errno.EADDRINUSE or getattr(exc, 'winerror', None) in (10013, 10048)
            if not busy or port == last:
                raise


def probe_local_http(port, path='/', contains=None, timeout=0.6):
    """绕过系统代理探测本机 127.0.0.1:<port><path> 是否为预期 HTTP 服务。"""
    try:
        if not path.startswith('/') or path.startswith('//') or any(c in path for c in '\r\n\\'):
            return False
        url = f'http://127.0.0.1:{_port(port)}{path}'
        with _LOCAL_OPENER.open(url, timeout=timeout) as resp:
            if resp.status != 200:
                return False
            if not contains:
                return True
            body = resp.read(8192).decode('utf-8', errors='ignore')
            return contains in body
    except urllib.error.HTTPError as exc:
        exc.close()
        return False
    except Exception:
        return False


def find_available_port(preferred_port, host='127.0.0.1', max_offset=99, exclude=None, is_ours=None):
    """
    为服务解析可用端口。
    返回 (port, status):
      - status == 'free'     : 首选端口空闲
      - status == 'ours'     : 首选端口正被 Aria 自家同类服务占用（可复用或优雅重启）
      - status == 'fallback' : 首选端口被第三方软件占用，已顺延至首个空闲端口
    若范围内全部被占，抛出 RuntimeError。
    """
    preferred = _port(preferred_port)
    offset = int(max_offset)
    if offset < 0:
        raise ValueError('negative port offset')
    excluded = {int(p) for p in (exclude or ()) if p}

    if preferred not in excluded:
        if is_port_available(preferred, host):
            return preferred, 'free'
        if callable(is_ours):
            try:
                if is_ours(preferred):
                    return preferred, 'ours'
            except Exception:
                pass

    upper = min(65535, preferred + offset)
    for candidate in range(preferred + 1, upper + 1):
        if candidate in excluded:
            continue
        if is_port_available(candidate, host):
            return candidate, 'fallback'

    raise RuntimeError(f'无法在 {preferred}..{upper} 范围内找到空闲端口')
