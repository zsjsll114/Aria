#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scripts/build_release_and_installer.py — 一键产出：
  1. 重新编译含 addons_manager 的 dist/server.exe
  2. dist/release-assets/ 全套待上传 GitHub Releases / HuggingFace 的按需扩展包 + 带真实 SHA-256 的 addons_manifest.json
  3. 极致瘦身且零阉割的绿色便携版：dist/Aria-Portable-Slim.zip（含按需扩展清单）
  4. 独立于绿色版之外的 Windows GUI 单文件安装包：dist/Aria-Setup-3.1.0-x64.exe（LZMA2 固实压缩）
"""
import argparse
import hashlib
import json
import lzma
import os
import re
import shutil
import struct
import subprocess
import sys
import tarfile
import time
import zipfile

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(REPO_ROOT, 'dist')
PORTABLE_SRC = os.path.join(DIST_DIR, 'AriaPortable')
SLIM_DIR = os.path.join(DIST_DIR, 'AriaPortable-Slim')
RELEASE_ASSETS = os.path.join(DIST_DIR, 'release-assets')
OUT_SLIM_ZIP = os.path.join(DIST_DIR, 'Aria-Portable-Slim.zip')


def _read_server_version() -> str:
    try:
        txt = open(os.path.join(REPO_ROOT, 'server.py'), encoding='utf-8').read()
        m = re.search(r"SERVER_VERSION\s*=\s*['\"]([^'\"]+)['\"]", txt)
        if m:
            return m.group(1).strip()
    except Exception:
        pass
    return '3.1.0'


APP_VERSION = _read_server_version()
OUT_SETUP_EXE = os.path.join(DIST_DIR, f'Aria-Setup-{APP_VERSION}-x64.exe')

MAGIC = b'---ARIA_SETUP_PAYLOAD_V1----'
FOOTER_FMT = '<QQ28s'


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for blk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(blk)
    return h.hexdigest()


def zip_dir(src_dir: str, dst_zip: str, prefix: str = '', compress_level: int = 9):
    os.makedirs(os.path.dirname(dst_zip), exist_ok=True)
    with zipfile.ZipFile(dst_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=compress_level) as zf:
        for r, _, fs in os.walk(src_dir):
            for fn in sorted(fs):
                fp = os.path.join(r, fn)
                rel = os.path.relpath(fp, src_dir).replace('\\', '/')
                arc = f'{prefix}/{rel}' if prefix else rel
                zf.write(fp, arc)


def zip_files(file_list: list[tuple[str, str]], dst_zip: str, compress_level: int = 9):
    os.makedirs(os.path.dirname(dst_zip), exist_ok=True)
    with zipfile.ZipFile(dst_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=compress_level) as zf:
        for fp, arc in file_list:
            if os.path.isfile(fp):
                zf.write(fp, arc)


def dir_size(p: str) -> int:
    tot = 0
    for r, _, fs in os.walk(p):
        for fn in fs:
            try:
                tot += os.path.getsize(os.path.join(r, fn))
            except OSError:
                pass
    return tot


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--skip-server', action='store_true', help='Reuse existing dist/server.exe')
    args = ap.parse_args()

    t0 = time.time()
    os.chdir(REPO_ROOT)
    os.makedirs(RELEASE_ASSETS, exist_ok=True)

    # 1. Build updated server.exe (with addons_manager + updated server.py + local_music_server.py)
    server_exe = os.path.join(DIST_DIR, 'server.exe')
    if args.skip_server and os.path.isfile(server_exe):
        print('[1/5] Reusing existing dist/server.exe (--skip-server)...', flush=True)
    else:
        print('[1/5] Building server.exe (PyInstaller --noconsole)...', flush=True)
        subprocess.run(
            ['pyinstaller', '--noconfirm', '--clean', '--onefile', '--noconsole',
             '--name', 'server', '--paths', '.', 'server.py'],
            check=True,
        )
    assert os.path.isfile(server_exe), 'dist/server.exe missing'

    # 2. Build Release On-Demand Addon Packages into dist/release-assets/
    print('[2/5] Packaging on-demand release assets (for GitHub Releases & HuggingFace)...', flush=True)
    sys.path.insert(0, REPO_ROOT)
    import addons_manager as am

    built_assets = {}

    # 2a. kuromoji-dict
    k_dir = os.path.join(REPO_ROOT, 'web', 'src', 'vendor', 'kuromoji', 'dict')
    if os.path.isdir(k_dir):
        dst = os.path.join(RELEASE_ASSETS, 'aria-addon-kuromoji-dict.zip')
        zip_dir(k_dir, dst, compress_level=6)  # already .gz
        built_assets['kuromoji-dict'] = dst

    # 2b. ffmpeg-audio
    ff_cand = next(
        (p for p in (
            os.path.join(REPO_ROOT, 'dist_runtime', 'ffmpeg.exe'),
            os.path.join(REPO_ROOT, 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
            os.path.join(PORTABLE_SRC, 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
        ) if os.path.isfile(p)),
        None,
    )
    if ff_cand:
        dst = os.path.join(RELEASE_ASSETS, 'aria-addon-ffmpeg-win64.zip')
        zip_files([(ff_cand, 'ffmpeg.exe')], dst, compress_level=9)
        built_assets['ffmpeg-audio'] = dst

    # 2c. ai-roformer-v2 (pre-converted FP16 ONNX + JSON)
    rof_onnx = os.path.join(REPO_ROOT, 'cache', 'models', 'mini_bs_roformer_v2_fp16.onnx')
    rof_json = os.path.join(REPO_ROOT, 'cache', 'models', 'mini_bs_roformer_v2.json')
    if os.path.isfile(rof_onnx):
        dst = os.path.join(RELEASE_ASSETS, 'aria-addon-roformer-v2-fp16.zip')
        fl = [(rof_onnx, 'mini_bs_roformer_v2_fp16.onnx')]
        if os.path.isfile(rof_json):
            fl.append((rof_json, 'mini_bs_roformer_v2.json'))
        zip_files(fl, dst, compress_level=6)
        built_assets['ai-roformer-v2'] = dst

    # 2d. fonts-extra
    fonts_zip = os.path.join(DIST_DIR, 'AriaFonts-Extra.zip')
    if os.path.isfile(fonts_zip):
        dst = os.path.join(RELEASE_ASSETS, 'AriaFonts-Extra.zip')
        shutil.copy2(fonts_zip, dst)
        built_assets['fonts-extra'] = dst

    # 2e. vosk-cn
    vosk_dir = os.path.join(REPO_ROOT, 'models', 'vosk-model-small-cn-0.22')
    if os.path.isdir(vosk_dir):
        dst = os.path.join(RELEASE_ASSETS, 'vosk-model-small-cn-0.22.zip')
        zip_dir(vosk_dir, dst, prefix='vosk-model-small-cn-0.22', compress_level=9)
        built_assets['vosk-cn'] = dst

    # Generate exact addons_manifest.json with real sha256 & sizeBytes
    manifest_items = []
    for base in am.DEFAULT_ADDONS:
        it = {
            'id': base['id'],
            'name': base['name'],
            'nameEn': base['nameEn'],
            'desc': base['desc'],
            'descEn': base['descEn'],
            'releaseAsset': base['releaseAsset'],
            'sizeBytes': base['sizeBytes'],
            'sha256': '',
            'urls': base['urls'],
        }
        fp = built_assets.get(base['id'])
        if fp and os.path.isfile(fp):
            it['sizeBytes'] = os.path.getsize(fp)
            it['sha256'] = sha256_file(fp)
        manifest_items.append(it)

    manifest_obj = {
        'version': APP_VERSION,
        'repo': am.GH_REPO,
        'hfRepo': am.HF_MODELS_REPO,
        'addons': manifest_items,
    }
    manifest_release_path = os.path.join(RELEASE_ASSETS, 'addons_manifest.json')
    with open(manifest_release_path, 'w', encoding='utf-8') as f:
        json.dump(manifest_obj, f, ensure_ascii=False, indent=2)
    print('  Release assets manifest written:', manifest_release_path, flush=True)

    # 3. Assemble slimmed AriaPortable-Slim (ZERO feature loss — heavy optional assets on-demand!)
    print('[3/5] Assembling slim zero-feature-loss portable folder...', flush=True)
    assert os.path.isdir(PORTABLE_SRC), 'dist/AriaPortable must exist as base'
    if os.path.isdir(SLIM_DIR):
        shutil.rmtree(SLIM_DIR)
    shutil.copytree(PORTABLE_SRC, SLIM_DIR)

    # Refresh updated files into SLIM_DIR
    shutil.copy2(server_exe, os.path.join(SLIM_DIR, 'server.exe'))
    aria_release_exe = os.path.join(REPO_ROOT, 'src-tauri', 'target', 'release', 'aria-player.exe')
    if os.path.isfile(aria_release_exe):
        shutil.copy2(aria_release_exe, os.path.join(SLIM_DIR, 'Aria.exe'))
    shutil.copy2(manifest_release_path, os.path.join(SLIM_DIR, 'addons_manifest.json'))
    for rel_script in (
        'scripts/shazam-server.mjs',
        'scripts/vendor-loopback-guard.cjs',
        'scripts/bodian-server.mjs',
        'scripts/ytmusic-server.mjs',
        'scripts/spotify-server.mjs',
        'scripts/lx-source-host.mjs',
        'scripts/ai_audio_worker.py',
    ):
        src_s = os.path.join(REPO_ROOT, *rel_script.split('/'))
        if os.path.isfile(src_s):
            dst_s = os.path.join(SLIM_DIR, *rel_script.split('/'))
            os.makedirs(os.path.dirname(dst_s), exist_ok=True)
            shutil.copy2(src_s, dst_s)

    # Ensure all on-demand extra source Node repos are present in SLIM_DIR (stripped of docs/tests/maps)
    skip_dirs = {'.git', '.github', 'docs', 'example', 'examples', 'test', 'tests', '__tests__', 'coverage'}
    for extra_vendor in ('bodian-music-api', 'qishui-api', 'spotify-api', 'ytmusic-api'):
        src_v = os.path.join(REPO_ROOT, '_eval', extra_vendor)
        dst_v = os.path.join(SLIM_DIR, '_eval', extra_vendor)
        if os.path.isdir(src_v) and not os.path.isdir(dst_v):
            shutil.copytree(
                src_v,
                dst_v,
                ignore=lambda _d, names: [
                    n for n in names
                    if n in skip_dirs or n.lower().endswith(('.md', '.map'))
                ],
            )

    for rel_web in (
        'web/index.html',
        'web/src/app/000-tooltip.js',
        'web/src/app/275-play-source.js',
        'web/src/app/297-artist-page.js',
        'web/src/app/331-addons-manager.js',
        'web/src/app/index.js',
        'web/src/services/artistApi.js',
        'web/src/core/i18n.js',
        'web/src/styles/artist.css',
        'web/src/styles/modals.css',
    ):
        dst_w = os.path.join(SLIM_DIR, *rel_web.split('/'))
        os.makedirs(os.path.dirname(dst_w), exist_ok=True)
        shutil.copy2(os.path.join(REPO_ROOT, *rel_web.split('/')), dst_w)

    # Strip any personal/runtime user data from SLIM_DIR
    for junk in ('user_config.json', 'recognize_cache.json', 'server_console.log'):
        jp = os.path.join(SLIM_DIR, junk)
        if os.path.isfile(jp):
            os.remove(jp)
    for dclean in ('cache', 'local_music'):
        dp = os.path.join(SLIM_DIR, dclean)
        if os.path.isdir(dp):
            shutil.rmtree(dp)
        os.makedirs(dp, exist_ok=True)

    # Apply ZERO-FEATURE-LOSS slimming:
    # (a) Dead browser WASM copy inside Node-only shazamio-core (-1.47 MB)
    dead_paths = [
        os.path.join(SLIM_DIR, 'node_modules', 'shazamio-core', 'web'),
        # (b) Unused browserified bundle inside xml2js (-3.23 MB)
        os.path.join(SLIM_DIR, '_eval', 'NeteaseCloudMusicApi', 'node_modules', 'xml2js', 'lib', 'xml2js.bc.js'),
        # (c) Duplicate top-level esbuild.exe inside qq-music-api-node (tsx already has its own esbuild.exe!) (-10.85 MB)
        os.path.join(SLIM_DIR, '_eval', 'qq-music-api-node', 'node_modules', '@esbuild'),
        # (d) On-demand assets (handled transparently by addons_manager + OOBE + Settings!)
        os.path.join(SLIM_DIR, 'web', 'src', 'vendor', 'kuromoji', 'dict'),
        os.path.join(SLIM_DIR, 'node_modules', '@ffmpeg-installer'),
    ]
    for dp in dead_paths:
        if os.path.isdir(dp):
            shutil.rmtree(dp, ignore_errors=True)
        elif os.path.isfile(dp):
            os.remove(dp)

    # Build Slim Portable ZIP
    if os.path.isfile(OUT_SLIM_ZIP):
        os.remove(OUT_SLIM_ZIP)
    zip_dir(SLIM_DIR, OUT_SLIM_ZIP, prefix='AriaPortable', compress_level=9)
    print(f'  Slim Portable ZIP: {os.path.getsize(OUT_SLIM_ZIP)/1048576:.2f} MB (raw {dir_size(SLIM_DIR)/1048576:.2f} MB)', flush=True)

    # 4. Compress SLIM_DIR as LZMA2 solid tar.xz
    print('[4/5] Compressing LZMA2 solid payload.tar.xz...', flush=True)
    setup_build_dir = os.path.join(DIST_DIR, '_setup_build')
    os.makedirs(setup_build_dir, exist_ok=True)
    payload_xz = os.path.join(setup_build_dir, 'payload.tar.xz')
    with lzma.open(payload_xz, 'wb', format=lzma.FORMAT_XZ, preset=6) as xzf:
        with tarfile.open(fileobj=xzf, mode='w|') as tf:
            for r, dirs, fs in os.walk(SLIM_DIR):
                dirs.sort()
                for fn in sorted(fs):
                    fp = os.path.join(r, fn)
                    rel = os.path.relpath(fp, SLIM_DIR).replace('\\', '/')
                    tf.add(fp, arcname=rel)
    payload_size = os.path.getsize(payload_xz)

    # 5. Compile standalone GUI Setup EXE with embedded payload.tar.xz -> dist/Aria-Setup-<ver>-x64.exe!
    exe_name = f'Aria-Setup-{APP_VERSION}-x64'
    print(f'[5/5] Building standalone {exe_name}.exe (PyInstaller --onefile --noconsole)...', flush=True)
    ico = os.path.join(REPO_ROOT, 'src-tauri', 'icons', 'icon.ico')
    pyi_cmd = [
        'pyinstaller', '--noconfirm', '--clean', '--onefile', '--noconsole',
        '--name', exe_name,
        '--distpath', DIST_DIR,
        '--workpath', os.path.join(REPO_ROOT, 'build', 'setup_stub'),
        '--specpath', os.path.join(REPO_ROOT, 'build', 'setup_stub'),
        '--add-data', f'{os.path.abspath(payload_xz)};.',
    ]
    if os.path.isfile(ico):
        pyi_cmd += ['--icon', ico]
    pyi_cmd.append(os.path.join(REPO_ROOT, 'scripts', 'installer_gui.py'))
    subprocess.run(pyi_cmd, check=True)
    assert os.path.isfile(OUT_SETUP_EXE), f'{exe_name}.exe missing'
    stub_size = os.path.getsize(OUT_SETUP_EXE) - payload_size
    shutil.rmtree(setup_build_dir, ignore_errors=True)

    # Summary JSON
    summary = {
        'elapsed_s': round(time.time() - t0, 1),
        'slim_dir_mb': round(dir_size(SLIM_DIR) / 1048576, 2),
        'slim_portable_zip': {
            'path': OUT_SLIM_ZIP,
            'mb': round(os.path.getsize(OUT_SLIM_ZIP) / 1048576, 2),
        },
        'setup_exe': {
            'path': OUT_SETUP_EXE,
            'mb': round(os.path.getsize(OUT_SETUP_EXE) / 1048576, 2),
            'stub_mb': round(stub_size / 1048576, 2),
            'lzma2_payload_mb': round(payload_size / 1048576, 2),
        },
        'release_assets': {
            fn: {
                'mb': round(os.path.getsize(os.path.join(RELEASE_ASSETS, fn)) / 1048576, 2),
                'sha256': sha256_file(os.path.join(RELEASE_ASSETS, fn))[:16] + '...',
            }
            for fn in sorted(os.listdir(RELEASE_ASSETS))
        },
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)


if __name__ == '__main__':
    main()
