use std::io::{self, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

mod native_audio;
use native_audio::NativeAudioState;

mod server_port;
use server_port::{server_addr, server_port};

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|err| err.into_inner())
}

fn http_ok(response: &[u8]) -> bool {
    response.starts_with(b"HTTP/1.1 200 ") || response.starts_with(b"HTTP/1.0 200 ")
}

fn version_ready(response: &[u8]) -> bool {
    let Some(pos) = response.windows(4).position(|w| w == b"\r\n\r\n") else {
        return false;
    };
    let Ok(body) = serde_json::from_slice::<serde_json::Value>(&response[pos + 4..]) else {
        return false;
    };
    http_ok(response)
        && body["server_version"]
            .as_str()
            .is_some_and(|s| !s.is_empty())
        && body["tauri_supported"] == true
        && body["port"] == server_port()
}

// 接受分包的状态行与 JSON，限制整个探测时间和响应大小。
fn probe(mut stream: TcpStream, path: &str, ready: fn(&[u8]) -> bool) -> io::Result<bool> {
    let deadline = Instant::now() + Duration::from_millis(1500);
    stream.set_write_timeout(Some(Duration::from_millis(300)))?;
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
    )?;
    let mut buf = [0u8; 8192];
    let mut used = 0;
    while used < buf.len() && Instant::now() < deadline {
        stream.set_read_timeout(Some(deadline.saturating_duration_since(Instant::now())))?;
        let n = stream.read(&mut buf[used..])?;
        if n == 0 {
            break;
        }
        used += n;
        if ready(&buf[..used]) {
            return Ok(true);
        }
    }
    Ok(false)
}

/* ★ 前端就绪信标：index.html 内联脚本在页面加载完成时调用 page_loaded。
Rust 端据此确认"页面真的加载成功"，避免把连接错误页当成加载完成。 */
static PAGE_LOADED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn page_loaded() {
    PAGE_LOADED.store(true, Ordering::SeqCst);
}

// 不继承的 Job 句柄由本次启动独占，最后一个句柄关闭（包括壳进程异常退出）
// 会终止整棵树，包括 PyInstaller 解包后的进程、按需启动的 Shazam 和 vendor。
#[cfg(windows)]
mod windows_job {
    use std::io;
    use std::mem::size_of;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
    use std::process::Child;
    use std::ptr::null;

    #[repr(C)]
    #[derive(Default)]
    struct ExtendedLimits {
        // JOBOBJECT_BASIC_LIMIT_INFORMATION
        process_time: i64,
        job_time: i64,
        flags: u32,
        min_working_set: usize,
        max_working_set: usize,
        active_processes: u32,
        affinity: usize,
        priority: u32,
        scheduling: u32,
        // IO_COUNTERS + 4 个 SIZE_T
        io_counters: [u64; 6],
        memory_limits: [usize; 4],
    }

    #[repr(C)]
    #[derive(Default)]
    struct ThreadEntry {
        size: u32,
        usage: u32,
        tid: u32,
        pid: u32,
        base_priority: i32,
        delta_priority: i32,
        flags: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attrs: *const (), name: *const u16) -> RawHandle;
        fn SetInformationJobObject(
            job: RawHandle,
            class: i32,
            data: *const ExtendedLimits,
            len: u32,
        ) -> i32;
        fn AssignProcessToJobObject(job: RawHandle, process: RawHandle) -> i32;
        fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> RawHandle;
        fn Thread32First(snapshot: RawHandle, entry: *mut ThreadEntry) -> i32;
        fn Thread32Next(snapshot: RawHandle, entry: *mut ThreadEntry) -> i32;
        fn OpenThread(access: u32, inherit: i32, tid: u32) -> RawHandle;
        fn GetProcessIdOfThread(thread: RawHandle) -> u32;
        fn ResumeThread(thread: RawHandle) -> u32;
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> RawHandle;
        fn IsProcessInJob(process: RawHandle, job: RawHandle, result: *mut i32) -> i32;
    }

    #[link(name = "iphlpapi")]
    extern "system" {
        fn GetExtendedTcpTable(
            table: *mut u32,
            len: *mut u32,
            sort: i32,
            family: u32,
            class: u32,
            reserved: u32,
        ) -> u32;
    }

    pub struct Job(OwnedHandle);

    impl Job {
        pub fn new() -> io::Result<Self> {
            const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;
            // Only the installer requests CREATE_BREAKAWAY_FROM_JOB. Ordinary
            // descendants still die when the sidecar job is closed.
            const JOB_OBJECT_LIMIT_BREAKAWAY_OK: u32 = 0x0800;
            let limits = ExtendedLimits {
                flags: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK,
                ..Default::default()
            };
            // SAFETY: unnamed, non-inheritable job. Move ownership once and pass
            // the repr(C) buffer only for the synchronous call (class 9).
            unsafe {
                let raw = CreateJobObjectW(null(), null());
                if raw.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let job = Self(OwnedHandle::from_raw_handle(raw));
                if SetInformationJobObject(raw, 9, &limits, size_of::<ExtendedLimits>() as u32) == 0
                {
                    return Err(io::Error::last_os_error());
                }
                Ok(job)
            }
        }

        pub fn attach_and_resume(&self, child: &Child) -> io::Result<()> {
            // Stable std exposes the process handle but not its primary thread.
            // CREATE_SUSPENDED leaves exactly one initial thread before any
            // application code can launch descendants. Recheck ownership by handle.
            const TH32CS_SNAPTHREAD: u32 = 4;
            const THREAD_RESUME_QUERY: u32 = 0x0002 | 0x0800;
            let mut entry = ThreadEntry {
                size: size_of::<ThreadEntry>() as u32,
                ..Default::default()
            };
            // SAFETY: live borrowed handles, checked return sentinels and RAII for both opened handles.
            unsafe {
                if AssignProcessToJobObject(self.0.as_raw_handle(), child.as_raw_handle()) == 0 {
                    return Err(io::Error::last_os_error());
                }
                let raw = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
                if raw as isize == -1 {
                    return Err(io::Error::last_os_error());
                }
                let snapshot = OwnedHandle::from_raw_handle(raw);
                let mut found = Thread32First(snapshot.as_raw_handle(), &mut entry);
                while found != 0 {
                    if entry.pid == child.id() {
                        let raw = OpenThread(THREAD_RESUME_QUERY, 0, entry.tid);
                        if raw.is_null() {
                            return Err(io::Error::last_os_error());
                        }
                        let thread = OwnedHandle::from_raw_handle(raw);
                        if GetProcessIdOfThread(thread.as_raw_handle()) == child.id()
                            && ResumeThread(thread.as_raw_handle()) == 1
                        {
                            return Ok(());
                        }
                        return Err(io::Error::other("cannot resume sidecar thread"));
                    }
                    found = Thread32Next(snapshot.as_raw_handle(), &mut entry);
                }
                Err(io::Error::last_os_error())
            }
        }

        // Verify the server end of this exact connection, not just a listener
        // sampled before connect. Frozen server.exe may delegate to a different PID.
        pub fn owns_connection(&self, server: u16, client: u16) -> bool {
            const TCP_TABLE_OWNER_PID_CONNECTIONS: u32 = 4;
            const AF_INET: u32 = 2;
            let mut len = 0;
            // SAFETY: Windows writes at most len bytes to the aligned DWORD buffer.
            // MIB_TCPTABLE_OWNER_PID is a count followed by rows of 6 DWORDs.
            unsafe {
                if GetExtendedTcpTable(
                    std::ptr::null_mut(),
                    &mut len,
                    0,
                    AF_INET,
                    TCP_TABLE_OWNER_PID_CONNECTIONS,
                    0,
                ) != 122
                {
                    return false;
                }
                // Allow concurrent connections between the sizing and read calls.
                len = len.saturating_add(4096);
                let mut table = vec![0u32; (len as usize).div_ceil(4)];
                if GetExtendedTcpTable(
                    table.as_mut_ptr(),
                    &mut len,
                    0,
                    AF_INET,
                    TCP_TABLE_OWNER_PID_CONNECTIONS,
                    0,
                ) != 0
                {
                    return false;
                }
                let loopback = u32::from_ne_bytes([127, 0, 0, 1]);
                let Some((&count, rows)) = table.split_first() else {
                    return false;
                };
                for row in rows.chunks_exact(6).take(count as usize) {
                    if row[0] != 5
                        || row[1] != loopback
                        || row[3] != loopback
                        || u16::from_be(row[2] as u16) != server
                        || u16::from_be(row[4] as u16) != client
                    {
                        continue;
                    }
                    let raw = OpenProcess(0x0400, 0, row[5]); // PROCESS_QUERY_INFORMATION
                    if raw.is_null() {
                        return false;
                    }
                    let process = OwnedHandle::from_raw_handle(raw);
                    let mut member = 0;
                    return IsProcessInJob(
                        process.as_raw_handle(),
                        self.0.as_raw_handle(),
                        &mut member,
                    ) != 0
                        && member != 0;
                }
                false
            }
        }
    }
}

#[derive(Default)]
struct SidecarState(Mutex<ServerSlot>);

#[derive(Default)]
enum ServerSlot {
    #[default]
    Stopped,
    Running(Server),
    Closed,
}

struct Server {
    child: Child,
    #[cfg(windows)]
    job: Option<windows_job::Job>,
}

impl Server {
    fn spawn(command: &mut Command) -> io::Result<Self> {
        #[cfg(windows)]
        let job = windows_job::Job::new()?;
        #[cfg(windows)]
        command.creation_flags(0x0800_0000 | 0x0000_0004); // CREATE_NO_WINDOW | CREATE_SUSPENDED
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        let server = Self {
            child: command.spawn()?,
            #[cfg(windows)]
            job: Some(job),
        };
        #[cfg(windows)]
        if let Some(job) = &server.job {
            job.attach_and_resume(&server.child)?;
        }
        Ok(server)
    }

    #[cfg(windows)]
    fn owns(&self, stream: &TcpStream) -> bool {
        let (Ok(local), Ok(peer)) = (stream.local_addr(), stream.peer_addr()) else {
            return false;
        };
        self.job
            .as_ref()
            .is_some_and(|job| job.owns_connection(peer.port(), local.port()))
    }

    #[cfg(windows)]
    fn request_shutdown(&self) -> io::Result<()> {
        let timeout = Duration::from_millis(150);
        let mut stream = TcpStream::connect_timeout(&server_addr(), timeout)?;
        if !self.owns(&stream) {
            return Err(io::Error::other("unowned server connection"));
        }
        stream.set_write_timeout(Some(timeout))?;
        stream.write_all(
            b"GET /api/shutdown HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
        )
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        #[cfg(windows)]
        drop(self.job.take());
        #[cfg(unix)]
        {
            extern "C" {
                fn kill(pid: i32, sig: i32) -> i32;
            }
            // Only signal our private group while its unreaped leader still pins the PID.
            if matches!(self.child.try_wait(), Ok(None)) {
                unsafe {
                    kill(-(self.child.id() as i32), 9);
                }
            }
        }
        // Also covers failure to assign a suspended process to its job.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl ServerSlot {
    fn running(&mut self) -> bool {
        let Self::Running(server) = self else {
            return false;
        };
        match server.child.try_wait() {
            Ok(None) => true,
            Ok(Some(status)) => {
                eprintln!("[sidecar] server exited: {status}");
                *self = Self::Stopped; // close job even if descendants survived
                false
            }
            Err(e) => {
                eprintln!("[sidecar] server status failed: {e}");
                *self = Self::Stopped;
                false
            }
        }
    }

    fn start(&mut self) -> io::Result<bool> {
        if matches!(self, Self::Closed) || self.running() {
            return Ok(matches!(self, Self::Running(_)));
        }
        server_port::select_once()?;
        let mut cmd = server_command(&app_dir(), Path::is_file)?;
        *self = Self::Running(Server::spawn(&mut cmd)?);
        Ok(true)
    }

    fn stop(&mut self, exiting: bool) {
        if matches!(self, Self::Closed) {
            return;
        }
        #[cfg(windows)]
        if let Self::Running(server) = self {
            if matches!(server.child.try_wait(), Ok(None)) && server.request_shutdown().is_ok() {
                let deadline = Instant::now() + Duration::from_millis(350);
                while Instant::now() < deadline && matches!(server.child.try_wait(), Ok(None)) {
                    std::thread::sleep(Duration::from_millis(10));
                }
            }
        }
        *self = if exiting { Self::Closed } else { Self::Stopped };
    }
}

fn project_root() -> Option<PathBuf> {
    let dir = app_dir();
    let root = dir.ancestors().nth(3)?;
    root.join("server.py").is_file().then(|| root.to_owned())
}

fn app_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_owned))
        .unwrap_or_default()
}

fn server_command(app: &Path, is_file: impl Fn(&Path) -> bool) -> io::Result<Command> {
    if !app.is_absolute() {
        return Err(io::Error::other("missing executable directory"));
    }
    let bundled = [
        app.join("server.exe"),
        app.join("runtime").join("server").join("server.exe"),
    ]
    .into_iter()
    .find(|path| is_file(path));
    let mut cmd = if let Some(bundled) = bundled {
        let mut cmd = Command::new(bundled);
        cmd.current_dir(app);
        cmd
    } else {
        let root = app
            .ancestors()
            .nth(3)
            .filter(|root| is_file(&root.join("server.py")))
            .ok_or_else(|| {
                io::Error::new(io::ErrorKind::NotFound, "server.exe or server.py missing")
            })?;
        let mut cmd = Command::new(if cfg!(windows) { "python" } else { "python3" });
        cmd.current_dir(root).arg(root.join("server.py"));
        cmd
    };
    cmd.env("ARIA_PORT", server_port().to_string())
        .env("ARIA_NO_PORT_KILL", "1")
        .env("ARIA_STRICT_PORT", "1")
        .env("ARIA_SIDECAR_JOB", "1")
        .env_remove("ARIA_STARTUP_REPORT");
    Ok(cmd)
}

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
fn hide_console(cmd: &mut Command) -> &mut Command {
    cmd.creation_flags(0x0800_0000)
}

#[cfg(target_os = "windows")]
fn apply_windows_frame_fix(window: &tauri::WebviewWindow) {
    #[repr(C)]
    struct OsVersionInfoW {
        dw_os_version_info_size: u32,
        dw_major_version: u32,
        dw_minor_version: u32,
        dw_build_number: u32,
        dw_platform_id: u32,
        sz_csd_version: [u16; 128],
    }
    #[repr(C)]
    struct Margins {
        cx_left_width: i32,
        cx_right_width: i32,
        cy_top_height: i32,
        cy_bottom_height: i32,
    }
    #[link(name = "ntdll")]
    extern "system" {
        fn RtlGetVersion(lp_version_information: *mut OsVersionInfoW) -> i32;
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmExtendFrameIntoClientArea(hwnd: isize, p_mar_inset: *const Margins) -> i32;
        fn DwmSetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *const std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    let mut info = OsVersionInfoW {
        dw_os_version_info_size: std::mem::size_of::<OsVersionInfoW>() as u32,
        dw_major_version: 0,
        dw_minor_version: 0,
        dw_build_number: 0,
        dw_platform_id: 0,
        sz_csd_version: [0; 128],
    };
    let is_win11 = unsafe { RtlGetVersion(&mut info) == 0 && info.dw_build_number >= 22000 };

    if let Ok(hwnd_handle) = window.hwnd() {
        let hwnd = hwnd_handle.0 as isize;
        if is_win11 {
            // Windows 11+: 启用原生圆角（DWMWCP_ROUND = 2）
            let pref: u32 = 2;
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    33,
                    &pref as *const u32 as *const std::ffi::c_void,
                    std::mem::size_of::<u32>() as u32,
                );
            }
        } else {
            // Windows 10: 关闭默认 DWM 阴影并归零非客户区玻璃扩展边距，
            // 彻底消除 transparent + decorations:false 窗口外圈的无色矩形边框
            let _ = window.set_shadow(false);
            let zero = Margins {
                cx_left_width: 0,
                cx_right_width: 0,
                cy_top_height: 0,
                cy_bottom_height: 0,
            };
            unsafe {
                let _ = DwmExtendFrameIntoClientArea(hwnd, &zero);
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn apply_transparent_overlay_frame_fix(window: &tauri::WebviewWindow) {
    /* ★ 桌面小组件 / 桌面歌词专用去框修复（2026-12-05）：
       不能复用主窗的 DWMWCP_ROUND（Win11 会沿整个透明外接矩形强画一圈 1px 无色圆角边框与阴影）。
       此处强制关闭阴影、禁原生圆角（DWMWCP_DONOTROUND=1）、将 DWMWA_BORDER_COLOR(34) 设为
       DWMWA_COLOR_NONE(0xFFFFFFFE)、剥离 WS_BORDER/WS_DLGFRAME/WS_THICKFRAME/WS_CAPTION、
       并归零非客户区玻璃扩展，让透明悬浮窗外围 100% 零无色边框。 */
    #[repr(C)]
    struct Margins {
        cx_left_width: i32,
        cx_right_width: i32,
        cy_top_height: i32,
        cy_bottom_height: i32,
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmExtendFrameIntoClientArea(hwnd: isize, p_mar_inset: *const Margins) -> i32;
        fn DwmSetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *const std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, n_index: i32, dw_new_long: isize) -> isize;
        fn SendMessageW(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize;
        fn SetWindowPos(
            hwnd: isize,
            hwnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    const GWL_STYLE: i32 = -16;
    const GWL_EXSTYLE: i32 = -20;
    const WS_CAPTION: isize = 0x00C0_0000;
    const WS_BORDER: isize = 0x0080_0000;
    const WS_DLGFRAME: isize = 0x0040_0000;
    const WS_THICKFRAME: isize = 0x0004_0000;
    const WS_SYSMENU: isize = 0x0008_0000;
    const WS_MINIMIZEBOX: isize = 0x0002_0000;
    const WS_MAXIMIZEBOX: isize = 0x0001_0000;
    const WS_EX_DLGMODALFRAME: isize = 0x0000_0001;
    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
    const WS_EX_WINDOWEDGE: isize = 0x0000_0100;
    const WS_EX_CLIENTEDGE: isize = 0x0000_0200;
    const WS_EX_STATICEDGE: isize = 0x0002_0000;
    const WS_EX_APPWINDOW: isize = 0x0004_0000;
    const WM_SETICON: u32 = 0x0080;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_DONOTROUND: u32 = 1;
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;

    let _ = window.set_shadow(false);
    if let Ok(hwnd_handle) = window.hwnd() {
        let hwnd = hwnd_handle.0 as isize;
        let zero = Margins {
            cx_left_width: 0,
            cx_right_width: 0,
            cy_top_height: 0,
            cy_bottom_height: 0,
        };
        unsafe {
            /* 剥离 WS_SYSMENU 与窗口图标：彻底杜绝 start_dragging() 后左上角闪出 16x16 Aria Logo */
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let clean_style = style
                & !(WS_CAPTION
                    | WS_BORDER
                    | WS_DLGFRAME
                    | WS_THICKFRAME
                    | WS_SYSMENU
                    | WS_MINIMIZEBOX
                    | WS_MAXIMIZEBOX);
            if clean_style != style {
                let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, clean_style);
            }
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let clean_ex = (ex_style
                & !(WS_EX_DLGMODALFRAME
                    | WS_EX_WINDOWEDGE
                    | WS_EX_CLIENTEDGE
                    | WS_EX_STATICEDGE
                    | WS_EX_APPWINDOW))
                | WS_EX_TOOLWINDOW;
            if clean_ex != ex_style {
                let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, clean_ex);
            }
            let _ = SendMessageW(hwnd, WM_SETICON, 0, 0);
            let _ = SendMessageW(hwnd, WM_SETICON, 1, 0);
            let _ = DwmExtendFrameIntoClientArea(hwnd, &zero);
            let corner_pref: u32 = DWMWCP_DONOTROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner_pref as *const u32 as *const std::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
            let border_none: u32 = DWMWA_COLOR_NONE;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &border_none as *const u32 as *const std::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
            let _ = SetWindowPos(
                hwnd,
                0,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

fn start_sidecar(state: &SidecarState) -> bool {
    lock(&state.0).start().unwrap_or_else(|e| {
        eprintln!("[sidecar] start failed: {e}");
        false
    })
}

#[tauri::command(async)]
fn sidecar_status(state: tauri::State<'_, SidecarState>) -> bool {
    lock(&state.0).running()
}

#[tauri::command(async)]
fn sidecar_start(state: tauri::State<'_, SidecarState>) -> bool {
    start_sidecar(&state)
}

#[tauri::command(async)]
fn sidecar_stop(state: tauri::State<'_, SidecarState>) -> bool {
    lock(&state.0).stop(false);
    true
}

fn server_ready(state: &SidecarState) -> bool {
    let probe_owned = |path, ready| {
        let Ok(stream) =
            TcpStream::connect_timeout(&server_addr(), Duration::from_millis(200))
        else {
            return false;
        };
        #[cfg(windows)]
        if !matches!(&*lock(&state.0), ServerSlot::Running(server) if server.owns(&stream)) {
            return false;
        }
        probe(stream, path, ready).unwrap_or(false)
    };
    if !lock(&state.0).running() {
        return false;
    }
    probe_owned("/api/version", version_ready) && probe_owned("/index.html", http_ok)
}

fn wait_for_server(state: &SidecarState) -> bool {
    let deadline = Instant::now() + Duration::from_secs(75);
    while Instant::now() < deadline {
        if !lock(&state.0).running() {
            break;
        }
        if server_ready(state) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    false
}

// Serialize only asynchronous creation / destruction. Never wait for this
// guard on the UI thread: WebviewWindowBuilder needs its message pump.
static WINDOW_TOGGLE: tauri::async_runtime::Mutex<()> = tauri::async_runtime::Mutex::const_new(());

fn ensure_open(app: &tauri::AppHandle) -> Result<(), String> {
    if !app
        .try_state::<SidecarState>()
        .is_some_and(|state| lock(&state.0).running())
    {
        return Err("local server unavailable".into());
    }
    if app
        .try_state::<OcclusionMonitorState>()
        .is_some_and(|s| s.running.load(Ordering::SeqCst))
    {
        Ok(())
    } else {
        Err("application shutting down".into())
    }
}

fn validate_position(x: Option<f64>, y: Option<f64>) -> Result<(), String> {
    if [x, y].into_iter().flatten().all(|v| v.abs() <= 1_000_000.0) {
        Ok(())
    } else {
        Err("invalid window position".into())
    }
}

fn validate_size(w: f64, h: f64) -> Result<(), String> {
    if [w, h].into_iter().all(|v| (1.0..=16_384.0).contains(&v)) {
        Ok(())
    } else {
        Err("invalid window size".into())
    }
}

/// 读取主窗口 `tauri.conf.json` 中的 `additionalBrowserArgs`（唯一来源）。
/// WebView2 严禁在同一 userDataFolder 下用不同的 browser args 创建第二个 Environment，
/// 否则 `CreateCoreWebView2EnvironmentWithOptions` 会直接失败，引发幽灵句柄与
/// `failed to receive message from webview` / `already exists` 连锁报错。
#[cfg(target_os = "windows")]
fn shared_browser_args(app: &tauri::AppHandle) -> Option<String> {
    app.config()
        .app
        .windows
        .first()
        .and_then(|w| w.additional_browser_args.clone())
        .filter(|s| !s.trim().is_empty())
}

/* ================= 桌面歌词窗口控制（2026-11-29 改为懒创建 + 关闭即销毁，省 55MB 常驻内存） ================= */

/// 等待 `Message::CreateWindow` 在主线程执行完毕（tao 事件循环代理 FIFO 保证随后派发的 Task 晚于建窗），
/// 核验真实 HWND 存在后再执行透明悬浮窗去框修复，杜绝异步建窗未完成或静默失败后留下幽灵句柄。
fn finalize_overlay_window(
    app: &tauri::AppHandle,
    win: &tauri::WebviewWindow,
    label: &str,
) -> Result<(), String> {
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let w_check = win.clone();
    let label_owned = label.to_string();
    app.run_on_main_thread(move || {
        #[cfg(target_os = "windows")]
        let res = match w_check.hwnd() {
            Ok(_) => {
                apply_transparent_overlay_frame_fix(&w_check);
                Ok(())
            }
            Err(e) => Err(format!("create_verify({}): {}", label_owned, e)),
        };
        #[cfg(not(target_os = "windows"))]
        let res = match w_check.is_visible() {
            Ok(_) => Ok(()),
            Err(e) => Err(format!("create_verify({}): {}", label_owned, e)),
        };
        let _ = tx.send(res);
    })
    .map_err(|e| format!("run_on_main_thread({}): {}", label, e))?;

    match rx.recv_timeout(Duration::from_secs(5)) {
        Ok(res) => res,
        Err(e) => Err(format!("create_verify_timeout({}): {}", label, e)),
    }
}

/// 探活已有悬浮窗句柄；若已失效（如主线程建窗静默失败留下的幽灵条目，调用 url()/hwnd() 会报
/// `failed to receive message from webview`），尝试强制销毁并返回 false 交由调用方重建。
fn probe_existing_overlay(win: &tauri::WebviewWindow, label: &str, check_url: Option<&tauri::Url>) -> bool {
    if let Some(target) = check_url {
        match win.url() {
            Ok(cur) => {
                if cur.path() != target.path() || cur.origin() != target.origin() {
                    if let Err(e) = win.navigate(target.clone()) {
                        eprintln!("[overlay:{}] navigate failed: {}", label, e);
                    }
                }
                true
            }
            Err(e) => {
                eprintln!("[overlay:{}] existing handle unresponsive (url): {}; destroying stale handle", label, e);
                let _ = win.destroy();
                false
            }
        }
    } else {
        match win.is_visible() {
            Ok(_) => true,
            Err(e) => {
                eprintln!("[overlay:{}] existing handle unresponsive (is_visible): {}; destroying stale handle", label, e);
                let _ = win.destroy();
                false
            }
        }
    }
}

#[tauri::command]
async fn desktop_lyrics_show(
    app: tauri::AppHandle,
    show: bool,
    x: Option<f64>,
    y: Option<f64>,
) -> Result<(), String> {
    let _toggle = WINDOW_TOGGLE.lock().await;
    if show {
        ensure_open(&app)?;
        validate_position(x, y)?;
        let url = tauri::Url::parse(&format!("http://localhost:{}/lyrics.html", server_port()))
            .map_err(|e| format!("url_parse(desktop_lyrics): {}", e))?;
        let mut reuse_win: Option<tauri::WebviewWindow> = None;
        if let Some(existing) = app.get_webview_window("desktop_lyrics") {
            if probe_existing_overlay(&existing, "desktop_lyrics", Some(&url)) {
                reuse_win = Some(existing);
            } else {
                std::thread::sleep(Duration::from_millis(80));
            }
        }
        let win = if let Some(existing) = reuse_win {
            existing
        } else {
            /* ★ 必须用 localhost 而不是 127.0.0.1：见 AGENTS.md Origin 白名单约束
               ★ 必须 async fn：Tauri v2 在 Windows 上若在同步命令（主 UI 线程）里
                 WebviewWindowBuilder::build() 会阻塞 Win32 消息泵导致 WebView2 死锁/无法显示。 */
            let mut builder = tauri::WebviewWindowBuilder::new(
                &app,
                "desktop_lyrics",
                tauri::WebviewUrl::External(url),
            )
            .title("Aria 桌面歌词")
            .inner_size(920.0, 96.0)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .focused(false)
            .visible(true);
            #[cfg(target_os = "windows")]
            if let Some(args) = shared_browser_args(&app) {
                builder = builder.additional_browser_args(&args);
            }
            if let (Some(px), Some(py)) = (x, y) {
                if px > -8000.0 && py > -8000.0 {
                    builder = builder.position(px, py);
                }
            } else if let Ok(Some(mon)) = app.primary_monitor() {
                let scale = mon.scale_factor().max(1.0);
                let mw = mon.size().width as f64 / scale;
                let mh = mon.size().height as f64 / scale;
                let dx = ((mw - 920.0) * 0.5).max(16.0);
                let dy = (mh - 140.0).max(40.0);
                builder = builder.position(dx, dy);
            }
            let w = builder
                .build()
                .map_err(|e| format!("build(desktop_lyrics): {}", e))?;
            finalize_overlay_window(&app, &w, "desktop_lyrics")?;
            w
        };
        if let (Some(px), Some(py)) = (x, y) {
            if px > -8000.0 && py > -8000.0 {
                use tauri::LogicalPosition;
                win.set_position(LogicalPosition::new(px, py))
                    .map_err(|e| format!("set_position(desktop_lyrics): {}", e))?;
            }
        }
        win.unminimize()
            .map_err(|e| format!("unminimize(desktop_lyrics): {}", e))?;
        win.show()
            .map_err(|e| format!("show(desktop_lyrics): {}", e))?;
        win.set_always_on_top(true)
            .map_err(|e| format!("always_on_top(desktop_lyrics): {}", e))?;
    } else if let Some(win) = app.get_webview_window("desktop_lyrics") {
        /* 关掉桌面歌词时直接销毁 WebView 窗口，立即释放整条 ~55MB WebView2 渲染进程 */
        if let Err(e) = win.close() {
            eprintln!("[overlay:desktop_lyrics] close failed: {}; trying destroy", e);
            let _ = win.destroy();
        }
    }
    Ok(())
}

/* ================= 桌面小组件多窗口管理（懒创建 + 关闭即销毁，0MB 空闲占用） ================= */

fn widget_window_label(kind: &str) -> Result<String, String> {
    match kind {
        "island" | "vinyl" | "card" | "spectrum" => Ok(format!("widget_{}", kind)),
        _ => Err(format!("unsupported widget kind: {}", kind)),
    }
}

#[tauri::command]
async fn desktop_widget_open(
    app: tauri::AppHandle,
    kind: String,
    width: f64,
    height: f64,
    x: Option<f64>,
    y: Option<f64>,
    always_on_top: Option<bool>,
) -> Result<(), String> {
    let label = widget_window_label(&kind)?;
    validate_size(width, height)?;
    let _toggle = WINDOW_TOGGLE.lock().await;
    ensure_open(&app)?;
    let title = match kind.as_str() {
        "island" => "Aria 灵动音乐岛",
        "vinyl" => "Aria 黑胶唱片小组件",
        "card" => "Aria 迷你封面卡片",
        "spectrum" => "Aria 桌面频谱条",
        _ => "Aria 小组件",
    };
    let w = width.max(180.0);
    let h = height.max(48.0);
    let on_top = always_on_top.unwrap_or(true);
    let mut parsed_url = tauri::Url::parse(&format!("http://localhost:{}/widget.html", server_port())).map_err(|e| e.to_string())?;
    parsed_url.query_pairs_mut().append_pair("kind", &kind);

    /* 计算主显示器可见工作区，用于默认落位与防越界钳位（避免历史负坐标导致窗口跑到屏幕外不可见） */
    let (mon_w, mon_h) = app
        .get_webview_window("main")
        .and_then(|mw| mw.primary_monitor().ok().flatten())
        .map(|mon| {
            let sc = mon.scale_factor().max(1.0);
            (mon.size().width as f64 / sc, mon.size().height as f64 / sc)
        })
        .unwrap_or((1440.0, 900.0));

    let (def_x, def_y) = match kind.as_str() {
        "island" => (((mon_w - w) * 0.5).max(16.0), 14.0),
        "vinyl" => ((mon_w - w - 28.0).max(16.0), (mon_h - h - 72.0).max(24.0)),
        "card" => ((mon_w - w - 28.0).max(16.0), 28.0),
        "spectrum" => (((mon_w - w) * 0.5).max(16.0), (mon_h - h - 68.0).max(24.0)),
        _ => (48.0, 48.0),
    };

    let (pos_x, pos_y) = match (x, y) {
        (Some(lx), Some(ly)) if lx.is_finite() && ly.is_finite() && lx > -w + 40.0 && ly > -40.0 && lx < mon_w - 40.0 && ly < mon_h - 40.0 => {
            (lx.clamp(4.0, (mon_w - w - 4.0).max(4.0)), ly.clamp(4.0, (mon_h - h - 44.0).max(4.0)))
        }
        _ => (def_x, def_y),
    };

    let mut reuse_win: Option<tauri::WebviewWindow> = None;
    if let Some(existing) = app.get_webview_window(&label) {
        if probe_existing_overlay(&existing, &label, Some(&parsed_url)) {
            reuse_win = Some(existing);
        } else {
            std::thread::sleep(Duration::from_millis(80));
        }
    }
    let win = if let Some(existing) = reuse_win {
        existing
    } else {
        /* ★ 必须在 async fn 中调用 WebviewWindowBuilder::build()，避免阻塞 Windows WebView2 主线程导致小组件无法显示 */
        let mut builder = tauri::WebviewWindowBuilder::new(
            &app,
            &label,
            tauri::WebviewUrl::External(parsed_url.clone()),
        )
        .title(title)
        .inner_size(w, h)
        .position(pos_x, pos_y)
        .decorations(false)
        .transparent(true)
        .always_on_top(on_top)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(true);
        #[cfg(target_os = "windows")]
        if let Some(args) = shared_browser_args(&app) {
            builder = builder.additional_browser_args(&args);
        }
        let built = builder
            .build()
            .map_err(|e| format!("build({}): {}", label, e))?;
        finalize_overlay_window(&app, &built, &label)?;
        built
    };

    use tauri::LogicalPosition;
    win.set_position(LogicalPosition::new(pos_x, pos_y))
        .map_err(|e| format!("set_position({}): {}", label, e))?;
    win.unminimize()
        .map_err(|e| format!("unminimize({}): {}", label, e))?;
    win.show()
        .map_err(|e| format!("show({}): {}", label, e))?;
    win.set_always_on_top(on_top)
        .map_err(|e| format!("always_on_top({}): {}", label, e))?;
    Ok(())
}

#[tauri::command]
async fn desktop_widget_close(app: tauri::AppHandle, kind: String) -> Result<(), String> {
    let _toggle = WINDOW_TOGGLE.lock().await;
    let label = widget_window_label(&kind)?;
    if let Some(win) = app.get_webview_window(&label) {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn desktop_widget_set_top(
    app: tauri::AppHandle,
    kind: String,
    always_on_top: bool,
) -> Result<(), String> {
    let label = widget_window_label(&kind)?;
    if let Some(win) = app.get_webview_window(&label) {
        win.set_always_on_top(always_on_top)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn desktop_widget_click_through(
    app: tauri::AppHandle,
    kind: String,
    enable: bool,
) -> Result<(), String> {
    let label = widget_window_label(&kind)?;
    if let Some(win) = app.get_webview_window(&label) {
        win.set_ignore_cursor_events(enable)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn desktop_widget_resize(
    win: tauri::WebviewWindow,
    w: f64,
    h: f64,
    x: Option<f64>,
) -> Result<(), String> {
    use tauri::{LogicalSize, PhysicalPosition};
    validate_size(w, h)?;
    validate_position(x, None)?;
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    win.set_size(LogicalSize::new(w.max(180.0), h.max(48.0)))
        .map_err(|e| e.to_string())?;
    if let Some(xl) = x {
        let scale = win.scale_factor().unwrap_or(1.0).max(1.0);
        let x_phys = (xl * scale).round() as i32;
        win.set_position(PhysicalPosition::new(x_phys, pos.y)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Clone, Copy)]
struct WallpaperSavedInfo {
    workerw: isize,
}

#[derive(Default)]
struct WallpaperState {
    active: Mutex<Option<WallpaperSavedInfo>>,
}

fn broadcast_wallpaper_state(app: &tauri::AppHandle, active: bool) {
    let flag = if active { "true" } else { "false" };
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.eval(&format!(
            "window.dispatchEvent(new CustomEvent('aria:wallpaper-change', {{ detail: {{ active: {} }} }}))",
            flag
        ));
    }
    for lbl in ["widget_island", "widget_vinyl", "widget_card", "widget_spectrum"] {
        if let Some(w) = app.get_webview_window(lbl) {
            let _ = w.eval(&format!("window.__setWallpaperState && window.__setWallpaperState({})", flag));
        }
    }
}

#[cfg(target_os = "windows")]
fn find_desktop_workerw() -> Result<isize, String> {
    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(lp_class_name: *const u16, lp_window_name: *const u16) -> isize;
        fn FindWindowExW(
            hwnd_parent: isize,
            hwnd_child_after: isize,
            lpsz_class: *const u16,
            lpsz_window: *const u16,
        ) -> isize;
        fn SendMessageTimeoutW(
            hwnd: isize,
            msg: u32,
            wparam: usize,
            lparam: isize,
            fu_flags: u32,
            u_timeout: u32,
            lpdw_result: *mut usize,
        ) -> isize;
        fn EnumWindows(
            lp_enum_func: unsafe extern "system" fn(isize, isize) -> i32,
            lparam: isize,
        ) -> i32;
    }

    unsafe extern "system" fn enum_find_workerw(hwnd: isize, lparam: isize) -> i32 {
        let def_view: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();
        let child = FindWindowExW(hwnd, 0, def_view.as_ptr(), std::ptr::null());
        if child != 0 {
            let worker_cls: Vec<u16> = "WorkerW\0".encode_utf16().collect();
            let w = FindWindowExW(0, hwnd, worker_cls.as_ptr(), std::ptr::null());
            if w != 0 {
                *(lparam as *mut isize) = w;
                return 0;
            }
        }
        1
    }

    let progman_cls: Vec<u16> = "Progman\0".encode_utf16().collect();
    let progman = unsafe { FindWindowW(progman_cls.as_ptr(), std::ptr::null()) };
    if progman == 0 {
        return Err("未找到 Windows 桌面 Progman 窗口".into());
    }
    let mut msg_res: usize = 0;
    unsafe {
        /* 唤醒桌面图标层后的 WorkerW（兼容 Win10 / Win11 23H2 / Win11 24H2） */
        let _ = SendMessageTimeoutW(progman, 0x052C, 0xD, 0x1, 0x0000, 1000, &mut msg_res);
    }
    let mut workerw: isize = 0;
    unsafe {
        let _ = EnumWindows(enum_find_workerw, &mut workerw as *mut isize as isize);
        if workerw == 0 {
            /* Win11 24H2 架构：SHELLDLL_DefView 与 WorkerW 均为 Progman 子窗 */
            let worker_cls: Vec<u16> = "WorkerW\0".encode_utf16().collect();
            let def_view: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();
            let dv = FindWindowExW(progman, 0, def_view.as_ptr(), std::ptr::null());
            if dv != 0 {
                workerw = FindWindowExW(progman, dv, worker_cls.as_ptr(), std::ptr::null());
            }
            if workerw == 0 {
                workerw = FindWindowExW(progman, 0, worker_cls.as_ptr(), std::ptr::null());
            }
        }
    }
    if workerw == 0 {
        return Err("未找到桌面背景层 WorkerW（请确认系统未禁用桌面壁纸）".into());
    }
    Ok(workerw)
}

#[cfg(target_os = "windows")]
fn attach_wallpaper_window_to_workerw(
    app: &tauri::AppHandle,
    wp_win: &tauri::WebviewWindow,
    workerw: isize,
) -> Result<(), String> {
    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Point {
        x: i32,
        y: i32,
    }
    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn SetParent(hwnd_child: isize, hwnd_new_parent: isize) -> isize;
        fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, n_index: i32, dw_new_long: isize) -> isize;
        fn SetWindowPos(
            hwnd: isize,
            hwnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
        fn MonitorFromWindow(hwnd: isize, dw_flags: u32) -> isize;
        fn GetMonitorInfoW(h_monitor: isize, lpmi: *mut MonitorInfo) -> i32;
        fn ScreenToClient(hwnd: isize, lp_point: *mut Point) -> i32;
        fn GetClientRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
    }

    const GWL_STYLE: i32 = -16;
    const GWL_EXSTYLE: i32 = -20;
    const WS_CHILD: isize = 0x4000_0000;
    const WS_VISIBLE: isize = 0x1000_0000;
    const WS_POPUP: isize = 0x8000_0000_u32 as isize;
    const WS_CAPTION: isize = 0x00C0_0000;
    const WS_BORDER: isize = 0x0080_0000;
    const WS_DLGFRAME: isize = 0x0040_0000;
    const WS_THICKFRAME: isize = 0x0004_0000;
    const WS_EX_WINDOWEDGE: isize = 0x0000_0100;
    const WS_EX_CLIENTEDGE: isize = 0x0000_0200;
    const WS_EX_APPWINDOW: isize = 0x0004_0000;
    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;
    const SWP_SHOWWINDOW: u32 = 0x0040;
    const MONITOR_DEFAULTTOPRIMARY: u32 = 1;
    const MONITOR_DEFAULTTONEAREST: u32 = 2;

    let hwnd = wp_win.hwnd().map_err(|e| e.to_string())?.0 as isize;
    apply_transparent_overlay_frame_fix(wp_win);

    /* 获取主窗口所在显示器的真实物理像素矩形（彻底解决 DPI 缩放 / 多屏偏移导致的铺不满与左右留边） */
    let ref_hwnd = app
        .get_webview_window("main")
        .and_then(|mw| mw.hwnd().ok())
        .map(|h| h.0 as isize)
        .unwrap_or(hwnd);

    let (client_x, client_y, phys_w, phys_h) = unsafe {
        let mut mon = MonitorFromWindow(ref_hwnd, MONITOR_DEFAULTTONEAREST);
        if mon == 0 {
            mon = MonitorFromWindow(0, MONITOR_DEFAULTTOPRIMARY);
        }
        let mut mi = MonitorInfo {
            cb_size: std::mem::size_of::<MonitorInfo>() as u32,
            rc_monitor: Rect::default(),
            rc_work: Rect::default(),
            dw_flags: 0,
        };
        if mon != 0 && GetMonitorInfoW(mon, &mut mi) != 0 {
            let r = mi.rc_monitor;
            let mut tl = Point { x: r.left, y: r.top };
            let _ = ScreenToClient(workerw, &mut tl);
            (tl.x, tl.y, (r.right - r.left).max(800), (r.bottom - r.top).max(600))
        } else {
            let mut cr = Rect::default();
            let _ = GetClientRect(workerw, &mut cr);
            (0, 0, (cr.right - cr.left).max(1280), (cr.bottom - cr.top).max(720))
        }
    };

    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let child_style = (style & !(WS_POPUP | WS_CAPTION | WS_BORDER | WS_DLGFRAME | WS_THICKFRAME))
            | WS_CHILD
            | WS_VISIBLE;
        let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, child_style);

        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let clean_ex = (ex_style & !(WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_APPWINDOW)) | WS_EX_TOOLWINDOW;
        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, clean_ex);

        let _ = SetParent(hwnd, workerw);
        let _ = SetWindowPos(
            hwnd,
            0,
            client_x,
            client_y,
            phys_w,
            phys_h,
            SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
        );
    }
    /* 同步通知 Tauri/WebView2 控制器更新到精确物理尺寸，避免内部视口留在创建时的旧宽高导致左右留黑边 */
    use tauri::PhysicalSize;
    let _ = wp_win.set_size(PhysicalSize::new(phys_w as u32, phys_h as u32));
    Ok(())
}

#[cfg(target_os = "windows")]
fn redraw_workerw(workerw: isize) {
    #[repr(C)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn InvalidateRect(hwnd: isize, lp_rect: *const Rect, b_erase: i32) -> i32;
        fn UpdateWindow(hwnd: isize) -> i32;
        fn RedrawWindow(hwnd: isize, lprc_update: *const Rect, hrgn_update: isize, flags: u32) -> i32;
    }
    const RDW_INVALIDATE: u32 = 0x0001;
    const RDW_ERASE: u32 = 0x0004;
    const RDW_ALLCHILDREN: u32 = 0x0080;
    const RDW_UPDATENOW: u32 = 0x0100;
    if workerw != 0 {
        unsafe {
            let _ = InvalidateRect(workerw, std::ptr::null(), 1);
            let _ = UpdateWindow(workerw);
            let _ = RedrawWindow(
                workerw,
                std::ptr::null(),
                0,
                RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW,
            );
        }
    }
}

#[cfg(target_os = "windows")]
fn close_wallpaper(app: &tauri::AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("desktop_wallpaper") {
        win.close().map_err(|e| e.to_string())?;
    }
    let saved = app.try_state::<WallpaperState>().and_then(|s| lock(&s.active).take());
    if let Some(info) = saved {
        redraw_workerw(info.workerw);
    }
    broadcast_wallpaper_state(app, false);
    Ok(false)
}

#[cfg(not(target_os = "windows"))]
fn close_wallpaper(_app: &tauri::AppHandle) -> Result<bool, String> {
    Err("动态壁纸模式仅支持 Windows 桌面版".into())
}

#[tauri::command]
async fn desktop_wallpaper_toggle(app: tauri::AppHandle, enable: bool) -> Result<bool, String> {
    let _toggle = WINDOW_TOGGLE.lock().await;
    if !enable {
        return close_wallpaper(&app);
    }
    ensure_open(&app)?;
    #[cfg(not(target_os = "windows"))]
    {
        return Err("动态壁纸模式仅支持 Windows 桌面版".into());
    }
    #[cfg(target_os = "windows")]
    {
        let workerw = find_desktop_workerw()?;
        let wp_win = if let Some(existing) = app.get_webview_window("desktop_wallpaper") {
            existing
        } else {
            /* ★ 直接加载 Aria 真实主应用（?wallpaper=1 纯舞台镜像模式）：
               完整渲染 Aria 全部 17 种歌词/视觉舞台，零 GUI 控件栏，同时 100% 保留主窗口。 */
            let url = tauri::Url::parse(&format!("http://localhost:{}/index.html?wallpaper=1", server_port()))
                .map_err(|e| e.to_string())?;
            let mut builder = tauri::WebviewWindowBuilder::new(
                &app,
                "desktop_wallpaper",
                tauri::WebviewUrl::External(url),
            )
            .title("Aria 动态桌面壁纸")
            .inner_size(1920.0, 1080.0)
            .decorations(false)
            .transparent(false)
            .always_on_top(false)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .focused(false)
            .visible(true);
            #[cfg(target_os = "windows")]
            if let Some(args) = shared_browser_args(&app) {
                builder = builder.additional_browser_args(&args);
            }
            builder.build().map_err(|e| e.to_string())?
        };
        if let Err(err) = attach_wallpaper_window_to_workerw(&app, &wp_win, workerw) {
            let _ = close_wallpaper(&app);
            return Err(err);
        }
        {
            let state = app.try_state::<WallpaperState>().ok_or("wallpaper state unavailable")?;
            let mut guard = lock(&state.active);
            *guard = Some(WallpaperSavedInfo { workerw });
        }
        broadcast_wallpaper_state(&app, true);
        /* 保持主窗口在前台可见不丢失 */
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.set_focus();
        }
        Ok(true)
    }
}

#[tauri::command]
fn desktop_wallpaper_status(app: tauri::AppHandle) -> bool {
    app.get_webview_window("desktop_wallpaper").is_some()
        && app
            .try_state::<WallpaperState>()
            .map(|s| lock(&s.active).is_some())
            .unwrap_or(false)
}

#[tauri::command]
fn desktop_widget_focus_main(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.unminimize();
        let _ = main_win.show();
        let _ = main_win.set_focus();
    }
    Ok(())
}

/* ================= WebView2 麦克风误拒自愈 + 系统隐私快捷入口 ================= */

/// 扫描并清除 WebView2 用户配置里对本机 `localhost:8001` 的麦克风拦截记录（setting == 2）。
/// WebView2 无地址栏锁图标，用户一旦误点「拒绝」将永久无法录音；在应用启动前（WebView2
/// 读取 Preferences 之前）自动自愈，彻底杜绝「误拒变砖」。
fn heal_webview_mic_denial() -> (bool, String) {
    #[cfg(target_os = "windows")]
    {
        let local_app = match std::env::var("LOCALAPPDATA") {
            Ok(v) if !v.is_empty() => std::path::PathBuf::from(v),
            _ => return (false, String::new()),
        };
        let candidates = [
            local_app.join("com.lyrics.player").join("EBWebView").join("Default").join("Preferences"),
            local_app.join("Aria").join("EBWebView").join("Default").join("Preferences"),
        ];
        for pref_path in candidates {
            if !pref_path.is_file() {
                continue;
            }
            let Ok(raw) = std::fs::read_to_string(&pref_path) else {
                continue;
            };
            let Ok(mut root) = serde_json::from_str::<serde_json::Value>(&raw) else {
                continue;
            };
            let mut changed = false;
            if let Some(mic_map) = root
                .get_mut("profile")
                .and_then(|v| v.get_mut("content_settings"))
                .and_then(|v| v.get_mut("exceptions"))
                .and_then(|v| v.get_mut("media_stream_mic"))
                .and_then(|v| v.as_object_mut())
            {
                let keys: Vec<String> = mic_map.keys().cloned().collect();
                for k in keys {
                    if k.contains("localhost:80") || k.contains("127.0.0.1:80") || k.contains(&format!("localhost:{}", server_port())) {
                        let is_blocked = mic_map
                            .get(&k)
                            .and_then(|v| v.get("setting"))
                            .and_then(|s| s.as_i64())
                            == Some(2);
                        if is_blocked {
                            mic_map.remove(&k);
                            changed = true;
                        }
                    }
                }
            }
            if changed {
                if let Ok(serialized) = serde_json::to_string(&root) {
                    if std::fs::write(&pref_path, serialized).is_ok() {
                        eprintln!("[mic-heal] cleared blocked mic permission in {}", pref_path.display());
                        return (true, pref_path.display().to_string());
                    }
                }
            }
        }
    }
    (false, String::new())
}

#[derive(serde::Serialize)]
struct MicResetResult {
    healed: bool,
    path: String,
}

#[tauri::command]
fn reset_mic_permission() -> MicResetResult {
    let (healed, path) = heal_webview_mic_denial();
    MicResetResult { healed, path }
}

#[tauri::command]
fn open_mic_settings() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("cmd");
        hide_console(&mut cmd)
            .args(["/C", "start", "", "ms-settings:privacy-microphone"])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 读取启动屏外观主题快照（先读 cache/splash_theme.json，缺失时按 cache/mods_state.json 兜底推导），
/// 解决 splash.html (tauri://localhost) 与主界面 (http://localhost:8001) 不同源导致外观启动屏失配问题。
fn load_splash_theme_json() -> Option<String> {
    let mut dirs = Vec::new();
    let ad = app_dir();
    if !ad.as_os_str().is_empty() {
        dirs.push(ad);
    }
    if let Some(pr) = project_root() {
        dirs.push(pr);
    }
    for base in &dirs {
        let sp = base.join("cache").join("splash_theme.json");
        if sp.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&sp) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if val.get("modId").and_then(|v| v.as_str()).map(|s| !s.is_empty()).unwrap_or(false) {
                        return Some(val.to_string());
                    }
                }
            }
        }
    }
    /* 兜底：首次升级尚无 splash_theme.json 时，按 cache/mods_state.json 中已启用的官方外观模组推导 */
    for base in &dirs {
        let ms = base.join("cache").join("mods_state.json");
        if !ms.is_file() {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(&ms) else { continue };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else { continue };
        let mod_id = val.get("activeAppearanceModId")
            .or_else(|| val.get("active_appearance_mod_id"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if mod_id == "ios26-liquid-glass" {
            let tone = val.get("modSettings")
                .and_then(|m| m.get(mod_id))
                .and_then(|s| s.get("glassTone"))
                .and_then(|v| v.as_str())
                .unwrap_or("apple-dark");
            let is_light = tone.contains("light");
            let is_blue = tone.contains("tahoe");
            let accent = if is_blue { if is_light { "#007aff" } else { "#0a84ff" } } else { if is_light { "#fa2d48" } else { "#ff375f" } };
            let snap = serde_json::json!({
                "modId": mod_id,
                "mode": if is_light { "light" } else { "dark" },
                "bg": if is_light { "radial-gradient(66% 56% at 50% 44%, rgba(255, 255, 255, 0.96) 0%, #eaedf4 100%)" } else { "radial-gradient(66% 56% at 50% 44%, rgba(30, 36, 52, 0.62) 0%, #080a10 100%)" },
                "fg": if is_light { "#16181d" } else { "rgba(248, 250, 255, 0.95)" },
                "muted": if is_light { "rgba(22, 24, 29, 0.54)" } else { "rgba(235, 240, 255, 0.48)" },
                "accent": accent,
                "surface": if is_light { "rgba(255, 255, 255, 0.64)" } else { "rgba(255, 255, 255, 0.10)" },
                "border": if is_light { "rgba(255, 255, 255, 0.90)" } else { "rgba(255, 255, 255, 0.24)" }
            });
            return Some(snap.to_string());
        } else if mod_id == "google-material-ui" {
            let color_mode = val.get("modSettings")
                .and_then(|m| m.get(mod_id))
                .and_then(|s| s.get("colorMode"))
                .and_then(|v| v.as_str())
                .unwrap_or("dark");
            let is_light = color_mode == "light";
            let snap = serde_json::json!({
                "modId": mod_id,
                "mode": if is_light { "light" } else { "dark" },
                "bg": if is_light { "#fef7ff" } else { "#141218" },
                "fg": if is_light { "#1d1b20" } else { "#e6e0e9" },
                "muted": if is_light { "#49454f" } else { "#cac4d0" },
                "accent": if is_light { "#6750a4" } else { "#d0bcff" },
                "surface": if is_light { "#f3edf7" } else { "#211f26" },
                "border": if is_light { "#cac4d0" } else { "#49454f" }
            });
            return Some(snap.to_string());
        }
    }
    None
}

#[tauri::command]
fn desktop_lyrics_move(win: tauri::WebviewWindow, x: f64, y: f64) -> Result<(), String> {
    use tauri::LogicalPosition;
    validate_position(Some(x), Some(y))?;
    win.set_position(LogicalPosition::new(x, y))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn desktop_lyrics_pos(win: tauri::WebviewWindow) -> Result<(f64, f64), String> {
    let p = win.outer_position().map_err(|e| e.to_string())?;
    let sc = win.scale_factor().unwrap_or(1.0).max(1.0) as f64;
    Ok((p.x as f64 / sc, p.y as f64 / sc))
}

/* ★ 锁定/解锁必须始终作用于 desktop_lyrics 窗口本身：
   此前参数为 win: WebviewWindow 时，Tauri 注入的是"调用方"窗口 ——
   主界面点解锁时实际改的是主窗口的穿透状态，歌词窗口永远保持穿透，
   表现为"控制按钮消失且无法解锁"。改为 AppHandle 显式取目标窗口。 */
#[tauri::command]
fn desktop_lyrics_click_through(app: tauri::AppHandle, enable: bool) -> Result<(), String> {
    let win = app
        .get_webview_window("desktop_lyrics")
        .ok_or_else(|| "desktop_lyrics window not found".to_string())?;
    win.set_ignore_cursor_events(enable)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn desktop_lyrics_start_drag(win: tauri::WebviewWindow) -> Result<(), String> {
    /* OS 原生拖拽：由 DWM 以 60fps+ 合成，彻底杜绝 IPC 抖动/闪烁/跟手差；
       拖拽结束后立即复固透明悬浮窗样式，防止 Windows SC_MOVE 恢复非客户区或左上角图标。 */
    let res = win.start_dragging().map_err(|e| e.to_string());
    #[cfg(target_os = "windows")]
    if win.label() != "main" {
        apply_transparent_overlay_frame_fix(&win);
    }
    res
}

#[tauri::command]
fn desktop_lyrics_resize(
    win: tauri::WebviewWindow,
    w: f64,
    h: f64,
    x: Option<f64>,
) -> Result<(), String> {
    /* ★ 改为「绝对锚点定位」：横向位置 X 由前端按（锚点中点 − 新宽/2）算好后传进来，
       这里只做大→物理像素换算与设值，**不再读当前位置做增量平移**。

       为什么必须这样：旧实现是
           `set_position(LogicalPosition(pos.x/scale + (old_w - w)/2, pos.y/scale))`
       即「当前 X + Δw/2」，而 outer_position() 给的是物理整数、set_position 又按 scale
       换算回物理整数，**往返每一步都可能有亚像素取整误差**；歌词每换一句宽度变化 >12px
       就会调一次 → 误差逐句累积，窗口看起来在缓慢漂移（屏幕缩放 ≠100% 时最明显），
       且被前端 savePos 每 3s 持久化，重启也回不去。

       锚点式下 X = f(锚点, 新宽)，与当前 X 无关 → 重复调用结果完全相同，不可能累积。

       x = None（冷启动/锚点未知）：只改尺寸、保持左边缘不挪位，与旧「防重启右漂」一致。
       Y 用 outer_position() 的**物理整数原样回传**，避免 Y 也被取整逻辑带偏。 */
    use tauri::{LogicalSize, PhysicalPosition};
    validate_size(w, h)?;
    validate_position(x, None)?;
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    win.set_size(LogicalSize::new(w, h))
        .map_err(|e| e.to_string())?;
    if let Some(xl) = x {
        let scale = win.scale_factor().map_err(|e| e.to_string())?;
        let x_phys = (xl * scale).round() as i32;
        win.set_position(PhysicalPosition::new(x_phys, pos.y))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/* ================= Windows 真遮挡 & 全屏/无边框游戏检测（2026-12-05） =================
   背景：WebView2 在无边框窗口（Borderless）或未最小化切游戏时 document.hidden 仍为 false，
   导致主窗口 WebGL/Pixi/Three.js 与高刷 rAF 继续在游戏背后满帧抢占显卡，令游戏 FPS 暴跌。
   通过纯 Win32 FFI（零额外 crate 依赖）每 450ms 检测：
     1) 主窗口是否最小化/隐藏（IsIconic / IsWindowVisible）；
     2) 是否处于全屏 D3D 游戏（SHQueryUserNotificationState: QUNS_RUNNING_D3D_FULL_SCREEN）；
     3) 前台非本进程窗口是否铺满屏幕或覆盖 >=90% 主窗口区域（含无边框游戏与最大化窗口）。
   状态变化时立即推送 `aria:window-occlusion` 给前端进入 TIER_HIDDEN 零 GPU 休眠，
   并可在开启「全屏游戏免打扰」时自动隐藏桌面歌词/小组件以恢复 Windows Direct Flip。 */

const OVERLAY_WINDOW_LABELS: [&str; 5] = [
    "desktop_lyrics",
    "widget_island",
    "widget_vinyl",
    "widget_card",
    "widget_spectrum",
];

struct OcclusionMonitorState {
    running: AtomicBool,
    auto_hide_overlays_in_game: AtomicBool,
    last_occluded: AtomicBool,
    last_fullscreen_game: AtomicBool,
    last_minimized: AtomicBool,
    hidden_overlays: Mutex<Vec<String>>,
}

impl Default for OcclusionMonitorState {
    fn default() -> Self {
        Self {
            running: AtomicBool::new(true),
            auto_hide_overlays_in_game: AtomicBool::new(false),
            last_occluded: AtomicBool::new(false),
            last_fullscreen_game: AtomicBool::new(false),
            last_minimized: AtomicBool::new(false),
            hidden_overlays: Mutex::new(Vec::new()),
        }
    }
}

#[cfg(target_os = "windows")]
fn probe_main_window_occlusion(main_hwnd: isize) -> (bool, bool, bool) {
    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn IsIconic(hwnd: isize) -> i32;
        fn IsWindowVisible(hwnd: isize) -> i32;
        fn GetForegroundWindow() -> isize;
        fn GetWindowRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
        fn GetWindowThreadProcessId(hwnd: isize, lpdw_process_id: *mut u32) -> u32;
        fn MonitorFromWindow(hwnd: isize, dw_flags: u32) -> isize;
        fn GetMonitorInfoW(h_monitor: isize, lpmi: *mut MonitorInfo) -> i32;
        fn GetClassNameW(hwnd: isize, lp_class_name: *mut u16, n_max_count: i32) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcessId() -> u32;
    }
    #[link(name = "shell32")]
    extern "system" {
        fn SHQueryUserNotificationState(pquns: *mut i32) -> i32;
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *mut std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14;
    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const QUNS_BUSY: i32 = 2;
    const QUNS_RUNNING_D3D_FULL_SCREEN: i32 = 3;

    unsafe fn get_visual_rect(hwnd: isize) -> Option<Rect> {
        let mut r = Rect::default();
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut r as *mut Rect as *mut std::ffi::c_void,
            std::mem::size_of::<Rect>() as u32,
        ) == 0
            && r.right > r.left
            && r.bottom > r.top
        {
            return Some(r);
        }
        if GetWindowRect(hwnd, &mut r) != 0 && r.right > r.left && r.bottom > r.top {
            return Some(r);
        }
        None
    }

    unsafe {
        if main_hwnd == 0 {
            return (false, false, false);
        }
        let minimized = IsIconic(main_hwnd) != 0 || IsWindowVisible(main_hwnd) == 0;

        let mut quns: i32 = 0;
        let quns_ok = SHQueryUserNotificationState(&mut quns) == 0;
        let d3d_fs = quns_ok && quns == QUNS_RUNNING_D3D_FULL_SCREEN;
        let quns_busy = quns_ok && quns == QUNS_BUSY;

        let fg = GetForegroundWindow();
        if fg == 0 || fg == main_hwnd {
            if d3d_fs {
                return (true, true, minimized);
            }
            return (minimized, false, minimized);
        }

        let mut fg_pid: u32 = 0;
        GetWindowThreadProcessId(fg, &mut fg_pid);
        if fg_pid != 0 && fg_pid == GetCurrentProcessId() {
            /* 前台窗口属于本进程（如用户点击桌面歌词/小组件/对话框），绝不误判为游戏遮挡 */
            return (minimized, false, minimized);
        }

        if IsWindowVisible(fg) == 0 || IsIconic(fg) != 0 {
            return (minimized || d3d_fs, d3d_fs, minimized);
        }

        let mut cloaked: u32 = 0;
        if DwmGetWindowAttribute(
            fg,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut std::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        ) == 0
            && cloaked != 0
        {
            return (minimized || d3d_fs, d3d_fs, minimized);
        }

        /* 排除桌面壁纸宿主与任务栏，避免点一下空白桌面或任务栏就误判全屏覆盖 */
        let mut cls_buf = [0u16; 96];
        let cls_len = GetClassNameW(fg, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
        if cls_len > 0 {
            let cls = String::from_utf16_lossy(&cls_buf[..cls_len as usize]);
            if matches!(
                cls.as_str(),
                "Progman"
                    | "WorkerW"
                    | "Shell_TrayWnd"
                    | "Shell_SecondaryTrayWnd"
                    | "NotifyIconOverflowWindow"
            ) {
                return (minimized || d3d_fs, d3d_fs, minimized);
            }
        }

        let fg_mon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
        let main_mon = MonitorFromWindow(main_hwnd, MONITOR_DEFAULTTONEAREST);
        let same_mon = fg_mon != 0 && fg_mon == main_mon;

        let fg_rect = get_visual_rect(fg);
        let main_rect = get_visual_rect(main_hwnd);

        let mut fg_is_fullscreen = false;
        if let Some(fr) = fg_rect {
            if fg_mon != 0 {
                let mut mi = MonitorInfo {
                    cb_size: std::mem::size_of::<MonitorInfo>() as u32,
                    rc_monitor: Rect::default(),
                    rc_work: Rect::default(),
                    dw_flags: 0,
                };
                if GetMonitorInfoW(fg_mon, &mut mi) != 0 {
                    let mr = mi.rc_monitor;
                    fg_is_fullscreen = fr.left <= mr.left + 8
                        && fr.top <= mr.top + 8
                        && fr.right >= mr.right - 8
                        && fr.bottom >= mr.bottom - 8;
                }
            }
        }

        let mut fg_covers_main = false;
        if let (Some(fr), Some(mr)) = (fg_rect, main_rect) {
            let main_w = (mr.right - mr.left).max(0) as i64;
            let main_h = (mr.bottom - mr.top).max(0) as i64;
            let main_area = main_w * main_h;
            if main_area > 0 {
                let ix1 = fr.left.max(mr.left);
                let iy1 = fr.top.max(mr.top);
                let ix2 = fr.right.min(mr.right);
                let iy2 = fr.bottom.min(mr.bottom);
                let iw = (ix2 - ix1).max(0) as i64;
                let ih = (iy2 - iy1).max(0) as i64;
                let inter_area = iw * ih;
                /* 允许窗口边缘/任务栏 10% 余量：常规最大化或无边框游戏盖住主窗即触发休眠 */
                fg_covers_main = inter_area * 100 >= main_area * 90;
            }
        }

        let fullscreen_game = d3d_fs || (fg_is_fullscreen && (same_mon || quns_busy));
        let occluded = minimized || fg_covers_main || (d3d_fs && same_mon) || (fg_is_fullscreen && same_mon);
        (occluded, fullscreen_game, minimized)
    }
}

#[cfg(not(target_os = "windows"))]
fn probe_main_window_occlusion(_main_hwnd: isize) -> (bool, bool, bool) {
    (false, false, false)
}

// Window visibility queries can block waiting for the UI thread. Run the
// entire reconciliation there and never call Tauri under hidden_overlays.
fn sync_game_overlay_visibility(app: &tauri::AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(state) = handle.try_state::<OcclusionMonitorState>() else {
            return;
        };
        if !state.running.load(Ordering::SeqCst) {
            return;
        }
        if state.last_fullscreen_game.load(Ordering::SeqCst)
            && state.auto_hide_overlays_in_game.load(Ordering::SeqCst)
        {
            for label in OVERLAY_WINDOW_LABELS {
                if let Some(win) = handle.get_webview_window(label) {
                    if win.is_visible().unwrap_or(false) && win.hide().is_ok() {
                        let mut hidden = lock(&state.hidden_overlays);
                        if !hidden.iter().any(|s| s == label) {
                            hidden.push(label.to_owned());
                        }
                    }
                }
            }
        } else {
            let restore = std::mem::take(&mut *lock(&state.hidden_overlays));
            for label in restore {
                if let Some(win) = handle.get_webview_window(&label) {
                    let _ = win.show();
                }
            }
        }
    });
}

fn emit_window_occlusion(app: &tauri::AppHandle, occluded: bool, fullscreen_game: bool, minimized: bool) {
    let payload = serde_json::json!({
        "occluded": occluded,
        "fullscreenGame": fullscreen_game,
        "minimized": minimized,
    });
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.emit("aria:window-occlusion", payload.clone());
    }
    if let Some(wp_win) = app.get_webview_window("desktop_wallpaper") {
        let _ = wp_win.emit("aria:window-occlusion", payload);
    }
}

#[tauri::command]
fn get_window_occlusion_state(state: tauri::State<'_, OcclusionMonitorState>) -> serde_json::Value {
    serde_json::json!({
        "occluded": state.last_occluded.load(Ordering::SeqCst),
        "fullscreenGame": state.last_fullscreen_game.load(Ordering::SeqCst),
        "minimized": state.last_minimized.load(Ordering::SeqCst),
        "autoHideOverlaysInGame": state.auto_hide_overlays_in_game.load(Ordering::SeqCst),
    })
}

#[tauri::command]
fn set_game_auto_hide_overlays(
    app: tauri::AppHandle,
    state: tauri::State<'_, OcclusionMonitorState>,
    enabled: bool,
) -> bool {
    state.auto_hide_overlays_in_game.store(enabled, Ordering::SeqCst);
    sync_game_overlay_visibility(&app);
    enabled
}

#[cfg(target_os = "windows")]
mod desktop_input {
    use super::*;
    use std::os::windows::io::{FromRawHandle, OwnedHandle, RawHandle};
    use std::ptr::null;

    #[repr(C)]
    #[derive(Default)]
    struct Msg {
        hwnd: isize,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        point: [i32; 2],
        private: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(attrs: *const (), owner: i32, name: *const u16) -> RawHandle;
        fn GetLastError() -> u32;
        fn GetCurrentThreadId() -> u32;
    }
    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(class: *const u16, title: *const u16) -> isize;
        fn IsIconic(hwnd: isize) -> i32;
        fn ShowWindow(hwnd: isize, command: i32) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
        fn SetPropW(hwnd: isize, key: *const u16, data: isize) -> i32;
        fn GetPropW(hwnd: isize, key: *const u16) -> isize;
        fn RegisterHotKey(hwnd: isize, id: i32, modifiers: u32, key: u32) -> i32;
        fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
        fn PeekMessageW(msg: *mut Msg, hwnd: isize, min: u32, max: u32, remove: u32) -> i32;
        fn GetMessageW(msg: *mut Msg, hwnd: isize, min: u32, max: u32) -> i32;
        fn PostThreadMessageW(thread: u32, msg: u32, w: usize, l: isize) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    // The second process has its own OnceLock. Publish the actual port in
    // case the first process found 8001 busy.
    const PORT_KEY: &str = "AriaMusicPlayer_ServerPort_V1";
    pub fn publish_port(window: &tauri::WebviewWindow) {
        if let Ok(hwnd) = window.hwnd() {
            unsafe { SetPropW(hwnd.0 as isize, wide(PORT_KEY).as_ptr(), server_port() as isize) };
        }
    }

    pub(super) fn forward(path: &Path, port: u16) -> io::Result<()> {
        let timeout = Duration::from_millis(1500);
        let mut stream = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), timeout)?;
        stream.set_read_timeout(Some(timeout))?;
        stream.set_write_timeout(Some(timeout))?;
        let body = serde_json::json!({"path": path.to_string_lossy()}).to_string();
        write!(
            stream,
            "POST /api/local-music/open-external HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\
             Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )?;
        stream.read_exact(&mut [0; 1])
    }

    pub fn acquire() -> Result<Option<OwnedHandle>, ()> {
        if std::env::var("ARIA_ALLOW_MULTI_INSTANCE").as_deref() == Ok("1") {
            return Ok(None);
        }
        let name = wide(r"Local\AriaMusicPlayer_SingleInstance_V1");
        let raw = unsafe { CreateMutexW(null(), 0, name.as_ptr()) };
        let error = unsafe { GetLastError() };
        if raw.is_null() {
            eprintln!("[instance] CreateMutexW failed: {error}");
            return Ok(None);
        }
        let guard = unsafe { OwnedHandle::from_raw_handle(raw) };
        if error != 183 {
            return Ok(Some(guard));
        }
        let hwnd = unsafe { FindWindowW(null(), wide("Aria").as_ptr()) };
        let audio = std::env::args_os().skip(1).map(PathBuf::from).find(|p| {
            let ext = p.extension().and_then(|ext| ext.to_str()).map(str::to_ascii_lowercase);
            matches!(ext.as_deref(), Some(
                "mp3" | "flac" | "wav" | "m4a" | "aac" | "ogg" | "opus" | "wma" | "alac" | "ape" | "aiff"
            )) && p.is_file()
        });
        if let Some(path) = audio.and_then(|p| std::path::absolute(p).ok()) {
            let port = unsafe { GetPropW(hwnd, wide(PORT_KEY).as_ptr()) };
            let port = u16::try_from(port).ok().filter(|p| *p >= 1024).unwrap_or_else(server_port);
            if let Err(err) = forward(&path, port) {
                eprintln!("[instance] forwarding failed: {err}");
            }
        }
        if hwnd != 0 {
            unsafe {
                ShowWindow(hwnd, if IsIconic(hwnd) != 0 { 9 } else { 5 });
                SetForegroundWindow(hwnd);
            }
        }
        Err(())
    }

    pub struct Hotkeys {
        thread: u32,
        worker: std::thread::JoinHandle<()>,
        pub registered: u32,
    }

    impl Hotkeys {
        pub fn start(app: tauri::AppHandle) -> Result<Self, String> {
            let (tx, rx) = std::sync::mpsc::channel();
            let worker = std::thread::Builder::new()
                .name("aria-hotkeys".into())
                .spawn(move || {
                    let mut msg = Msg::default();
                    // Create the message queue before publishing the thread ID.
                    unsafe { PeekMessageW(&mut msg, 0, 0, 0, 0) };
                    let mut active = [false; BINDINGS.len()];
                    for (i, &(key, _, shortcut)) in BINDINGS.iter().enumerate() {
                        let id = (i + 1) as i32;
                        if unsafe { RegisterHotKey(0, id, 0x4003, key) } == 0 {
                            eprintln!("[hotkeys] cannot register {shortcut}: {}", io::Error::last_os_error());
                        } else {
                            active[i] = true;
                        }
                    }
                    let tid = unsafe { GetCurrentThreadId() };
                    let count = active.iter().filter(|&&ok| ok).count() as u32;
                    if tx.send((tid, count)).is_ok() {
                        while unsafe { GetMessageW(&mut msg, 0, 0, 0) } > 0 {
                            const WM_HOTKEY: u32 = 0x0312;
                            let index = msg.wparam.wrapping_sub(1);
                            if msg.message != WM_HOTKEY || active.get(index) != Some(&true) {
                                continue;
                            }
                            let payload = serde_json::json!({"action": BINDINGS[index].1});
                            if let Err(err) = app.emit("aria://global-hotkey", payload) {
                                eprintln!("[hotkeys] emit failed: {err}");
                            }
                        }
                    }
                    for (i, registered) in active.into_iter().enumerate() {
                        if registered {
                            unsafe { UnregisterHotKey(0, (i + 1) as i32) };
                        }
                    }
                })
                .map_err(|err| err.to_string())?;
            let (thread, registered) = rx.recv().map_err(|err| err.to_string())?;
            Ok(Self { thread, worker, registered })
        }

        pub fn request_stop(&self) -> Result<(), String> {
            const WM_QUIT: u32 = 0x0012;
            if !self.worker.is_finished() && unsafe { PostThreadMessageW(self.thread, WM_QUIT, 0, 0) } == 0 {
                return Err(io::Error::last_os_error().to_string());
            }
            Ok(())
        }

        pub fn join(self) {
            let _ = self.worker.join();
        }
    }
}

const BINDINGS: [(u32, &str, &str); 6] = [
    (0x20, "play_pause", "Ctrl+Alt+Space"),
    (0x27, "next", "Ctrl+Alt+Right"),
    (0x25, "prev", "Ctrl+Alt+Left"),
    (0x4C, "toggle_desktop_lyrics", "Ctrl+Alt+L"),
    (0x26, "vol_up", "Ctrl+Alt+Up"),
    (0x28, "vol_down", "Ctrl+Alt+Down"),
];

#[derive(Default)]
struct GlobalHotkeyState {
    #[cfg(target_os = "windows")]
    worker: Mutex<Option<desktop_input::Hotkeys>>,
}

impl GlobalHotkeyState {
    #[cfg(target_os = "windows")]
    fn configure(&self, app: &tauri::AppHandle, enabled: bool) -> Result<u32, String> {
        let mut slot = lock(&self.worker);
        if enabled {
            if slot.is_none() {
                *slot = Some(desktop_input::Hotkeys::start(app.clone())?);
            }
        } else if let Some(worker) = slot.as_ref() {
            worker.request_stop()?;
            if let Some(worker) = slot.take() {
                worker.join();
            }
        }
        Ok(slot.as_ref().map_or(0, |w| w.registered))
    }
}

#[tauri::command]
fn set_global_hotkeys_enabled(
    app: tauri::AppHandle,
    state: tauri::State<'_, GlobalHotkeyState>,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "windows")]
    {
        let registered = state.configure(&app, enabled)?;
        Ok(serde_json::json!({"ok": true, "enabled": enabled, "registered": registered}))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, state, enabled);
        Ok(serde_json::json!({"ok": true, "supported": false, "enabled": false, "registered": 0}))
    }
}

#[tauri::command]
fn get_global_hotkeys_status(state: tauri::State<'_, GlobalHotkeyState>) -> serde_json::Value {
    #[cfg(target_os = "windows")]
    let (enabled, registered) = {
        let slot = lock(&state.worker);
        (slot.is_some(), slot.as_ref().map_or(0, |w| w.registered))
    };
    #[cfg(not(target_os = "windows"))]
    let (enabled, registered) = { let _ = state; (false, 0) };
    let bindings: Vec<_> = BINDINGS.iter().map(|&(_, action, shortcut)| {
        serde_json::json!({"action": action, "shortcut": shortcut})
    }).collect();
    serde_json::json!({"supported": cfg!(windows), "enabled": enabled, "registered": registered, "bindings": bindings})
}

fn shutdown(app: &tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    if let Some(state) = app.try_state::<GlobalHotkeyState>() {
        if let Err(err) = state.configure(app, false) {
            eprintln!("[hotkeys] shutdown failed: {err}");
        }
    }
    if let Some(state) = app.try_state::<OcclusionMonitorState>() {
        state.running.store(false, Ordering::SeqCst);
    }
    if let Some(state) = app.try_state::<SidecarState>() {
        lock(&state.0).stop(true);
    }
    if let Some(state) = app.try_state::<NativeAudioState>() {
        state.shutdown();
    }
}

fn hotkey_permissions(authority: &mut tauri::ipc::RuntimeAuthority, port: u16) {
    // The inline app manifest does not include these commands. Tauri's HTTP
    // IPC supplies only Origin, while postMessage may include the page path.
    let pattern = format!("http://localhost:{port}/*");
    for command in ["set_global_hotkeys_enabled", "get_global_hotkeys_status"] {
        authority.__allow_command(
            command.into(),
            tauri::utils::acl::ExecutionContext::Remote {
                url: pattern.parse().expect("valid Aria origin"),
            },
        );
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    let Ok(_instance) = desktop_input::acquire() else { return };
    /* ★ WebView2 启动前自动自愈麦克风误拒记录：避免用户误点「拒绝」后因无地址栏图标而永久变砖 */
    let _ = heal_webview_mic_denial();

    let mut context = tauri::generate_context!();
    if server_port::select_once().is_ok() {
        hotkey_permissions(context.runtime_authority_mut(), server_port());
    }
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .manage(SidecarState::default())
        .manage(NativeAudioState::new())
        .manage(WallpaperState::default())
        .manage(OcclusionMonitorState::default())
        .manage(GlobalHotkeyState::default())
        .invoke_handler(tauri::generate_handler![
            set_global_hotkeys_enabled,
            get_global_hotkeys_status,
            sidecar_status,
            sidecar_start,
            sidecar_stop,
            page_loaded,
            get_window_occlusion_state,
            set_game_auto_hide_overlays,
            desktop_lyrics_show,
            desktop_lyrics_move,
            desktop_lyrics_pos,
            desktop_lyrics_click_through,
            desktop_lyrics_start_drag,
            desktop_lyrics_resize,
            desktop_widget_open,
            desktop_widget_close,
            desktop_widget_set_top,
            desktop_widget_click_through,
            desktop_widget_resize,
            desktop_widget_focus_main,
            desktop_wallpaper_toggle,
            desktop_wallpaper_status,
            reset_mic_permission,
            open_mic_settings,
            native_audio::native_audio_status,
            native_audio::native_audio_devices,
            native_audio::native_audio_check_exclusive,
            native_audio::native_audio_load,
            native_audio::native_audio_play,
            native_audio::native_audio_pause,
            native_audio::native_audio_seek,
            native_audio::native_audio_set_volume,
            native_audio::native_audio_set_eq,
            native_audio::native_audio_set_spatial,
            native_audio::native_audio_set_rate,
            native_audio::native_audio_set_output,
            native_audio::native_audio_snapshot,
            native_audio::native_audio_release_output
        ])
        .setup(|app| {
            #[cfg(target_os = "windows")]
            if let Err(err) = app.state::<GlobalHotkeyState>().configure(app.handle(), true) {
                eprintln!("[hotkeys] startup failed: {err}");
            }
            // 启动时确定性拉起 Python 核心服务（shazam 18089 改为按需拉起，省 20MB 内存）
            let state = app.state::<SidecarState>();
            if !start_sidecar(&state) {
                eprintln!("[sidecar] auto-start failed; frontend may retry via sidecar_start");
            }
            /* ★ Microsoft Store 式全窗启动屏：
               - `main` 主窗口以原尺寸（1200×800）visible:true 启动，直接加载 dist-stub/splash.html；
               - 启动瞬间即从磁盘读取 cache/splash_theme.json（或 mods_state.json）注入外观模组启动屏样式，
                 解决 tauri://localhost 与 http://localhost:8001 不同源导致启动屏不跟随外观模组的问题；
               - 后台线程等 Python TCP/HTTP 就绪后，原地导航 `main` 到 http://localhost:<port>/index.html。 */
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                desktop_input::publish_port(&window);
                #[cfg(target_os = "windows")]
                apply_windows_frame_fix(&window);
                if let Some(splash_json) = load_splash_theme_json() {
                    let js = format!("if(window.__applySplashTheme)window.__applySplashTheme({});", splash_json);
                    let _ = window.eval(&js);
                    let win_sp = window.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(60));
                        let _ = win_sp.eval(&js);
                    });
                }
                let win = window.clone();
                std::thread::spawn(move || {
                    let port = server_port();
                    let Some(state) = win.try_state::<SidecarState>() else { return };
                    let ready = wait_for_server(&state);
                    if !ready {
                        eprintln!("[sidecar] server not ready within timeout on port {}", port);
                        let notice_js = format!(
                            "if(window.__setSplashNotice){{window.__setSplashNotice('本地服务启动超时，请确认 {} 端口未被防火墙拦截','Local service timed out (port {})');}}",
                            port, port
                        );
                        let _ = win.eval(&notice_js);
                        return;
                    }
                    // Only report after verifying the child job, /api/version and /index.html.
                    #[cfg(debug_assertions)]
                    if let Some(path) = std::env::var_os("ARIA_STARTUP_REPORT") {
                        if let Err(e) = server_port::report(Path::new(&path), port) {
                            eprintln!("[sidecar] readiness report failed: {e}");
                        }
                    }
                    /* ★ 同 lyrics.html：窗口必须走 localhost —— AI 反代 Worker 的来源
                       白名单只放行 localhost，用 127.0.0.1 会 403。 */
                    if let Ok(url) = tauri::Url::parse(&format!("http://localhost:{}/index.html", server_port())) {
                        for attempt in 1..=3 {
                            let alive = lock(&state.0).running();
                            if !alive || (attempt > 1 && !server_ready(&state)) {
                                return;
                            }
                            PAGE_LOADED.store(false, Ordering::SeqCst);
                            if let Err(e) = win.navigate(url.clone()) {
                                eprintln!("[boot] navigate attempt {} error: {}", attempt, e);
                            }
                            /* 等待前端信标确认导航加载成功 */
                            let deadline = Instant::now() + Duration::from_secs(if attempt == 1 { 6 } else { 4 });
                            while Instant::now() < deadline {
                                if PAGE_LOADED.load(Ordering::SeqCst) { break; }
                                std::thread::sleep(Duration::from_millis(120));
                            }
                            if PAGE_LOADED.load(Ordering::SeqCst) {
                                break;
                            }
                            eprintln!("[boot] page load not confirmed (attempt {}), retrying", attempt);
                        }
                    }
                });
            }
            // 显式设置主窗口图标，确保任务栏全程使用 Aria logo 而非 Tauri 默认图标
            let icon_bytes = include_bytes!("../icons/icon.png");
            if let Ok(dyn_img) = image::load_from_memory(icon_bytes) {
                let rgba = dyn_img.to_rgba8();
                let (w, h) = rgba.dimensions();
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_icon(tauri::image::Image::new(rgba.as_raw(), w, h));
                    let _ = window.set_title("Aria");
                }
            }
            /* ★ Windows 真遮挡 & 全屏/无边框游戏检测线程（450ms 低开销轮询）：
               主窗被游戏/最大化窗口盖住或最小化时，通知前端进 TIER_HIDDEN 零 GPU 休眠。 */
            #[cfg(target_os = "windows")]
            {
                let app_handle = app.handle().clone();
                std::thread::spawn(move || {
                    loop {
                        std::thread::sleep(Duration::from_millis(450));
                        let Some(occ_state) = app_handle.try_state::<OcclusionMonitorState>() else {
                            break;
                        };
                        if !occ_state.running.load(Ordering::SeqCst) {
                            break;
                        }
                        // Reap a crashed parent and close its job even with no IPC traffic.
                        if let Some(state) = app_handle.try_state::<SidecarState>() {
                            lock(&state.0).running();
                        }
                        let Some(main_win) = app_handle.get_webview_window("main") else {
                            continue;
                        };
                        let hwnd = match main_win.hwnd() {
                            Ok(h) => h.0 as isize,
                            Err(_) => continue,
                        };
                        let (occ, fs_game, minimized) = probe_main_window_occlusion(hwnd);
                        let prev_occ = occ_state.last_occluded.swap(occ, Ordering::SeqCst);
                        let prev_fs = occ_state.last_fullscreen_game.swap(fs_game, Ordering::SeqCst);
                        let prev_min = occ_state.last_minimized.swap(minimized, Ordering::SeqCst);
                        if occ != prev_occ || fs_game != prev_fs || minimized != prev_min {
                            sync_game_overlay_visibility(&app_handle);
                            emit_window_occlusion(&app_handle, occ, fs_game, minimized);
                        }
                    }
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            /* 主窗口关闭时同步关闭所有桌面歌词/桌面小组件悬浮窗并退出壁纸模式，绝不留孤儿窗体 */
            if window.label() == "main" {
                match event {
                    tauri::WindowEvent::Destroyed => {
                        let app = window.app_handle();
                        shutdown(app);
                        let _ = close_wallpaper(app);
                        for lbl in OVERLAY_WINDOW_LABELS {
                            if let Some(sub) = app.get_webview_window(lbl) {
                                let _ = sub.close();
                            }
                        }
                        // An in-flight WebView build may finish after the label scan.
                        app.exit(0);
                    }
                    tauri::WindowEvent::Focused(true) => {
                        /* 切回 Aria 主窗口瞬间零延迟唤醒，不等下一轮 450ms 探针 */
                        let app = window.app_handle();
                        if let Some(occ_state) = app.try_state::<OcclusionMonitorState>() {
                            let was_occ = occ_state.last_occluded.swap(false, Ordering::SeqCst);
                            let was_fs = occ_state.last_fullscreen_game.swap(false, Ordering::SeqCst);
                            let was_min = occ_state.last_minimized.swap(false, Ordering::SeqCst);
                            if was_fs {
                                sync_game_overlay_visibility(app);
                            }
                            if was_occ || was_fs || was_min {
                                emit_window_occlusion(app, false, false, false);
                            }
                        }
                    }
                    _ => {}
                }
            }
        })
        .build(context);
    match app {
        Ok(app) => app.run(|app, event| {
            // ExitRequested can be cancelled. Exit also covers app.exit / tray quit.
            if let tauri::RunEvent::Exit = event {
                shutdown(app);
            }
        }),
        Err(err) => eprintln!("[boot] failed to build Tauri application: {err}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portable_and_dev_launch_preserve_native_paths() {
        let root = if cfg!(windows) {
            Path::new(r"D:\旧电脑\下载\歌词\歌词 播放器")
        } else {
            Path::new("/tmp/歌词 播放器")
        };
        let app = root.join("src-tauri/target/debug");
        let script = root.join("server.py");
        let cmd = server_command(&app, |p| p == script).expect("dev");
        assert_eq!(cmd.get_current_dir(), Some(root));
        assert_eq!(cmd.get_args().collect::<Vec<_>>(), [script.as_os_str()]);
        assert!(cmd
            .get_envs()
            .any(|(k, v)| k == "ARIA_NO_PORT_KILL" && v == Some("1".as_ref())));
        assert!(cmd
            .get_envs()
            .any(|(k, v)| k == "ARIA_PORT" && v == Some("8001".as_ref())));

        let portable = if cfg!(windows) {
            Path::new(r"D:\Aria Portable")
        } else {
            Path::new("/Aria Portable")
        };
        let cmd = server_command(portable, |_| true).expect("portable");
        assert_eq!(cmd.get_current_dir(), Some(portable));
        assert_eq!(cmd.get_program(), portable.join("server.exe").as_os_str());
        assert_eq!(cmd.get_args().count(), 0);
        assert!(server_command(&app, |_| false).is_err());
        assert!(server_command(Path::new(""), |_| true).is_err());
    }

    #[test]
    fn hotkey_acl_accepts_only_the_selected_localhost_origin() {
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let authority = context.runtime_authority_mut();
        hotkey_permissions(authority, 19191);
        for command in ["set_global_hotkeys_enabled", "get_global_hotkeys_status"] {
            let allowed = |url: &str| {
                let origin = tauri::ipc::Origin::Remote { url: url.parse().unwrap() };
                authority.resolve_access(command, "main", "main", &origin).is_some()
            };
            assert!(allowed("http://localhost:19191"));
            assert!(allowed("http://localhost:19191/index.html"));
            assert!(!allowed("http://localhost:19192"));
            assert!(!allowed("http://example.org:19191"));
        }
    }

    #[test]
    fn onedir_server_uses_portable_root_as_working_directory() {
        let root = std::env::temp_dir().join("Aria Portable");
        let exe = root.join("runtime").join("server").join("server.exe");
        let cmd = server_command(&root, |path| path == exe).expect("onedir");
        assert_eq!(cmd.get_program(), exe.as_os_str());
        assert_eq!(cmd.get_current_dir(), Some(root.as_path()));
        assert_eq!(cmd.get_args().count(), 0);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn forwarding_preserves_unicode_and_uses_json_byte_length() {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let path = Path::new(r"D:\外部 音频\test+.FLAC");
        let client = std::thread::spawn(move || desktop_input::forward(path, port));
        let (stream, _) = listener.accept().unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let mut reader = BufReader::new(stream);
        let mut lines = reader.by_ref().lines();
        assert_eq!(lines.next().unwrap().unwrap(), "POST /api/local-music/open-external HTTP/1.1");
        let mut size = None;
        for line in lines {
            let line = line.unwrap();
            if line.is_empty() {
                break;
            }
            if let Some(value) = line.strip_prefix("Content-Length: ") {
                size = Some(value.parse::<usize>().unwrap());
            }
        }
        let mut body = vec![0; size.unwrap()];
        reader.read_exact(&mut body).unwrap();
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&body).unwrap(), serde_json::json!({"path": path}));
        reader.get_mut().write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n").unwrap();
        client.join().unwrap().unwrap();
    }

    #[test]
    fn readiness_requires_complete_aria_response() {
        let response = "HTTP/1.0 200 OK\r\nServer: server_version\r\n\r\n{\"server_version\":\"3.1\",\"tauri_supported\":true,\"port\":8001}";
        assert!(version_ready(response.as_bytes()));
        for invalid in [
            "HTTP/1.1 2000 OK",
            "HTTP/1.1 404 Not Found",
            "HTTP/1.0 200 OK\r\n\r\n{}",
        ] {
            assert!(!version_ready(invalid.as_bytes()));
        }
        for i in 0..response.len() {
            assert!(!version_ready(&response.as_bytes()[..i]));
        }
        assert!(!version_ready(response.replace("8001", "8002").as_bytes()));
        assert!(!version_ready(response.replace("200", "500").as_bytes()));
        assert!(!version_ready(response.replace("true", "false").as_bytes()));
    }

    #[test]
    fn window_arguments_reject_invalid_geometry_and_labels() {
        for bad in [f64::NAN, f64::NEG_INFINITY, f64::INFINITY, f64::MAX] {
            assert!(validate_size(920.0, bad).is_err());
            assert!(validate_position(Some(bad), None).is_err());
        }
        assert!(validate_size(0.0, 96.0).is_err());
        assert!(validate_size(920.0, 96.0).is_ok());
        assert!(validate_position(Some(-1920.0), Some(0.0)).is_ok());
        assert!(widget_window_label("../main").is_err());
        assert!(widget_window_label("card&kind=island").is_err());
        assert_eq!(widget_window_label("card").as_deref(), Ok("widget_card"));
    }

    #[test]
    fn exit_is_terminal_even_after_explicit_stop() {
        let mut slot = ServerSlot::default();
        slot.stop(false);
        assert!(matches!(slot, ServerSlot::Stopped));
        slot.stop(true);
        slot.stop(false);
        assert!(!slot.running());
        assert!(!slot.start().expect("closed"));
    }

    #[cfg(windows)]
    #[test]
    fn job_tracks_only_its_child_and_closes_on_drop() -> io::Result<()> {
        // The same test binary acts as a bounded child. No Tauri runtime or server.
        const KEY: &str = "ARIA_JOB_TEST_PORT";
        let mut cmd = Command::new(std::env::current_exe()?);
        cmd.args([
            "--exact",
            "tests::job_tracks_only_its_child_and_closes_on_drop",
        ])
        .stdout(std::process::Stdio::null());
        if let Ok(port) = std::env::var(KEY) {
            let mut stream = TcpStream::connect(format!("127.0.0.1:{port}"))?;
            stream.set_read_timeout(Some(Duration::from_secs(6)))?;
            // Mimic server.py spawning Node after startup.
            let mut descendant = if std::env::var_os("ARIA_JOB_TEST_LEAF").is_none() {
                Some(cmd.env("ARIA_JOB_TEST_LEAF", "1").spawn()?)
            } else {
                None
            };
            let _ = stream.read(&mut [0]);
            if let Some(child) = &mut descendant {
                let _ = child.kill();
                let _ = child.wait();
            }
            return Ok(());
        }
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
        listener.set_nonblocking(true)?;
        cmd.env(KEY, listener.local_addr()?.port().to_string());
        let mut server = Server::spawn(&mut cmd)?;
        let deadline = Instant::now() + Duration::from_secs(4);
        let mut streams = Vec::new();
        while streams.len() < 2 {
            if let Ok((stream, _)) = listener.accept() {
                assert!(server.owns(&stream));
                assert!(!windows_job::Job::new()?
                    .owns_connection(stream.peer_addr()?.port(), stream.local_addr()?.port()));
                streams.push(stream);
            }
            assert!(
                server.child.try_wait()?.is_none(),
                "child exited before connect"
            );
            assert!(Instant::now() < deadline, "child did not connect");
            std::thread::sleep(Duration::from_millis(10));
        }
        drop(server.job.take());
        // Windows may use exit code 0 on job teardown. Both generations must
        // disconnect before their own socket timeouts, without child.kill().
        for mut stream in streams {
            stream.set_nonblocking(false)?;
            stream.set_read_timeout(Some(Duration::from_secs(2)))?;
            match stream.read(&mut [0]) {
                Ok(0) => {}
                Err(e) if e.kind() == io::ErrorKind::ConnectionReset => {}
                other => panic!("job failed to disconnect child: {other:?}"),
            }
        }
        let mut slot = ServerSlot::Running(server);
        let deadline = Instant::now() + Duration::from_secs(1);
        while slot.running() {
            assert!(Instant::now() < deadline, "job failed to terminate child");
            std::thread::sleep(Duration::from_millis(10));
        }
        assert!(matches!(slot, ServerSlot::Stopped));
        Ok(())
    }
}
