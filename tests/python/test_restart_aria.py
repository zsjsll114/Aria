"""Isolated startup regressions. Never launch or stop the installed player."""
import errno
import os
from pathlib import Path
import shutil
import socket
import socketserver
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

import port_utils
from scripts import restart_aria as launcher


class RestartTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "Aria 开发" / "src-tauri"
        self.exe = self.root / launcher.BINARY
        self.exe.parent.mkdir(parents=True)

    def test_build_inputs(self):
        self.assertTrue(launcher.needs_build(self.root))
        self.exe.touch()
        for name in ("server.py", "web/index.html", "web/src/app/lyrics.js"):
            file = self.root.parent / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.touch()
        self.assertFalse(launcher.needs_build(self.root))
        for name in ("src/lib.rs", "audio/src/lib.rs", "Cargo.lock", "tauri.conf.json"):
            with self.subTest(name=name):
                file = self.root / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.touch()
                os.utime(file, (2000000000, 2000000000))
                self.assertTrue(launcher.needs_build(self.root))
                file.unlink()

    @patch.object(launcher, "stop_player")
    @patch.object(subprocess, "run")
    @patch.object(subprocess, "Popen")
    def test_restart_uses_report_from_new_child(self, spawn, run, stop):
        self.exe.touch()

        def start(argv, *, env, cwd):
            self.assertEqual(argv, [str(self.exe)])
            self.assertEqual(cwd, self.root)
            Path(env["ARIA_STARTUP_REPORT"]).write_text("123 18654\n")
            return Mock(pid=123, poll=lambda: None)

        spawn.side_effect = start
        self.assertEqual(launcher.restart(self.root), 18654)
        stop.assert_called_once_with(self.exe)
        run.assert_not_called()
        run.side_effect = subprocess.CalledProcessError(1, "build")
        with self.assertRaises(subprocess.CalledProcessError):
            launcher.restart(self.root, rebuild=True)
        self.assertEqual(spawn.call_count, 1)

    def test_startup_rejects_wrong_pid_port_exit_and_timeout(self):
        child = Mock(pid=123, poll=lambda: None)
        report = self.root / "ready"
        for line in ("321 8001\n", "123 65536\n", "123 0\n", "bad\n"):
            report.write_text(line)
            with self.assertRaisesRegex(RuntimeError, "Invalid"):
                launcher.wait_ready(child, report)
        with self.assertRaisesRegex(RuntimeError, "did not confirm"):
            launcher.wait_ready(child, report, timeout=0)
        with self.assertRaisesRegex(RuntimeError, "exited"):
            launcher.wait_ready(Mock(poll=lambda: 1), report)

    @unittest.skipUnless(os.name == "nt" and shutil.which("rustc"), "requires Windows and Rust")
    def test_real_batch_keeps_another_checkout_alive(self):
        repo = Path(__file__).resolve().parents[2]
        work = self.root.parent
        (work / "scripts").mkdir()
        for name in ("restart-aria.bat", "scripts/restart_aria.py"):
            shutil.copyfile(repo / name, work / name)
        shutil.copyfile(repo / "src-tauri/src/server_port.rs", work / "server_port.rs")
        (work / "stub.rs").write_text("""
mod server_port;
fn main() {
    if let Some(file) = std::env::var_os("ARIA_STARTUP_REPORT") {
        server_port::select_once().unwrap();
        server_port::report(std::path::Path::new(&file), server_port::server_port()).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(900));
    } else {
        std::thread::sleep(std::time::Duration::from_secs(30));
    }
}""", encoding="ascii")
        subprocess.run(["rustc", "--edition=2021", "stub.rs", "-o", str(self.exe)],
                       cwd=work, check=True, capture_output=True, timeout=40)
        other = work / self.exe.name
        shutil.copyfile(self.exe, other)
        # Never run Cargo. Any accidental build on a Python-only edit must fail.
        (self.root / "build-dev.bat").write_text("@echo off\nexit /b 12\n", encoding="ascii")
        (work / "server.py").touch()
        env = {key: os.environ[key] for key in
               ("SystemRoot", "PATH", "TEMP", "TMP", "COMSPEC", "PATHEXT") if key in os.environ}
        with socket.socket() as blocker:
            blocker.bind(("127.0.0.1", 0))
            blocker.listen()
            port = blocker.getsockname()[1]
            env["ARIA_PORT"] = str(port)
            children = []
            try:
                for exe in (self.exe, other):
                    children.append(subprocess.Popen([str(exe)], cwd=work, env=env))
                cmd = ["cmd.exe", "/d", "/c", "restart-aria.bat"]
                opts = dict(cwd=work, env=env, capture_output=True, timeout=15)
                run = subprocess.run(cmd, **opts)
                self.assertEqual(run.returncode, 0, run.stderr)
                self.assertIn(b"Reusing", run.stdout)
                self.assertGreater(int(run.stdout.split(b"localhost:")[1].split(b"/")[0]), port)
                self.assertIsNotNone(children[0].poll())
                self.assertIsNone(children[1].poll())
                failed = subprocess.run(cmd + ["--rebuild"], **opts)
                self.assertNotEqual(failed.returncode, 0)
                self.assertNotIn(b"Aria ready", failed.stdout)
                self.assertIsNone(children[1].poll())
            finally:
                for child in children:
                    if child.poll() is None:
                        child.terminate()
                    child.wait(5)

    def test_launcher_never_stops_processes_by_port_or_name_alone(self):
        batch = (Path(__file__).resolve().parents[2] / "restart-aria.bat").read_text("ascii")
        for text in (batch, launcher.STOP_PLAYER):
            for unsafe in ("taskkill", "stop-process", "get-nettcpconnection", "netstat", "8001", "18089"):
                self.assertNotIn(unsafe, text.lower())
        self.assertLess(launcher.STOP_PLAYER.index("$player.Path"), launcher.STOP_PLAYER.index("$player.Kill()"))
        self.assertIn("$env:ARIA_DEBUG_EXE", launcher.STOP_PLAYER)

    def test_server_does_not_even_probe_unrelated_listener(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            listener.setblocking(False)
            host, port = listener.getsockname()
            if port > 65535 - 99:
                self.skipTest("OS assigned a port at the top of the range")
            args = (socketserver.TCPServer, socketserver.BaseRequestHandler, host, port)
            with self.assertRaises(OSError):
                port_utils.bind_server(*args, strict=True)
            with port_utils.bind_server(*args) as server:
                self.assertIn(server.server_address[1], range(port + 1, port + 100))
            with self.assertRaises(BlockingIOError):
                listener.accept()

    @patch.object(socket, "has_ipv6", False)
    def test_boundaries_and_non_conflict_errors(self):
        for port, error, attempts in ((65535, errno.EADDRINUSE, 1), (8001, errno.EADDRINUSE, 100),
                                      (8001, errno.EINVAL, 1)):
            factory = Mock(side_effect=OSError(error, "synthetic error"))
            with self.assertRaises(OSError):
                port_utils.bind_server(factory, None, "127.0.0.1", port)
            self.assertEqual(factory.call_count, attempts)


if __name__ == "__main__":
    unittest.main()
