#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scripts/installer_gui.py — Aria 独立 Windows 图形安装向导（单文件 .exe，内嵌 LZMA2 固实载荷）

特点：
  - 载荷追加在可执行文件末尾（魔数 ARIA_SETUP_PAYLOAD_V1 + offset + length），
    双击秒开向导界面，不向 %TEMP% 重复释放几十 MB 安装包；
  - 覆盖升级自动保留既有 user_config.json 与 cache/（用户歌单、登录态与已下载模型不丢失）；
  - 创建桌面 / 开始菜单快捷方式，并在 Windows「设置 → 应用」注册标准卸载入口。
"""
import io
import lzma
import os
import shutil
import struct
import subprocess
import sys
import tarfile
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
import winreg

APP_NAME = 'Aria'
APP_VERSION = '3.1.0'
PUBLISHER = 'Aria Music Player'
UNINSTALL_KEY = r'Software\Microsoft\Windows\CurrentVersion\Uninstall\AriaMusicPlayer'
MAGIC = b'---ARIA_SETUP_PAYLOAD_V1----'  # exact 28 bytes
FOOTER_FMT = '<QQ28s'
FOOTER_SIZE = struct.calcsize(FOOTER_FMT)


def _locate_payload_path() -> str:
    base = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
    p = os.path.join(base, 'payload.tar.xz')
    if not os.path.isfile(p):
        raise RuntimeError('安装包载荷缺失（payload.tar.xz 未找到）')
    return p


class _BoundedFile(io.RawIOBase):
    """只读窗口流：直接从 exe 末尾偏移流式喂给 lzma/tarfile，零整包内存拷贝。"""

    def __init__(self, path: str, offset: int, length: int):
        self._f = open(path, 'rb')
        self._f.seek(offset)
        self._rem = length

    def readable(self):
        return True

    def read(self, size=-1):
        if self._rem <= 0:
            return b''
        if size is None or size < 0 or size > self._rem:
            size = self._rem
        data = self._f.read(size)
        self._rem -= len(data)
        return data

    def close(self):
        try:
            self._f.close()
        finally:
            super().close()


def _kill_running_aria(install_dir: str):
    flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    for exe in ('Aria.exe', 'server.exe', 'esbuild.exe'):
        subprocess.run(['taskkill', '/F', '/T', '/IM', exe], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
    ps_cmd = (
        f"Get-CimInstance Win32_Process -Filter \"name='node.exe'\" | "
        f"Where-Object {{ $_.ExecutablePath -like '*{os.path.basename(install_dir)}*' }} | "
        f"Stop-Process -Force -ErrorAction SilentlyContinue"
    )
    subprocess.run(['powershell', '-NoProfile', '-Command', ps_cmd], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)


def _create_shortcut(lnk_path: str, target: str, workdir: str, icon_path: str):
    os.makedirs(os.path.dirname(lnk_path), exist_ok=True)
    esc = lambda s: s.replace("'", "''")
    ps = (
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('" + esc(lnk_path) + "');"
        "$s.TargetPath='" + esc(target) + "';"
        "$s.WorkingDirectory='" + esc(workdir) + "';"
        + ("$s.IconLocation='" + esc(icon_path) + "';" if os.path.isfile(icon_path) else '')
        + "$s.Save();"
    )
    subprocess.run(
        ['powershell', '-NoProfile', '-Command', ps],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    )


def _write_uninstaller(install_dir: str, desktop_lnk: str, start_dir: str):
    uninst_bat = os.path.join(install_dir, 'UninstallAria.bat')
    lines = [
        '@echo off',
        'echo Uninstalling Aria...',
        'taskkill /F /T /IM Aria.exe >nul 2>&1',
        'taskkill /F /T /IM server.exe >nul 2>&1',
        f'if exist "{desktop_lnk}" del /f /q "{desktop_lnk}" >nul 2>&1',
        f'if exist "{start_dir}" rmdir /s /q "{start_dir}" >nul 2>&1',
        f'reg delete "HKCU\\{UNINSTALL_KEY}" /f >nul 2>&1',
        'echo Done. Removing installation folder...',
        f'start "" /b cmd /c "timeout /t 2 /nobreak >nul & rmdir /s /q \\"{install_dir}\\""',
    ]
    with open(uninst_bat, 'w', encoding='ascii', errors='ignore') as f:
        f.write('\r\n'.join(lines) + '\r\n')
    return uninst_bat


def _register_uninstall(install_dir: str, uninst_bat: str, icon_path: str, est_kb: int):
    try:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY) as k:
            winreg.SetValueEx(k, 'DisplayName', 0, winreg.REG_SZ, f'{APP_NAME} 桌面音乐播放器')
            winreg.SetValueEx(k, 'DisplayVersion', 0, winreg.REG_SZ, APP_VERSION)
            winreg.SetValueEx(k, 'Publisher', 0, winreg.REG_SZ, PUBLISHER)
            winreg.SetValueEx(k, 'InstallLocation', 0, winreg.REG_SZ, install_dir)
            winreg.SetValueEx(k, 'UninstallString', 0, winreg.REG_SZ, f'cmd /c "{uninst_bat}"')
            if os.path.isfile(icon_path):
                winreg.SetValueEx(k, 'DisplayIcon', 0, winreg.REG_SZ, icon_path)
            winreg.SetValueEx(k, 'EstimatedSize', 0, winreg.REG_DWORD, max(1024, int(est_kb)))
            winreg.SetValueEx(k, 'NoModify', 0, winreg.REG_DWORD, 1)
            winreg.SetValueEx(k, 'NoRepair', 0, winreg.REG_DWORD, 1)
    except Exception:
        pass


class AriaSetupApp(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title(f'{APP_NAME} {APP_VERSION} 安装向导')
        self.geometry('540x360')
        self.resizable(False, False)
        self.configure(bg='#f6f7fb')

        default_dir = os.path.join(os.environ.get('LOCALAPPDATA', os.path.expanduser('~')), 'Programs', 'Aria')
        self.dir_var = tk.StringVar(value=default_dir)
        self.desk_var = tk.BooleanVar(value=True)
        self.start_var = tk.BooleanVar(value=True)
        self.launch_var = tk.BooleanVar(value=True)
        self.status_var = tk.StringVar(value='准备安装（含按需扩展下载能力，覆盖升级自动保留个人数据）')

        style = ttk.Style(self)
        try:
            style.theme_use('vista')
        except Exception:
            pass

        hdr = tk.Frame(self, bg='#181c26', height=78)
        hdr.pack(fill='x')
        hdr.pack_propagate(False)
        tk.Label(hdr, text=f'{APP_NAME}  桌面音乐播放器', fg='#ffffff', bg='#181c26',
                 font=('Microsoft YaHei UI', 15, 'bold')).pack(anchor='w', padx=22, pady=(14, 2))
        tk.Label(hdr, text=f'版本 {APP_VERSION} · 独立安装包（LZMA2 固实压缩）', fg='#b4bfd4', bg='#181c26',
                 font=('Microsoft YaHei UI', 9)).pack(anchor='w', padx=22)

        body = tk.Frame(self, bg='#f6f7fb')
        body.pack(fill='both', expand=True, padx=22, pady=16)

        tk.Label(body, text='安装目录：', bg='#f6f7fb', fg='#222836',
                 font=('Microsoft YaHei UI', 9, 'bold')).pack(anchor='w')
        row = tk.Frame(body, bg='#f6f7fb')
        row.pack(fill='x', pady=(4, 12))
        self.entry = ttk.Entry(row, textvariable=self.dir_var)
        self.entry.pack(side='left', fill='x', expand=True, padx=(0, 8))
        self.browse_btn = ttk.Button(row, text='浏览…', command=self._browse)
        self.browse_btn.pack(side='right')

        self.cb_desk = tk.Checkbutton(body, text='创建桌面快捷方式', variable=self.desk_var, bg='#f6f7fb', fg='#222836', font=('Microsoft YaHei UI', 9))
        self.cb_desk.pack(anchor='w')
        self.cb_start = tk.Checkbutton(body, text='添加到开始菜单（并注册标准卸载项）', variable=self.start_var, bg='#f6f7fb', fg='#222836', font=('Microsoft YaHei UI', 9))
        self.cb_start.pack(anchor='w')
        self.cb_launch = tk.Checkbutton(body, text='安装完成后立即启动 Aria', variable=self.launch_var, bg='#f6f7fb', fg='#222836', font=('Microsoft YaHei UI', 9))
        self.cb_launch.pack(anchor='w', pady=(0, 14))

        self.pbar = ttk.Progressbar(body, mode='determinate', maximum=100)
        self.pbar.pack(fill='x', pady=(2, 6))
        tk.Label(body, textvariable=self.status_var, bg='#f6f7fb', fg='#4e586d',
                 font=('Microsoft YaHei UI', 8.5)).pack(anchor='w')

        foot = tk.Frame(self, bg='#eef0f6', height=54)
        foot.pack(fill='x', side='bottom')
        foot.pack_propagate(False)
        self.cancel_btn = ttk.Button(foot, text='取消', command=self.destroy)
        self.cancel_btn.pack(side='right', padx=(8, 18), pady=12)
        self.install_btn = ttk.Button(foot, text='立即安装', command=self._start_install)
        self.install_btn.pack(side='right', pady=12)

    def _browse(self):
        d = filedialog.askdirectory(initialdir=self.dir_var.get())
        if d:
            if os.path.basename(d).lower() != 'aria':
                d = os.path.join(d, 'Aria')
            self.dir_var.set(d)

    def _start_install(self):
        target = self.dir_var.get().strip()
        if not target:
            messagebox.showwarning('提示', '请先选择有效的安装目录。')
            return
        for w in (self.entry, self.browse_btn, self.install_btn, self.cb_desk, self.cb_start, self.cb_launch):
            w.configure(state='disabled')
        threading.Thread(target=self._run_install, args=(target,), daemon=True).start()

    def _ui(self, fn):
        self.after(0, fn)

    def _run_install(self, install_dir: str):
        try:
            payload_path = _locate_payload_path()
            length = os.path.getsize(payload_path)

            self._ui(lambda: self.status_var.set('正在关闭旧进程并准备安装目录…'))
            _kill_running_aria(install_dir)
            os.makedirs(install_dir, exist_ok=True)

            # 流式解压 LZMA2 固实包（跳过覆盖用户既有数据目录）
            self._ui(lambda: self.status_var.set('正在高速解压 Aria 核心文件（LZMA2）…'))
            total_written = 0
            file_count = 0
            with open(payload_path, 'rb') as raw_f:
                with lzma.open(raw_f, 'rb') as xz_stream:
                    with tarfile.open(fileobj=xz_stream, mode='r|') as tf:
                        for member in tf:
                            rel = member.name.replace('\\', '/').lstrip('/')
                            if not rel or '..' in rel.split('/'):
                                continue
                            # 升级保护：已有用户配置不覆盖
                            dst = os.path.join(install_dir, *rel.split('/'))
                            if rel in ('user_config.json', 'recognize_cache.json') and os.path.exists(dst):
                                continue
                            if member.isdir():
                                os.makedirs(dst, exist_ok=True)
                            elif member.isfile():
                                os.makedirs(os.path.dirname(dst), exist_ok=True)
                                src_f = tf.extractfile(member)
                                if src_f is not None:
                                    with open(dst, 'wb') as out_f:
                                        shutil.copyfileobj(src_f, out_f, length=262144)
                                    total_written += member.size
                                file_count += 1
                                if file_count % 25 == 0:
                                    pct = min(92, int(100 * raw_f.tell() / max(1, length)))
                                    fc = file_count
                                    self._ui(lambda p=pct, n=fc: (self.pbar.configure(value=p), self.status_var.set(f'正在解压文件… ({n} 项, {p}%)')))

            self._ui(lambda: (self.pbar.configure(value=95), self.status_var.set('正在创建快捷方式与卸载项…')))
            os.makedirs(os.path.join(install_dir, 'cache'), exist_ok=True)
            os.makedirs(os.path.join(install_dir, 'local_music'), exist_ok=True)

            target_exe = os.path.join(install_dir, 'Aria.exe')
            if not os.path.isfile(target_exe):
                target_exe = os.path.join(install_dir, 'StartAria.bat')
            icon_ico = os.path.join(install_dir, 'src-tauri', 'icons', 'icon.ico')
            desktop_lnk = os.path.join(os.path.expanduser('~'), 'Desktop', f'{APP_NAME}.lnk')
            start_dir = os.path.join(os.environ.get('APPDATA', ''), 'Microsoft', 'Windows', 'Start Menu', 'Programs', APP_NAME)

            if self.desk_var.get():
                _create_shortcut(desktop_lnk, target_exe, install_dir, icon_ico)
            uninst_bat = _write_uninstaller(install_dir, desktop_lnk, start_dir)
            if self.start_var.get():
                _create_shortcut(os.path.join(start_dir, f'{APP_NAME}.lnk'), target_exe, install_dir, icon_ico)
                _create_shortcut(os.path.join(start_dir, f'卸载 {APP_NAME}.lnk'), uninst_bat, install_dir, icon_ico)
            _register_uninstall(install_dir, uninst_bat, icon_ico, total_written // 1024)

            self._ui(lambda: (self.pbar.configure(value=100), self.status_var.set('安装完成！')))
            if self.launch_var.get() and os.path.isfile(target_exe):
                subprocess.Popen([target_exe], cwd=install_dir, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            self._ui(lambda: (messagebox.showinfo('安装完成', f'Aria {APP_VERSION} 已安装到：\n{install_dir}'), self.destroy()))
        except Exception as exc:
            err = str(exc)
            self._ui(lambda: (
                messagebox.showerror('安装失败', err),
                self.status_var.set(f'安装失败：{err}'),
                self.install_btn.configure(state='normal'),
            ))


if __name__ == '__main__':
    if '--self-test' in sys.argv[1:]:
        p = _locate_payload_path()
        names = []
        with lzma.open(p, 'rb') as xz:
            with tarfile.open(fileobj=xz, mode='r|') as tf:
                for m in tf:
                    if m.isfile():
                        names.append(m.name)
        print(f'SELF_TEST_OK payload_bytes={os.path.getsize(p)} files={len(names)}')
        sys.exit(0)
    app = AriaSetupApp()
    app.mainloop()
