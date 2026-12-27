#!/usr/bin/env python3
"""
mods_manager.py — Aria 零服务器模组市场与本地模组管理器（纯 Python 标准库）
================================================================================
零后端成本架构：
  · 社区模组索引托管在 GitHub Pages / jsDelivr / raw.githubusercontent / Cloudflare Worker 等
    纯静态地址（多镜像自动回退），客户端直接拉取 registry.json 并核验 SHA-256。
  · 同时扫描随包附带的 mods/ 精选示例模组与用户安装目录 cache/mods_installed/，
    即使完全离线也能即刻浏览、启停、配置外观/窗口样式模组（L2）与沙箱歌词样式（L3-A）。

安全边界：
  1. 模组 ID 白名单（^[a-z0-9][a-z0-9_-]{1,48}$），严防路径穿越。
  2. ZIP 解压执行 Zip-Slip 防护、文件数上限（64）、解压体积上限（8 MB）、扩展名白名单。
  3. L2 自定义 CSS 静态安全审查：禁止 @import、expression()、javascript:、vbscript:、
     behavior:、-moz-binding、data:text/html 及远程 url(http/https/协议相对) 防追踪外泄。
  4. L3-A 歌词样式仅输出静态 HTML 供前端 <iframe sandbox="allow-scripts">（无同源权限）
     与严格 CSP 运行，后端永不执行任何模组代码。
"""
import base64
import hashlib
import io
import json
import mimetypes
import os
import re
import shutil
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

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
BUNDLED_MODS_DIR = os.path.join(PROJECT_DIR, 'mods')
INSTALLED_MODS_DIR = os.path.join(_DATA_DIR, 'mods_installed')
STATE_PATH = os.path.join(_DATA_DIR, 'mods_state.json')
CATALOG_CACHE_PATH = os.path.join(_DATA_DIR, 'mods_catalog_cache.json')

_LOCK = threading.Lock()
_CATALOG_CACHE = {'at': 0.0, 'data': None}
_CATALOG_TTL_SEC = 180.0

MOD_ID_RE = re.compile(r'^[a-z0-9][a-z0-9_-]{1,48}$')
TOKEN_KEY_RE = re.compile(r'^--aria-[a-z0-9-]+$')
ALLOWED_KINDS = ('appearance', 'visualizer', 'recipe', 'bundle')
ALLOWED_EXTS = {
    '.json', '.css', '.html', '.htm', '.js', '.svg',
    '.png', '.jpg', '.jpeg', '.webp', '.woff2', '.txt', '.md',
}
MAX_ZIP_FILES = 64
MAX_ZIP_UNCOMPRESSED = 8 * 1024 * 1024  # 8 MB
MAX_CSS_BYTES = 512 * 1024              # 512 KB
MAX_SCRIPT_BYTES = 256 * 1024           # 256 KB
MAX_HTML_BYTES = 2 * 1024 * 1024        # 2 MB

# 默认静态注册表源（零服务器：内置本地目录 + 社区 GitHub Pages / jsDelivr 可配置）
DEFAULT_REGISTRIES = [
    {
        'id': 'builtin-starter',
        'name': 'Aria 内置精选目录（离线可用）',
        'url': 'local://mods/_registry/registry.json',
        'mirrors': [],
        'enabled': True,
        'builtin': True,
    },
    {
        'id': 'aria-compound-official',
        'name': 'Aria Compound 官方线上源',
        'url': 'https://zsjsll114.github.io/aria-compound/catalog.json',
        'mirrors': [
            'https://raw.githubusercontent.com/zsjsll114/aria-compound/main/index.json',
        ],
        'enabled': True,
        'builtin': True,
    },
]

# ==================== CSS 静态安全扫描 ====================
_CSS_FORBIDDEN_PATTERNS = (
    (re.compile(r'@import\b', re.I), '禁止使用 @import 引入外部样式表'),
    (re.compile(r'expression\s*\(', re.I), '禁止使用 expression() 动态求值'),
    (re.compile(r'behavior\s*:', re.I), '禁止使用 behavior 属性'),
    (re.compile(r'-moz-binding\s*:', re.I), '禁止使用 -moz-binding 属性'),
    (re.compile(r'javascript\s*:', re.I), '禁止出现 javascript: 协议'),
    (re.compile(r'vbscript\s*:', re.I), '禁止出现 vbscript: 协议'),
    (re.compile(r'data\s*:\s*text/html', re.I), '禁止 data:text/html 载荷'),
)
_CSS_URL_RE = re.compile(r'url\(\s*([\'"]?)(.*?)\1\s*\)', re.I | re.S)


def validate_css_safety(css_text):
    """审查 L2 外观模组 CSS 安全性，返回 (ok: bool, errors: list[str])。"""
    if not isinstance(css_text, str):
        return False, ['CSS 内容必须是文本']
    if len(css_text.encode('utf-8')) > MAX_CSS_BYTES:
        return False, [f'CSS 体积超过上限 ({MAX_CSS_BYTES // 1024}KB)']
    # 剥离注释避免误报，同时防止注释混淆
    stripped = re.sub(r'/\*[\s\S]*?\*/', '', css_text)
    errors = []
    for pat, msg in _CSS_FORBIDDEN_PATTERNS:
        if pat.search(stripped):
            errors.append(msg)
    for m in _CSS_URL_RE.finditer(stripped):
        raw_ref = (m.group(2) or '').strip()
        low = raw_ref.lower()
        if not raw_ref or raw_ref.startswith('#'):
            continue
        if low.startswith(('http://', 'https://', '//', 'ftp:', 'file:', 'javascript:', 'vbscript:')):
            errors.append(f'禁止外链 url({raw_ref[:60]})，请将静态资源打包在模组内部')
        elif low.startswith('data:'):
            if not re.match(r'^data:image/(png|jpeg|jpg|webp|svg\+xml);', low):
                errors.append('仅允许图片类型的 data: URL (png/jpeg/webp/svg)')
        elif '..' in raw_ref:
            errors.append('CSS 资源路径禁止包含 ..')
    return (len(errors) == 0), errors


def _rewrite_css_asset_urls(css_text, mod_id):
    """把模组 CSS 里的相对资源引用 url(assets/bg.png) 重写为 /api/mods/asset/<id>/assets/bg.png。"""
    def _rep(m):
        quote = m.group(1) or ''
        ref = (m.group(2) or '').strip()
        if not ref or ref.startswith(('#', 'data:', '/api/mods/asset/')):
            return m.group(0)
        clean = ref.lstrip('./').replace('\\', '/')
        if '..' in clean.split('/'):
            return 'none'
        return f'url({quote}/api/mods/asset/{urllib.parse.quote(mod_id)}/{urllib.parse.quote(clean, safe="/")}{quote})'
    return _CSS_URL_RE.sub(_rep, css_text)


def _sanitize_window_cfg(raw):
    if not isinstance(raw, dict):
        return {}
    out = {}
    if 'titlebarHeight' in raw:
        try:
            h = int(round(float(raw['titlebarHeight'])))
            if 28 <= h <= 72:
                out['titlebarHeight'] = h
        except Exception:
            pass
    if 'windowRadius' in raw:
        try:
            r = int(round(float(raw['windowRadius'])))
            if 0 <= r <= 32:
                out['windowRadius'] = r
        except Exception:
            pass
    if 'railWidth' in raw:
        try:
            w = int(round(float(raw['railWidth'])))
            if 64 <= w <= 280:
                out['railWidth'] = w
        except Exception:
            pass
    ts = str(raw.get('titlebarStyle') or '').strip().lower()
    if ts in ('default', 'compact', 'macos-dots', 'floating', 'minimal'):
        out['titlebarStyle'] = ts
    cp = str(raw.get('chromePreset') or '').strip().lower()
    if cp in ('default', 'glass', 'liquid-glass', 'material3', 'flat', 'paper', 'cyber', 'minimal'):
        out['chromePreset'] = cp
    pos = str(raw.get('controlsPosition') or '').strip().lower()
    if pos in ('right', 'left'):
        out['controlsPosition'] = pos
    wb = str(raw.get('windowBorder') or '').strip()
    if wb and len(wb) <= 80 and not re.search(r'[;{}<>()]|url|expression|javascript', wb, re.I):
        if wb == 'none' or re.match(r'^(#[0-9a-fA-F]{3,8}|rgba?\([\d.,\s%]+\)|[a-zA-Z]+)$', wb):
            out['windowBorder'] = wb
    return out


def _sanitize_layout_cfg(raw):
    """白名单校验 L2+ 布局结构配置（允许模组深度重塑导轨/底栏/舞台布局）。"""
    if not isinstance(raw, dict):
        return {}
    out = {}
    rm = str(raw.get('railMode') or '').strip().lower()
    if rm in ('default', 'm3-rail', 'm3-drawer', 'top-nav', 'floating-sidebar', 'floating-rail'):
        out['railMode'] = rm
    bb = str(raw.get('bottomBarStyle') or '').strip().lower()
    if bb in ('default', 'floating-pill', 'docked', 'compact', 'apple-pill', 'glass-dock'):
        out['bottomBarStyle'] = bb
    sl = str(raw.get('stageLayout') or '').strip().lower()
    if sl in ('default', 'm3-split', 'centered', 'editorial', 'liquid-glass', 'minimal'):
        out['stageLayout'] = sl
    hs = str(raw.get('headerStyle') or '').strip().lower()
    if hs in ('default', 'm3-appbar', 'floating-pill', 'liquid-bar'):
        out['headerStyle'] = hs
    dn = str(raw.get('density') or '').strip().lower()
    if dn in ('default', 'compact', 'comfortable', 'spacious'):
        out['density'] = dn
    if 'dynamicColor' in raw:
        out['dynamicColor'] = bool(raw.get('dynamicColor'))
    return out


def _sanitize_tokens(raw):
    if not isinstance(raw, dict):
        return {}
    out = {}
    for k, v in raw.items():
        if not isinstance(k, str) or not TOKEN_KEY_RE.match(k):
            continue
        if not isinstance(v, str):
            continue
        sv = v.strip()
        if not sv or len(sv) > 160:
            continue
        if re.search(r'[;{}<>]|url\s*\(|expression\s*\(|javascript\s*:', sv, re.I):
            continue
        out[k] = sv
    return out


def _sanitize_schema(raw_list):
    if not isinstance(raw_list, list):
        return []
    out = []
    for it in raw_list[:24]:
        if not isinstance(it, dict):
            continue
        key = str(it.get('key') or '').strip()
        if not re.match(r'^[a-zA-Z][a-zA-Z0-9_-]{0,31}$', key):
            continue
        typ = str(it.get('type') or 'range').strip().lower()
        if typ not in ('range', 'toggle', 'select', 'color'):
            continue
        item = {
            'key': key,
            'label': str(it.get('label') or key)[:40],
            'type': typ,
            'default': it.get('default'),
        }
        if typ == 'range':
            try:
                item['min'] = float(it.get('min', 0))
                item['max'] = float(it.get('max', 100))
                item['step'] = float(it.get('step', 1)) or 1
                item['unit'] = str(it.get('unit') or '')[:10]
            except Exception:
                continue
        elif typ == 'select':
            opts = it.get('options') or []
            clean_opts = []
            for o in opts[:16]:
                if isinstance(o, dict) and o.get('value') is not None:
                    clean_opts.append({
                        'value': str(o.get('value'))[:32],
                        'label': str(o.get('label') or o.get('value'))[:40],
                    })
            if not clean_opts:
                continue
            item['options'] = clean_opts
        out.append(item)
    return out


def _slugify_id(raw, fallback='custom-mod'):
    s = re.sub(r'[^a-z0-9_-]+', '-', str(raw or '').strip().lower()).strip('-_')
    if len(s) < 2:
        s = fallback
    if not s[0].isalnum():
        s = 'm' + s
    return s[:48]


# ==================== 状态持久化 ====================
def _default_state():
    return {
        'enabled': [],            # 按启用顺序排列的 mod id 列表
        'disabledDefaults': [],   # 用户显式停用的 defaultEnabled 内置社区模组
        'modSettings': {},        # { mod_id: { key: val } }
        'registries': [dict(r) for r in DEFAULT_REGISTRIES],
        'safeMode': False,
    }


def _load_state():
    st = _default_state()
    try:
        with open(STATE_PATH, 'r', encoding='utf-8') as f:
            raw = json.load(f)
        if isinstance(raw, dict):
            if isinstance(raw.get('enabled'), list):
                st['enabled'] = [str(x) for x in raw['enabled'] if isinstance(x, str)]
            if isinstance(raw.get('disabledDefaults'), list):
                st['disabledDefaults'] = [str(x) for x in raw['disabledDefaults'] if isinstance(x, str)]
            if isinstance(raw.get('modSettings'), dict):
                st['modSettings'] = raw['modSettings']
            if isinstance(raw.get('registries'), list) and raw['registries']:
                # 确保内置目录与官方线上源始终在列（已存在则保留用户的启停状态）
                regs = [r for r in raw['registries'] if isinstance(r, dict) and r.get('url')]
                existing_ids = {r.get('id') for r in regs}
                missing = [dict(dr) for dr in DEFAULT_REGISTRIES if dr['id'] not in existing_ids]
                if missing:
                    # builtin-starter 置前，其余官方线上源追加
                    for dr in reversed(missing):
                        if dr['id'] == 'builtin-starter':
                            regs.insert(0, dr)
                        else:
                            regs.append(dr)
                st['registries'] = regs
            st['safeMode'] = bool(raw.get('safeMode', False))
    except Exception:
        pass
    return st


def _save_state(st):
    try:
        os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
        with open(STATE_PATH, 'w', encoding='utf-8') as f:
            json.dump(st, f, ensure_ascii=False, indent=2)
    except Exception:
        pass


# ==================== 模组解析与发现 ====================
def _read_mod_from_dir(mod_dir, source_scope='installed'):
    manifest_path = os.path.join(mod_dir, 'manifest.json')
    if not os.path.isfile(manifest_path):
        return None
    try:
        with open(manifest_path, 'r', encoding='utf-8') as f:
            raw = json.load(f)
    except Exception:
        return None
    if not isinstance(raw, dict):
        return None
    mod_id = str(raw.get('id') or os.path.basename(mod_dir)).strip().lower()
    if not MOD_ID_RE.match(mod_id):
        return None
    kind = str(raw.get('kind') or 'appearance').strip().lower()
    if kind not in ALLOWED_KINDS:
        kind = 'appearance'

    tokens = _sanitize_tokens(raw.get('tokens'))
    window_cfg = _sanitize_window_cfg(raw.get('window'))
    layout_cfg = _sanitize_layout_cfg(raw.get('layout'))
    mod_schema = _sanitize_schema(raw.get('settingsSchema'))
    styles = []
    css_errors = []
    for rel in (raw.get('styles') or []):
        if not isinstance(rel, str):
            continue
        clean_rel = rel.lstrip('./').replace('\\', '/')
        full = os.path.abspath(os.path.join(mod_dir, clean_rel))
        if os.path.commonpath([os.path.abspath(mod_dir), full]) != os.path.abspath(mod_dir):
            css_errors.append(f'非法样式路径：{rel}')
            continue
        if os.path.isfile(full):
            try:
                with open(full, 'r', encoding='utf-8') as cf:
                    text = cf.read()
                ok_css, errs = validate_css_safety(text)
                if not ok_css:
                    css_errors.extend(errs)
                else:
                    styles.append({'file': clean_rel, 'css': _rewrite_css_asset_urls(text, mod_id)})
            except Exception as e:
                css_errors.append(str(e))

    script_info = None
    script_rel_raw = str(raw.get('script') or '').strip()
    if script_rel_raw:
        clean_script = script_rel_raw.lstrip('./').replace('\\', '/')
        script_full = os.path.abspath(os.path.join(mod_dir, clean_script))
        if (
            clean_script.lower().endswith('.js')
            and os.path.commonpath([os.path.abspath(mod_dir), script_full]) == os.path.abspath(mod_dir)
            and os.path.isfile(script_full)
            and os.path.getsize(script_full) <= MAX_SCRIPT_BYTES
        ):
            script_info = {'file': clean_script, 'path': script_full}

    visualizer = None
    vis_raw = raw.get('visualizer')
    if isinstance(vis_raw, dict) and vis_raw.get('builtinMode') and source_scope == 'bundled':
        bmode = str(vis_raw.get('builtinMode') or '').strip()
        if re.match(r'^[a-z0-9_-]{2,32}$', bmode):
            visualizer = {
                'modeId': str(vis_raw.get('modeId') or bmode).strip(),
                'builtinMode': bmode,
                'title': str(vis_raw.get('title') or raw.get('name') or mod_id)[:40],
                'desc': str(vis_raw.get('desc') or raw.get('description') or '')[:160],
                'entry': '',
                'entryPath': '',
                'settingsSchema': _sanitize_schema(vis_raw.get('settingsSchema')),
            }
    elif isinstance(vis_raw, dict) and vis_raw.get('entry'):
        entry_rel = str(vis_raw['entry']).lstrip('./').replace('\\', '/')
        entry_full = os.path.abspath(os.path.join(mod_dir, entry_rel))
        if os.path.commonpath([os.path.abspath(mod_dir), entry_full]) == os.path.abspath(mod_dir) and os.path.isfile(entry_full):
            mode_slug = _slugify_id(vis_raw.get('modeId') or f'mod_{mod_id}', f'mod_{mod_id}')
            if not mode_slug.startswith('mod_'):
                mode_slug = 'mod_' + mode_slug
            visualizer = {
                'modeId': mode_slug,
                'title': str(vis_raw.get('title') or raw.get('name') or mod_id)[:40],
                'desc': str(vis_raw.get('desc') or raw.get('description') or '')[:160],
                'entry': entry_rel,
                'entryPath': entry_full,
                'settingsSchema': _sanitize_schema(vis_raw.get('settingsSchema')),
            }

    tier = str(raw.get('tier') or '').strip()
    if not tier:
        if visualizer and visualizer.get('builtinMode'):
            tier = 'L3-N'
        elif visualizer and (styles or tokens or window_cfg or layout_cfg or script_info):
            tier = 'L2+L3-A'
        elif visualizer:
            tier = 'L3-A'
        elif layout_cfg or script_info:
            tier = 'L2+'
        elif kind == 'recipe' and not styles and not window_cfg:
            tier = 'L1'
        else:
            tier = 'L2'

    native_baseline = bool(raw.get('nativeBaseline'))
    default_enabled = bool(raw.get('defaultEnabled')) and source_scope == 'bundled'
    perms = []
    if native_baseline:
        perms.append('恢复 Aria 原生默认外观与窗口样式（保留歌词视觉器）')
    if tokens:
        perms.append('覆盖设计令牌 (--aria-*)')
    if styles:
        perms.append('注入已校验自定义 CSS')
    if window_cfg:
        perms.append('调整窗口与标题栏外观')
    if layout_cfg:
        perms.append('重塑工作区/导轨/底栏/舞台布局结构')
    if script_info:
        perms.append('运行模组交互增强脚本（水波纹/动态取色/滤镜，停用自动卸载）')
    if visualizer:
        if visualizer.get('builtinMode'):
            perms.append('托管社区移植内置歌词引擎（默认开启，可随时在市场中启停）')
        else:
            perms.append('iframe 隔离沙箱歌词视觉器（无网络与同源权限）')
    if isinstance(raw.get('recipe'), dict):
        perms.append('应用 L1 视觉配方参数')

    preview = ''
    prev_rel = str(raw.get('preview') or '').strip()
    if prev_rel and not prev_rel.startswith(('http://', 'https://', '//')):
        clean_prev = prev_rel.lstrip('./').replace('\\', '/')
        full_prev = os.path.abspath(os.path.join(mod_dir, clean_prev))
        if os.path.commonpath([os.path.abspath(mod_dir), full_prev]) == os.path.abspath(mod_dir) and os.path.isfile(full_prev):
            preview = f'/api/mods/asset/{urllib.parse.quote(mod_id)}/{urllib.parse.quote(clean_prev, safe="/")}'

    return {
        'id': mod_id,
        'name': str(raw.get('name') or mod_id)[:60],
        'version': str(raw.get('version') or '1.0.0')[:24],
        'author': str(raw.get('author') or 'Community')[:48],
        'description': str(raw.get('description') or '')[:260],
        'kind': kind,
        'tier': tier,
        'tags': [str(t)[:24] for t in (raw.get('tags') or [])[:8] if isinstance(t, str)],
        'homepage': str(raw.get('homepage') or '')[:200],
        'preview': preview,
        'previewGradient': str(raw.get('previewGradient') or '')[:220],
        'sourceScope': source_scope,  # 'bundled' | 'installed'
        'removable': source_scope == 'installed',
        'nativeBaseline': native_baseline,
        'defaultEnabled': default_enabled,
        'dir': mod_dir,
        'tokens': tokens,
        'window': window_cfg,
        'layout': layout_cfg,
        'settingsSchema': mod_schema,
        'script': script_info,
        'styles': styles,
        'cssErrors': css_errors,
        'visualizer': visualizer,
        'recipe': raw.get('recipe') if isinstance(raw.get('recipe'), dict) else None,
        'permissions': perms,
    }


def _read_legacy_theme_file(json_path, source_scope='bundled'):
    """兼容既有 mods/*.aria-theme.json（L1 视觉配方模组）。"""
    try:
        with open(json_path, 'r', encoding='utf-8') as f:
            raw = json.load(f)
    except Exception:
        return None
    if not isinstance(raw, dict) or raw.get('ariaTheme') != 1 or not isinstance(raw.get('recipe'), dict):
        return None
    stem = os.path.basename(json_path)
    stem = re.sub(r'\.aria-theme\.json$', '', stem, flags=re.I)
    mod_id = _slugify_id(stem, 'theme-recipe')
    return {
        'id': mod_id,
        'name': str(raw.get('name') or mod_id)[:60],
        'version': str(raw.get('version') or '1.0.0')[:24],
        'author': str(raw.get('author') or 'Aria')[:48],
        'description': str(raw.get('description') or 'L1 视觉配方主题包')[:260],
        'kind': 'recipe',
        'tier': 'L1',
        'tags': ['视觉配方', 'L1 安全JSON'],
        'homepage': '',
        'preview': '',
        'previewGradient': 'linear-gradient(135deg, #1b2434 0%, #34527a 55%, #8ab4f8 100%)',
        'sourceScope': source_scope,
        'removable': source_scope == 'installed',
        'dir': os.path.dirname(json_path),
        'filePath': json_path,
        'tokens': _sanitize_tokens((raw.get('recipe') or {}).get('tokens')),
        'window': {},
        'styles': [],
        'cssErrors': [],
        'visualizer': None,
        'recipe': raw.get('recipe'),
        'rawThemeMod': raw,
        'permissions': ['应用 L1 视觉配方参数（纯 JSON 白名单）'],
    }


def scan_all_mods():
    """扫描内置 mods/ 与用户 cache/mods_installed/，用户安装同名时覆盖内置版本。"""
    found = {}
    for scope, root_dir in (('bundled', BUNDLED_MODS_DIR), ('installed', INSTALLED_MODS_DIR)):
        if not os.path.isdir(root_dir):
            continue
        try:
            entries = sorted(os.listdir(root_dir))
        except Exception:
            continue
        for entry in entries:
            full = os.path.join(root_dir, entry)
            if os.path.isdir(full):
                mod = _read_mod_from_dir(full, source_scope=scope)
                if mod:
                    found[mod['id']] = mod
            elif os.path.isfile(full) and entry.lower().endswith('.aria-theme.json'):
                mod = _read_legacy_theme_file(full, source_scope=scope)
                if mod:
                    found[mod['id']] = mod
    return found


def _effective_enabled_set(mods, enabled_ids, safe_mode, disabled_defaults=None):
    disabled_def = set(disabled_defaults or ())
    en = set() if safe_mode else {mid for mid in enabled_ids if mid in mods}
    if not safe_mode:
        for mid, m in mods.items():
            if m.get('defaultEnabled') and mid not in disabled_def:
                en.add(mid)
    has_custom_appearance = any(
        (mods.get(mid) or {}).get('kind') == 'appearance' and not (mods.get(mid) or {}).get('nativeBaseline')
        for mid in en
    )
    if not has_custom_appearance:
        for mid, m in mods.items():
            if m.get('nativeBaseline'):
                en.add(mid)
    return en


def _public_mod_summary(mod, enabled_set, mod_settings):
    vis = None
    if mod.get('visualizer'):
        v = mod['visualizer']
        vis = {
            'modeId': v['modeId'],
            'title': v['title'],
            'desc': v['desc'],
            'settingsSchema': v.get('settingsSchema') or [],
        }
    return {
        'id': mod['id'],
        'name': mod['name'],
        'version': mod['version'],
        'author': mod['author'],
        'description': mod['description'],
        'kind': mod['kind'],
        'tier': mod['tier'],
        'tags': mod['tags'],
        'homepage': mod['homepage'],
        'preview': mod['preview'],
        'previewGradient': mod['previewGradient'],
        'sourceScope': mod['sourceScope'],
        'removable': mod['removable'],
        'nativeBaseline': bool(mod.get('nativeBaseline')),
        'defaultEnabled': bool(mod.get('defaultEnabled')),
        'enabled': mod['id'] in enabled_set,
        'hasTokens': bool(mod.get('tokens')),
        'hasStyles': bool(mod.get('styles')),
        'hasWindow': bool(mod.get('window')),
        'hasLayout': bool(mod.get('layout')),
        'hasScript': bool(mod.get('script')),
        'hasVisualizer': bool(vis),
        'hasRecipe': bool(mod.get('recipe')),
        'visualizer': vis,
        'window': mod.get('window') or {},
        'layout': mod.get('layout') or {},
        'settingsSchema': mod.get('settingsSchema') or [],
        'permissions': mod.get('permissions') or [],
        'cssErrors': mod.get('cssErrors') or [],
        'settings': dict((mod_settings or {}).get(mod['id']) or {}),
    }


def list_mods():
    with _LOCK:
        st = _load_state()
        mods = scan_all_mods()
        en_set = _effective_enabled_set(mods, st['enabled'], st.get('safeMode'), st.get('disabledDefaults'))
        # 过滤已不存在的旧启用记录
        items = [_public_mod_summary(m, en_set, st['modSettings']) for m in mods.values()]
        return {
            'ok': True,
            'safeMode': bool(st.get('safeMode', False)),
            'enabledOrder': [mid for mid in st['enabled'] if mid in mods],
            'mods': items,
        }


def get_active_bundle():
    """一次返回所有已启用模组的运行载荷（L2 CSS/tokens/window + L3-A HTML + 设置），启动零多次往返。"""
    with _LOCK:
        st = _load_state()
        if st.get('safeMode'):
            return {'ok': True, 'safeMode': True, 'appearanceMods': [], 'visualizers': [], 'builtinVisualizers': [], 'recipes': []}
        mods = scan_all_mods()
        en_set = _effective_enabled_set(mods, st['enabled'], False, st.get('disabledDefaults'))
        appearance_mods = []
        visualizers = []
        builtin_visualizers = []
        recipes = []
        for mid, m in mods.items():
            v = m.get('visualizer')
            if v and v.get('builtinMode'):
                builtin_visualizers.append({
                    'id': m['id'],
                    'name': m['name'],
                    'author': m['author'],
                    'modeId': v['modeId'],
                    'builtinMode': v['builtinMode'],
                    'title': v['title'],
                    'desc': v['desc'],
                    'enabled': mid in en_set,
                })
        for mid in st['enabled']:
            mod = mods.get(mid)
            if not mod or mod.get('cssErrors'):
                continue
            user_cfg = dict((st.get('modSettings') or {}).get(mid) or {})
            if mod.get('tokens') or mod.get('styles') or mod.get('window') or mod.get('layout') or mod.get('script'):
                merged_app_settings = {}
                for field in (mod.get('settingsSchema') or []):
                    merged_app_settings[field['key']] = field.get('default')
                merged_app_settings.update(user_cfg)
                script_src = ''
                if mod.get('script') and os.path.isfile(mod['script']['path']):
                    try:
                        with open(mod['script']['path'], 'r', encoding='utf-8') as sf:
                            script_src = sf.read(MAX_SCRIPT_BYTES)
                    except Exception:
                        script_src = ''
                appearance_mods.append({
                    'id': mod['id'],
                    'name': mod['name'],
                    'tokens': mod.get('tokens') or {},
                    'window': mod.get('window') or {},
                    'layout': mod.get('layout') or {},
                    'settingsSchema': mod.get('settingsSchema') or [],
                    'settings': merged_app_settings,
                    'css': '\n\n'.join(s['css'] for s in (mod.get('styles') or [])),
                    'script': script_src,
                })
            if mod.get('visualizer') and mod['visualizer'].get('entryPath'):
                v = mod['visualizer']
                html = ''
                try:
                    with open(v['entryPath'], 'r', encoding='utf-8') as f:
                        html = f.read(MAX_HTML_BYTES)
                except Exception:
                    html = ''
                if html:
                    # 合并 schema 默认值与用户覆盖值
                    merged_settings = {}
                    for field in (v.get('settingsSchema') or []):
                        merged_settings[field['key']] = field.get('default')
                    merged_settings.update(user_cfg)
                    visualizers.append({
                        'id': mod['id'],
                        'name': mod['name'],
                        'author': mod['author'],
                        'modeId': v['modeId'],
                        'title': v['title'],
                        'desc': v['desc'],
                        'previewGradient': mod.get('previewGradient') or '',
                        'entryHtml': html,
                        'settingsSchema': v.get('settingsSchema') or [],
                        'settings': merged_settings,
                    })
            if mod.get('recipe') and mod.get('kind') == 'recipe':
                recipes.append({
                    'id': mod['id'],
                    'name': mod['name'],
                    'rawThemeMod': mod.get('rawThemeMod') or {
                        'ariaTheme': 1,
                        'name': mod['name'],
                        'author': mod['author'],
                        'description': mod['description'],
                        'recipe': mod['recipe'],
                    },
                })
        return {
            'ok': True,
            'safeMode': False,
            'appearanceMods': appearance_mods,
            'visualizers': visualizers,
            'builtinVisualizers': builtin_visualizers,
            'recipes': recipes,
        }


def toggle_mod(mod_id, enabled):
    mid = str(mod_id or '').strip().lower()
    with _LOCK:
        mods = scan_all_mods()
        if mid not in mods:
            return {'ok': False, 'err': '未找到该模组'}
        mod = mods[mid]
        if enabled and mod.get('cssErrors'):
            return {'ok': False, 'err': '模组未通过 CSS 安全校验：' + '; '.join(mod['cssErrors'][:3])}
        st = _load_state()
        st['safeMode'] = False
        cur = [x for x in st['enabled'] if x != mid]
        dis_def = [x for x in st.get('disabledDefaults', []) if x != mid]
        if enabled:
            # 同为纯外观/窗口主题皮肤时，默认与其它 L2 外观模组互斥，避免两套整页 CSS 互相打架；
            # L3-A / L3-N 歌词视觉器允许多个同时启用并在「切换样式」里自由切换！
            if mod['kind'] == 'appearance':
                cur = [x for x in cur if (mods.get(x) or {}).get('kind') != 'appearance']
            # 原生默认外观基线模组本身不写入自定义覆盖列表，清空其余外观模组即自动生效
            if not mod.get('nativeBaseline') and not mod.get('defaultEnabled'):
                cur.append(mid)
        else:
            if mod.get('defaultEnabled'):
                dis_def.append(mid)
        st['enabled'] = cur
        st['disabledDefaults'] = dis_def
        _save_state(st)
    return {'ok': True, 'id': mid, 'enabled': bool(enabled), 'bundle': get_active_bundle()}


def update_mod_settings(mod_id, patch):
    mid = str(mod_id or '').strip().lower()
    if not isinstance(patch, dict):
        return {'ok': False, 'err': '参数格式错误'}
    with _LOCK:
        mods = scan_all_mods()
        if mid not in mods:
            return {'ok': False, 'err': '未找到该模组'}
        st = _load_state()
        cur = dict((st.get('modSettings') or {}).get(mid) or {})
        for k, v in patch.items():
            if isinstance(k, str) and len(k) <= 40 and isinstance(v, (int, float, bool, str)):
                cur[k] = v
        st.setdefault('modSettings', {})[mid] = cur
        _save_state(st)
    return {'ok': True, 'id': mid, 'settings': cur, 'bundle': get_active_bundle()}


def safe_reset_all():
    with _LOCK:
        st = _load_state()
        st['enabled'] = []
        st['disabledDefaults'] = []
        st['safeMode'] = False
        _save_state(st)
    return {'ok': True, 'bundle': get_active_bundle()}


def uninstall_mod(mod_id):
    mid = str(mod_id or '').strip().lower()
    if not MOD_ID_RE.match(mid):
        return {'ok': False, 'err': '非法模组 ID'}
    with _LOCK:
        st = _load_state()
        st['enabled'] = [x for x in st['enabled'] if x != mid]
        st.get('modSettings', {}).pop(mid, None)
        _save_state(st)
        target_dir = os.path.join(INSTALLED_MODS_DIR, mid)
        target_theme = os.path.join(INSTALLED_MODS_DIR, f'{mid}.aria-theme.json')
        removed = False
        if os.path.isdir(target_dir):
            shutil.rmtree(target_dir, ignore_errors=True)
            removed = True
        if os.path.isfile(target_theme):
            try:
                os.remove(target_theme)
                removed = True
            except Exception:
                pass
        if not removed:
            return {'ok': False, 'err': '内置精选模组不可卸载（可直接关闭开关停用）'}
    return {'ok': True, 'id': mid, 'bundle': get_active_bundle()}


# ==================== 安装（ZIP / .aria-theme.json / 远程 GitHub） ====================
def _install_zip_bytes(raw_bytes, expected_sha256=''):
    if expected_sha256:
        actual = hashlib.sha256(raw_bytes).hexdigest().lower()
        if actual != str(expected_sha256).strip().lower():
            return {'ok': False, 'err': f'SHA-256 校验失败（期望 {expected_sha256[:12]}…，实际 {actual[:12]}…）'}
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes))
    except Exception:
        return {'ok': False, 'err': '压缩包损坏或不是有效的 ZIP / .aria-mod.zip 文件'}

    with zf:
        infos = [i for i in zf.infolist() if not i.is_dir()]
        if not infos:
            return {'ok': False, 'err': '模组压缩包为空'}
        if len(infos) > MAX_ZIP_FILES:
            return {'ok': False, 'err': f'模组内文件数超过限制 ({MAX_ZIP_FILES})'}

        # 检测统一根目录（例如 GitHub zipball 会包一层 repo-main/）
        clean_entries = []
        total_size = 0
        for info in infos:
            raw_name = info.filename.replace('\\', '/')
            if raw_name.startswith('/'):
                return {'ok': False, 'err': f'检测到绝对路径（Zip-Slip 防护拦截）：{info.filename}'}
            parts = [p for p in raw_name.split('/') if p]
            if not parts:
                continue
            if any(p == '..' for p in parts) or ':' in parts[0]:
                return {'ok': False, 'err': f'检测到不安全压缩包路径（Zip-Slip 防护拦截）：{info.filename}'}
            if parts[0] == '__MACOSX' or any(p.startswith('.') for p in parts):
                continue
            # 拒绝符号链接
            if (info.external_attr >> 16) & 0o120000 == 0o120000:
                return {'ok': False, 'err': f'模组包不允许包含符号链接：{info.filename}'}
            total_size += info.file_size
            if total_size > MAX_ZIP_UNCOMPRESSED:
                return {'ok': False, 'err': f'模组解压体积超过上限 ({MAX_ZIP_UNCOMPRESSED // (1024 * 1024)}MB)'}
            clean_entries.append((parts, info))

        if not clean_entries:
            return {'ok': False, 'err': '模组包内无有效文件'}

        # 找到 manifest.json 所在层并剥离共同前缀
        manifest_prefix = None
        for parts, _ in clean_entries:
            if parts[-1].lower() == 'manifest.json':
                if manifest_prefix is None or len(parts) < len(manifest_prefix) + 1:
                    manifest_prefix = parts[:-1]
        if manifest_prefix is None:
            return {'ok': False, 'err': '模组包缺少 manifest.json 清单文件'}

        extracted_files = {}
        for parts, info in clean_entries:
            if manifest_prefix and parts[:len(manifest_prefix)] != manifest_prefix:
                continue
            rel_parts = parts[len(manifest_prefix):]
            if not rel_parts:
                continue
            rel_path = '/'.join(rel_parts)
            ext = os.path.splitext(rel_path)[1].lower()
            if ext not in ALLOWED_EXTS:
                return {'ok': False, 'err': f'包含不允许的文件类型：{rel_path}'}
            extracted_files[rel_path] = zf.read(info)

        manifest_bytes = extracted_files.get('manifest.json')
        if not manifest_bytes:
            return {'ok': False, 'err': '读取 manifest.json 失败'}
        try:
            manifest = json.loads(manifest_bytes.decode('utf-8'))
        except Exception:
            return {'ok': False, 'err': 'manifest.json 不是合法 JSON'}
        if not isinstance(manifest, dict):
            return {'ok': False, 'err': 'manifest.json 顶层必须为对象'}

        mod_id = _slugify_id(manifest.get('id') or manifest.get('name'), 'community-mod')
        if not MOD_ID_RE.match(mod_id):
            return {'ok': False, 'err': '模组 ID 不合法（需 2~49 位小写字母/数字/短横线）'}
        manifest['id'] = mod_id

        # 预先执行 CSS 安全校验（不合法则一个字节都不落盘！）
        for rel in (manifest.get('styles') or []):
            clean_rel = str(rel or '').lstrip('./').replace('\\', '/')
            if clean_rel not in extracted_files:
                return {'ok': False, 'err': f'manifest 声明的样式文件不存在：{clean_rel}'}
            ok_css, errs = validate_css_safety(extracted_files[clean_rel].decode('utf-8', 'replace'))
            if not ok_css:
                return {'ok': False, 'err': 'CSS 安全校验未通过：' + '; '.join(errs[:3])}

        vis = manifest.get('visualizer')
        if isinstance(vis, dict) and vis.get('entry'):
            clean_ent = str(vis['entry']).lstrip('./').replace('\\', '/')
            if clean_ent not in extracted_files:
                return {'ok': False, 'err': f'manifest 声明的歌词视觉入口不存在：{clean_ent}'}

        script_rel = manifest.get('script')
        if isinstance(script_rel, str) and script_rel.strip():
            clean_sc = script_rel.strip().lstrip('./').replace('\\', '/')
            if not clean_sc.lower().endswith('.js'):
                return {'ok': False, 'err': f'manifest.script 必须是 .js 文件：{clean_sc}'}
            if clean_sc not in extracted_files:
                return {'ok': False, 'err': f'manifest 声明的交互脚本不存在：{clean_sc}'}
            if len(extracted_files[clean_sc]) > MAX_SCRIPT_BYTES:
                return {'ok': False, 'err': f'交互脚本超过体积上限 ({MAX_SCRIPT_BYTES // 1024}KB)'}

        # 原子写入目标目录
        os.makedirs(INSTALLED_MODS_DIR, exist_ok=True)
        dest_dir = os.path.join(INSTALLED_MODS_DIR, mod_id)
        tmp_dir = dest_dir + f'.tmp_{int(time.time() * 1000)}'
        try:
            os.makedirs(tmp_dir, exist_ok=True)
            for rel_path, content in extracted_files.items():
                if rel_path == 'manifest.json':
                    content = json.dumps(manifest, ensure_ascii=False, indent=2).encode('utf-8')
                out_path = os.path.abspath(os.path.join(tmp_dir, rel_path))
                if os.path.commonpath([os.path.abspath(tmp_dir), out_path]) != os.path.abspath(tmp_dir):
                    raise ValueError('Path escape')
                os.makedirs(os.path.dirname(out_path), exist_ok=True)
                with open(out_path, 'wb') as f:
                    f.write(content)
            if os.path.isdir(dest_dir):
                shutil.rmtree(dest_dir, ignore_errors=True)
            os.replace(tmp_dir, dest_dir)
        except Exception as e:
            shutil.rmtree(tmp_dir, ignore_errors=True)
            return {'ok': False, 'err': f'安装落盘失败：{e}'}

        mod = _read_mod_from_dir(dest_dir, source_scope='installed')
        if not mod:
            return {'ok': False, 'err': '安装后解析 manifest 失败'}
        return {'ok': True, 'id': mod['id'], 'mod': _public_mod_summary(mod, set(), {})}


def install_local_file(file_name, content_b64):
    fname = str(file_name or '').strip()
    if not content_b64:
        return {'ok': False, 'err': '文件内容为空'}
    try:
        raw = base64.b64decode(content_b64)
    except Exception:
        return {'ok': False, 'err': '文件编码无效'}
    if len(raw) > MAX_ZIP_UNCOMPRESSED:
        return {'ok': False, 'err': '文件体积超出 8MB 限制'}

    # 兼容直接拖入 .aria-theme.json（L1 视觉配方）
    if fname.lower().endswith('.json'):
        try:
            obj = json.loads(raw.decode('utf-8'))
        except Exception:
            return {'ok': False, 'err': 'JSON 文件解析失败'}
        if not isinstance(obj, dict) or obj.get('ariaTheme') != 1 or not isinstance(obj.get('recipe'), dict):
            return {'ok': False, 'err': '仅支持 .aria-theme.json (ariaTheme:1) 或 .aria-mod.zip 模组包'}
        mod_id = _slugify_id(obj.get('name') or os.path.splitext(fname)[0], 'theme-mod')
        os.makedirs(INSTALLED_MODS_DIR, exist_ok=True)
        out_path = os.path.join(INSTALLED_MODS_DIR, f'{mod_id}.aria-theme.json')
        with open(out_path, 'wb') as f:
            f.write(raw)
        mod = _read_legacy_theme_file(out_path, source_scope='installed')
        return {'ok': True, 'id': mod_id, 'mod': _public_mod_summary(mod, set(), {}) if mod else None}

    return _install_zip_bytes(raw)


def _expand_github_repo_urls(raw_url):
    """支持直接粘贴 GitHub 仓库主页（自动尝试 main/master zipball）或直链 URL。"""
    u = str(raw_url or '').strip()
    if not u:
        return []
    m = re.match(r'^https?://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)/?$', u)
    if m:
        owner, repo = m.group(1), m.group(2).removesuffix('.git')
        return [
            f'https://codeload.github.com/{owner}/{repo}/zip/refs/heads/main',
            f'https://codeload.github.com/{owner}/{repo}/zip/refs/heads/master',
        ]
    return [u]


def install_remote_mod(url, mirrors=None, sha256=''):
    candidates = []
    for u in ([url] + list(mirrors or [])):
        candidates.extend(_expand_github_repo_urls(u))
    candidates = [u for u in candidates if isinstance(u, str) and u.startswith(('http://', 'https://'))]
    if not candidates:
        return {'ok': False, 'err': '请提供有效的 HTTPS/HTTP 模组包或 GitHub 仓库地址'}

    last_err = '下载失败'
    raw = None
    hit_url = ''
    for u in candidates:
        req = urllib.request.Request(u, headers={'User-Agent': 'Aria-ModMarket/1.0'})
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = resp.read(MAX_ZIP_UNCOMPRESSED + 1)
            if len(data) > MAX_ZIP_UNCOMPRESSED:
                return {'ok': False, 'err': '远程模组包体积超过 8MB 限制'}
            raw = data
            hit_url = u
            break
        except Exception as e:
            last_err = f'{u}: {str(e)[:100]}'
    if raw is None:
        return {'ok': False, 'err': f'拉取远程模组失败（已尝试 {len(candidates)} 个源）：{last_err}'}

    if hit_url.lower().endswith('.json') or (raw[:1] == b'{' and not raw.startswith(b'PK')):
        return install_local_file(os.path.basename(urllib.parse.urlsplit(hit_url).path) or 'remote.aria-theme.json', base64.b64encode(raw).decode('ascii'))
    return _install_zip_bytes(raw, expected_sha256=sha256)


def _load_catalog_disk_cache():
    try:
        with open(CATALOG_CACHE_PATH, 'r', encoding='utf-8') as f:
            raw = json.load(f)
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def _save_catalog_disk_cache(cache_map):
    try:
        os.makedirs(os.path.dirname(CATALOG_CACHE_PATH), exist_ok=True)
        tmp = CATALOG_CACHE_PATH + f'.tmp_{os.getpid()}'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(cache_map, f, ensure_ascii=False)
        os.replace(tmp, CATALOG_CACHE_PATH)
    except Exception:
        pass


# ==================== 零服务器多源注册表（Catalog） ====================
def _load_single_registry(reg):
    url = str(reg.get('url') or '').strip()
    if url.startswith('local://'):
        rel = url[len('local://'):].lstrip('/')
        full = os.path.abspath(os.path.join(PROJECT_DIR, rel))
        if os.path.commonpath([os.path.abspath(PROJECT_DIR), full]) != os.path.abspath(PROJECT_DIR):
            return None, '路径越界'
        if not os.path.isfile(full):
            return None, '本地目录文件不存在'
        try:
            with open(full, 'r', encoding='utf-8') as f:
                return json.load(f), ''
        except Exception as e:
            return None, str(e)

    urls = [url] + [str(m) for m in (reg.get('mirrors') or []) if isinstance(m, str) and m.startswith(('http://', 'https://'))]
    last_err = '无法访问'
    for u in urls:
        if not u.startswith(('http://', 'https://')):
            continue
        req = urllib.request.Request(u, headers={'User-Agent': 'Aria-ModMarket/1.0', 'Accept': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return json.loads(resp.read(2 * 1024 * 1024).decode('utf-8')), ''
        except Exception as e:
            last_err = str(e)[:100]
    return None, last_err


def fetch_catalog(force=False):
    now = time.time()
    if not force and _CATALOG_CACHE['data'] is not None and now - _CATALOG_CACHE['at'] < _CATALOG_TTL_SEC:
        return _CATALOG_CACHE['data']

    st = _load_state()
    installed = scan_all_mods()
    en_set = _effective_enabled_set(installed, st['enabled'], st.get('safeMode'), st.get('disabledDefaults'))
    disk_cache = _load_catalog_disk_cache()
    disk_dirty = False
    entries_by_id = {}
    awesome_by_id = {}
    reg_statuses = []

    for reg in st.get('registries') or []:
        if not reg.get('enabled', True):
            reg_statuses.append({**reg, 'ok': True, 'count': 0, 'skipped': True})
            continue
        reg_id = str(reg.get('id') or reg.get('url') or '')
        is_local = str(reg.get('url') or '').startswith('local://')
        data, err = _load_single_registry(reg)
        from_cache = False
        if isinstance(data, dict) and isinstance(data.get('mods'), list):
            if not is_local and reg_id:
                disk_cache[reg_id] = data
                disk_dirty = True
        elif not is_local and reg_id and isinstance(disk_cache.get(reg_id), dict):
            data = disk_cache[reg_id]
            from_cache = True
        if not isinstance(data, dict) or not isinstance(data.get('mods'), list):
            reg_statuses.append({**reg, 'ok': False, 'count': 0, 'err': err or '注册表格式无效'})
            continue
        cnt = 0
        for item in data['mods']:
            if not isinstance(item, dict):
                continue
            mid = str(item.get('id') or '').strip().lower()
            if not MOD_ID_RE.match(mid):
                continue
            local_mod = installed.get(mid)
            entries_by_id[mid] = {
                'id': mid,
                'name': str(item.get('name') or mid)[:60],
                'version': str(item.get('version') or '1.0.0')[:24],
                'author': str(item.get('author') or 'Community')[:48],
                'description': str(item.get('description') or '')[:260],
                'kind': str(item.get('kind') or 'appearance'),
                'tier': str(item.get('tier') or 'L2'),
                'tags': [str(t)[:24] for t in (item.get('tags') or [])[:8]],
                'preview': str(item.get('preview') or ''),
                'previewGradient': str(item.get('previewGradient') or ''),
                'downloadUrl': str(item.get('downloadUrl') or ''),
                'mirrors': [str(m) for m in (item.get('mirrors') or []) if isinstance(m, str)],
                'sha256': str(item.get('sha256') or ''),
                'homepage': str(item.get('homepage') or ''),
                'stars': int(item.get('stars') or 0),
                'registryName': str(reg.get('name') or ''),
                'bundled': bool(local_mod and local_mod.get('sourceScope') == 'bundled'),
                'installed': bool(local_mod),
                'installedVersion': local_mod['version'] if local_mod else '',
                'nativeBaseline': bool(item.get('nativeBaseline') or (local_mod and local_mod.get('nativeBaseline'))),
                'enabled': mid in en_set,
                'settingsSchema': list(local_mod.get('settingsSchema') or []) if local_mod else [],
                'settings': dict((st.get('modSettings') or {}).get(mid) or {}) if local_mod else {},
                'permissions': list(item.get('permissions') or (local_mod.get('permissions') if local_mod else [])),
                'visualizer': (local_mod.get('visualizer') and {
                    'modeId': local_mod['visualizer']['modeId'],
                    'title': local_mod['visualizer']['title'],
                }) if local_mod else None,
            }
            cnt += 1
        awesome_cnt = 0
        if isinstance(data.get('awesome'), list):
            for ext in data['awesome']:
                if not isinstance(ext, dict):
                    continue
                eid = str(ext.get('id') or '').strip().lower()
                ext_url = str(ext.get('url') or '').strip()
                if not MOD_ID_RE.match(eid) or not ext_url.startswith(('http://', 'https://')):
                    continue
                awesome_by_id[eid] = {
                    'id': eid,
                    'name': str(ext.get('name') or eid)[:60],
                    'kind': str(ext.get('kind') or 'tool')[:24],
                    'category': str(ext.get('category') or 'external')[:24],
                    'author': str(ext.get('author') or 'Community')[:48],
                    'description': str(ext.get('description') or '')[:260],
                    'tags': [str(t)[:24] for t in (ext.get('tags') or [])[:8]],
                    'license': str(ext.get('license') or '')[:24],
                    'url': ext_url,
                    'release': bool(ext.get('release')),
                    'addedAt': str(ext.get('addedAt') or '')[:24],
                    'registryName': str(reg.get('name') or ''),
                }
                awesome_cnt += 1
        reg_statuses.append({**reg, 'ok': True, 'count': cnt, 'awesomeCount': awesome_cnt, 'err': err if from_cache else '', 'cached': from_cache})

    if disk_dirty:
        _save_catalog_disk_cache(disk_cache)

    res = {
        'ok': True,
        'mods': list(entries_by_id.values()),
        'awesome': list(awesome_by_id.values()),
        'registries': reg_statuses,
        'updatedAt': int(now * 1000),
    }
    _CATALOG_CACHE['at'] = now
    _CATALOG_CACHE['data'] = res
    return res


def update_registries(action, payload):
    with _LOCK:
        st = _load_state()
        regs = list(st.get('registries') or [])
        if action == 'add':
            url = str(payload.get('url') or '').strip()
            name = str(payload.get('name') or '').strip() or urllib.parse.urlsplit(url).netloc or '自定义社区源'
            mirrors = [str(m).strip() for m in (payload.get('mirrors') or []) if str(m).strip().startswith(('http://', 'https://'))]
            if not url.startswith(('http://', 'https://')):
                return {'ok': False, 'err': '订阅源地址必须是 http:// 或 https:// 指向 catalog.json（兼容 registry.json）'}
            rid = _slugify_id(name + '-' + hashlib.md5(url.encode('utf-8')).hexdigest()[:6], 'reg')
            regs = [r for r in regs if r.get('url') != url]
            regs.append({'id': rid, 'name': name[:50], 'url': url, 'mirrors': mirrors, 'enabled': True, 'builtin': False})
        elif action == 'remove':
            rid = str(payload.get('id') or '').strip()
            regs = [r for r in regs if r.get('id') != rid or r.get('builtin')]
        elif action == 'toggle':
            rid = str(payload.get('id') or '').strip()
            for r in regs:
                if r.get('id') == rid:
                    r['enabled'] = bool(payload.get('enabled'))
        else:
            return {'ok': False, 'err': '未知注册表操作'}
        st['registries'] = regs
        _save_state(st)
        _CATALOG_CACHE['data'] = None
    return {'ok': True, 'registries': regs}


def export_mod_zip_bytes(mod_id):
    mid = str(mod_id or '').strip().lower()
    mods = scan_all_mods()
    mod = mods.get(mid)
    if not mod:
        return None, ''
    buf = io.BytesIO()
    if mod.get('filePath') and os.path.isfile(mod['filePath']):
        with open(mod['filePath'], 'rb') as f:
            return f.read(), f'{mid}.aria-theme.json'
    mod_dir = mod['dir']
    with zipfile.ZipFile(buf, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
        for root, _, files in os.walk(mod_dir):
            for fn in files:
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, mod_dir).replace('\\', '/')
                zf.write(full, arcname=f'{mid}/{rel}')
    return buf.getvalue(), f'{mid}.aria-mod.zip'


# ==================== HTTP 路由分发（供 server.py 调用） ====================
def handle_http(handler, method):
    body = {}
    if method == 'POST':
        try:
            cl = int(handler.headers.get('Content-Length', 0))
            raw = handler.rfile.read(cl) if cl > 0 else b''
            if raw:
                body = json.loads(raw.decode('utf-8'))
        except Exception:
            body = {}

    rest = handler.path.split('/api/mods/', 1)[1].split('?', 1)[0]
    parts = [p for p in rest.split('/') if p]
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(handler.path).query)
    action = parts[0] if parts else 'list'

    if method == 'GET':
        if action == 'list':
            handler._send_json_response(list_mods())
            return
        if action == 'active-bundle':
            handler._send_json_response(get_active_bundle())
            return
        if action == 'catalog':
            force = (query.get('refresh') or ['0'])[0] in ('1', 'true')
            handler._send_json_response(fetch_catalog(force=force))
            return
        if action == 'registries':
            st = _load_state()
            handler._send_json_response({'ok': True, 'registries': st.get('registries') or []})
            return
        if action == 'asset' and len(parts) >= 3:
            mod_id = urllib.parse.unquote(parts[1]).strip().lower()
            rel = urllib.parse.unquote('/'.join(parts[2:])).lstrip('/')
            mods = scan_all_mods()
            mod = mods.get(mod_id)
            if not mod or not mod.get('dir') or '..' in rel.split('/'):
                handler.send_error(404)
                return
            full = os.path.abspath(os.path.join(mod['dir'], rel))
            if os.path.commonpath([os.path.abspath(mod['dir']), full]) != os.path.abspath(mod['dir']) or not os.path.isfile(full):
                handler.send_error(404)
                return
            ctype, _ = mimetypes.guess_type(full)
            with open(full, 'rb') as f:
                data = f.read()
            handler.send_response(200)
            handler.send_header('Content-Type', ctype or 'application/octet-stream')
            handler.send_header('Content-Length', str(len(data)))
            handler.send_header('Cache-Control', 'no-cache')
            handler.send_header('Access-Control-Allow-Origin', '*')
            handler.end_headers()
            handler.wfile.write(data)
            return
        if action == 'export' and len(parts) >= 2:
            mod_id = urllib.parse.unquote(parts[1]).strip().lower()
            data, fname = export_mod_zip_bytes(mod_id)
            if data is None:
                handler._send_json_response({'ok': False, 'err': '未找到该模组'}, 404)
                return
            handler.send_response(200)
            handler.send_header('Content-Type', 'application/zip' if fname.endswith('.zip') else 'application/json')
            handler.send_header('Content-Disposition', f'attachment; filename="{fname}"')
            handler.send_header('Content-Length', str(len(data)))
            handler.end_headers()
            handler.wfile.write(data)
            return
        handler._send_json_response({'ok': False, 'err': 'unknown mods endpoint'}, 404)
        return

    if method == 'POST':
        if action == 'toggle':
            _CATALOG_CACHE['data'] = None
            handler._send_json_response(toggle_mod(body.get('id'), body.get('enabled')))
            return
        if action == 'settings':
            handler._send_json_response(update_mod_settings(body.get('id'), body.get('settings') or {}))
            return
        if action == 'install-local':
            _CATALOG_CACHE['data'] = None
            handler._send_json_response(install_local_file(body.get('fileName'), body.get('contentBase64')))
            return
        if action == 'install-remote':
            _CATALOG_CACHE['data'] = None
            handler._send_json_response(install_remote_mod(
                body.get('url') or body.get('downloadUrl'),
                mirrors=body.get('mirrors'),
                sha256=body.get('sha256') or '',
            ))
            return
        if action == 'uninstall':
            _CATALOG_CACHE['data'] = None
            handler._send_json_response(uninstall_mod(body.get('id')))
            return
        if action == 'safe-reset':
            _CATALOG_CACHE['data'] = None
            handler._send_json_response(safe_reset_all())
            return
        if action == 'registries':
            handler._send_json_response(update_registries(body.get('action'), body))
            return
        handler._send_json_response({'ok': False, 'err': 'unknown mods action'}, 404)
        return
