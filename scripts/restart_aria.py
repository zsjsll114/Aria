"""Restart only this checkout's Windows debug player. The shell owns the backend."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time


TAURI = Path(__file__).resolve().parents[1] / "src-tauri"
BINARY = Path("target/debug/aria-player.exe")


def needs_build(root):
    exe = root / BINARY
    if not exe.is_file():
        return True
    built = exe.stat().st_mtime_ns
    for name in ("Cargo.toml", "Cargo.lock", "build.rs", "tauri.conf.json",
                 "audio/Cargo.toml", "audio/build.rs", "src", "audio/src",
                 "capabilities", "permissions", "icons", "dist-stub"):
        item = root / name
        inputs = item.rglob("*") if item.is_dir() else (item,)
        if any(p.is_file() and p.stat().st_mtime_ns > built for p in inputs):
            return True
    return False


# Access Handle first so the Process object stays associated with the same
# kernel process throughout the path check and stop. Never kill a process tree.
STOP_PLAYER = r"""
$ErrorActionPreference = 'Stop'
Get-Process -Name 'aria-player' -ErrorAction SilentlyContinue | ForEach-Object {
    $player = $_
    try {
        $null = $player.Handle
        if ([string]::Equals($player.Path, $env:ARIA_DEBUG_EXE, [StringComparison]::OrdinalIgnoreCase)) {
            $player.Kill()
            if (-not $player.WaitForExit(5000)) { throw 'Aria is still running.' }
        }
    } catch [System.InvalidOperationException] {
        if (-not $player.HasExited) { throw }
    } finally {
        $player.Dispose()
    }
}
exit 0
"""


def stop_player(exe):
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    subprocess.run([str(powershell), "-NoProfile", "-NonInteractive", "-Command", STOP_PLAYER],
                   env={**os.environ, "ARIA_DEBUG_EXE": str(exe.resolve())}, check=True)


def wait_ready(child, report, timeout=80):
    """Only the new debug shell reports readiness after its owned HTTP checks pass."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if child.poll() is not None:
            raise RuntimeError(f"Aria exited before startup completed ({child.returncode})")
        try:
            line = report.read_text(encoding="ascii")
        except (FileNotFoundError, PermissionError):
            line = ""
        if line.endswith("\n"):
            fields = line.split()
            if (len(fields) == 2 and fields[0] == str(child.pid)
                    and fields[1].isdecimal() and 1 <= int(fields[1]) <= 65535):
                return int(fields[1])
            raise RuntimeError("Invalid Aria startup report")
        time.sleep(0.1)
    raise RuntimeError("Aria did not confirm startup. Check server_debug.log or try --rebuild.")


def restart(root, rebuild=False):
    exe = root / BINARY
    build = rebuild or needs_build(root)
    if exe.exists():
        stop_player(exe)
    if build:
        print("Building the desktop player...", flush=True)
        subprocess.run(["cmd.exe", "/d", "/c", "build-dev.bat"], cwd=root, check=True)
    else:
        print("Reusing the desktop build.", flush=True)
    with tempfile.TemporaryDirectory(prefix="aria-start-") as folder:
        report = Path(folder) / "ready"
        child = subprocess.Popen([str(exe)], cwd=root,
                                 env={**os.environ, "ARIA_STARTUP_REPORT": str(report)})
        port = wait_ready(child, report)
        print(f"Aria ready at http://localhost:{port}/index.html")
        return port


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", "--build", action="store_true", help="run cargo build explicitly")
    args = parser.parse_args()
    try:
        restart(TAURI, args.rebuild)
    except (OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"Aria startup failed: {exc}", file=sys.stderr)
        sys.exit(1)
