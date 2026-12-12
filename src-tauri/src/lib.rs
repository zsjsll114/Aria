use std::process::{Child, Command};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::net::{TcpListener, TcpStream};
use std::io::{Read, Write};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

/* 主服务运行端口：默认 8001；若 8001 已被第三方软件占用则自动顺延至 8002..=8099 首个空闲端口 */
static SERVER_PORT: AtomicU16 = AtomicU16::new(8001);

fn server_port() -> u16 {
    SERVER_PORT.load(Ordering::SeqCst)
}

fn is_port_free(port: u16) -> bool {
    if TcpStream::connect_timeout(
        &std::net::SocketAddr::from(([127, 0, 0, 1], port)),
        Duration::from_millis(120),
    )
    .is_ok()
    {
        return false;
    }
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn http_probe_contains(port: u16, path: &str, needle: &str, timeout: Duration) -> bool {
    let addr = format!("127.0.0.1:{}", port);
    if let Ok(mut stream) = TcpStream::connect(&addr) {
        let _ = stream.set_read_timeout(Some(timeout));
        let _ = stream.set_write_timeout(Some(timeout));
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
            path
        );
        if stream.write_all(req.as_bytes()).is_ok() {
            let mut buf = [0u8; 1024];
            if let Ok(n) = stream.read(&mut buf) {
                let text = String::from_utf8_lossy(&buf[..n]);
                return (text.starts_with("HTTP/1.1 200") || text.starts_with("HTTP/1.0 200"))
                    && text.contains(needle);
            }
        }
    }
    false
}

/// 解析本次启动应使用的主服务端口：优先 8001（空闲或已是 Aria 自身）；若被第三方软件占用则顺延空闲端口。
fn resolve_server_port() -> u16 {
    let preferred: u16 = std::env::var("ARIA_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .filter(|&p| p >= 1024)
        .unwrap_or(8001);
    if is_port_free(preferred) || http_probe_contains(preferred, "/api/version", "server_version", Duration::from_millis(500)) {
        SERVER_PORT.store(preferred, Ordering::SeqCst);
        return preferred;
    }
    for p in (preferred.saturating_add(1))..=preferred.saturating_add(99) {
        if is_port_free(p) {
            eprintln!("[sidecar] port {} is busy (non-Aria); switching to free port {}", preferred, p);
            SERVER_PORT.store(p, Ordering::SeqCst);
            return p;
        }
    }
    SERVER_PORT.store(preferred, Ordering::SeqCst);
    preferred
}

/* 原生音频引擎的 IPC 层（Phase 2b）。
   ★ 单独一个模块而不是塞进本文件：本文件是「Tauri 壳与 sidecar 生命周期」，
   音频是另一件事，混在一起会让本来就长的 run() 更难读。 */
mod native_audio;
use native_audio::NativeAudioState;

/* 轮询等待本地服务端口就绪（Python 冷启动可能需要数秒，
   此前 WebView 立即导航会命中"连接拒绝"错误页，表现为
   启动时只有一层透明边框、且需手动操作后才恢复） */
fn wait_for_port(host: &str, port: u16, timeout: Duration) -> bool {
    let addr = format!("{}:{}", host, port);
    let start = Instant::now();
    loop {
        if TcpStream::connect(&addr).is_ok() {
            return true;
        }
        if start.elapsed() >= timeout {
            return false;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

/* ★ TCP 可连 ≠ HTTP 可用：Python 监听后仍需数秒初始化（导入依赖、建路由），
   该阶段请求会挂起或直接失败。发一个极简 GET 验证状态码为 200。 */
fn http_probe_ok(port: u16, path: &str, timeout: Duration) -> bool {
    let addr = format!("127.0.0.1:{}", port);
    if let Ok(mut stream) = TcpStream::connect(&addr) {
        let _ = stream.set_read_timeout(Some(timeout));
        let _ = stream.set_write_timeout(Some(timeout));
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
            path
        );
        if stream.write_all(req.as_bytes()).is_ok() {
            let mut buf = [0u8; 128];
            if let Ok(n) = stream.read(&mut buf) {
                let head = String::from_utf8_lossy(&buf[..n]);
                return head.starts_with("HTTP/1.1 200")
                    || head.starts_with("HTTP/1.0 200");
            }
        }
    }
    false
}

fn wait_for_http(port: u16, path: &str, timeout: Duration) -> bool {
    let start = Instant::now();
    loop {
        if http_probe_ok(port, path, Duration::from_millis(1500)) {
            return true;
        }
        if start.elapsed() >= timeout {
            return false;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

/* ★ 前端就绪信标：index.html 内联脚本在页面加载完成时调用 page_loaded。
   Rust 端据此确认"页面真的加载成功"，避免把连接错误页当成加载完成。 */
static PAGE_LOADED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn page_loaded() {
    PAGE_LOADED.store(true, Ordering::SeqCst);
}

struct SidecarState {
    children: Mutex<Vec<Child>>,
    running: AtomicBool,
}

// 从可执行文件路径定位到工程根目录, 规避启动时 CWD 不在工程根导致相对路径失效
fn project_root() -> Option<std::path::PathBuf> {
    let exe = std::env::current_exe().ok()?;
    exe.parent()?
        .parent()?
        .parent()?
        .parent()
        .map(|p| p.to_path_buf())
}

// ★ 便携版（绿色版）仓库根：EXE 同级目录 == server.exe / runtime / web / _eval 所在目录
fn app_dir() -> std::path::PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()))
        .unwrap_or_default()
}

// 直接 spawn 后端(8001) 与识曲 node(18089), 各自独立进程, 避免 cmd && 串行阻塞
// ★ 绿色版：EXE 同级 server.exe（PyInstaller 产物）+ runtime/node.exe（便携 Node），零依赖 PATH
//   dev 环境：回退 PATH 里的 python/python3 与 node，保持开发体验
// ★ 所有子进程必须隐藏控制台（CREATE_NO_WINDOW）：主窗口是透明无边框窗，
//   若子 spawn 的 console 程序（node.exe）冒出新黑框会破坏整体观感。
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

fn hide_console(cmd: &mut Command) -> &mut Command {
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    cmd
}
fn spawn_sidecars() -> (Option<Child>, Option<Child>) {
    let app = app_dir();
    let port = resolve_server_port();
    let port_str = port.to_string();

    /* ★ 2026-11-30 关键修复（绿色版浅目录打不开报错 8001 超时）：
       便携版必须优先检查同级 server.exe，绝对不能先调 project_root()（要向上跳 4 级目录）；
       否则用户解压到 D:\AriaPortable\ 或 C:\AriaPortable\ 时 project_root() 返回 None，
       直接提前 return (None, None)，导致 server.exe 根本没启动、45 秒后误报 8001 端口被占用！ */
    let bundled_server = app.join("server.exe");
    let py_cmd = if bundled_server.is_file() {
        hide_console(Command::new(&bundled_server).current_dir(&app).env("ARIA_PORT", &port_str)).spawn()
    } else {
        let root = match project_root() {
            Some(r) => r,
            None => {
                eprintln!("[sidecar] server.exe not found in {:?} and cannot resolve dev project root", app);
                return (None, None);
            }
        };
        #[cfg(target_os = "windows")]
        let p = hide_console(Command::new("python").current_dir(&root).env("ARIA_PORT", &port_str).arg("server.py")).spawn();
        #[cfg(not(target_os = "windows"))]
        let p = Command::new("python3").current_dir(&root).env("ARIA_PORT", &port_str).arg("server.py").spawn();
        p
    };

    match py_cmd {
        Ok(c) => (Some(c), None),
        Err(e) => {
            eprintln!("[sidecar] server spawn failed: {e}");
            (None, None)
        }
    }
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

fn start_sidecar(state: &tauri::State<'_, SidecarState>) -> bool {
    let mut children = state.children.lock().unwrap();
    if state.running.load(Ordering::SeqCst) && !children.is_empty() {
        return true;
    }
    let (py, node) = spawn_sidecars();
    if let Some(c) = py {
        children.push(c);
    }
    if let Some(c) = node {
        children.push(c);
    }
    let ok = !children.is_empty();
    state.running.store(ok, Ordering::SeqCst);
    children.len() > 0
}

#[tauri::command]
fn sidecar_status(state: tauri::State<'_, SidecarState>) -> bool {
    state.running.load(Ordering::SeqCst)
}

#[tauri::command]
fn sidecar_start(state: tauri::State<'_, SidecarState>) -> bool {
    start_sidecar(&state)
}

// ★ 进程树清理：关窗后 server.exe / node 副进程必须回收，否则端口残留
//   （历史缺陷：只能靠 StopAria.bat 手动清）。Windows 用 taskkill /T 连子进程树
//   一起杀 —— server 派生的 vendor node(3100/3200/3201) 也在其树内，一并回收。
fn kill_tree(child: &mut Child) {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("taskkill");
        hide_console(&mut cmd)
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .status()
            .ok();
    }
    let _ = child.kill();
    let _ = child.wait();
}

// ★ 关窗前通知 8001 优雅退出（触发 server.py → selfhost_service.shutdown_all
//   清理自建 vendor），随后由 kill_tree 强杀进程树兜底。非阻塞，忽略结果。
fn request_shutdown(port: u16) {
    std::thread::spawn(move || {
        if let Ok(mut s) = TcpStream::connect(("127.0.0.1", port)) {
            let _ = s.set_read_timeout(Some(Duration::from_millis(1200)));
            let _ = s.set_write_timeout(Some(Duration::from_millis(1200)));
            let _ = s.write_all(
                b"GET /api/shutdown HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
            );
        }
    });
}

#[tauri::command]
fn sidecar_stop(state: tauri::State<'_, SidecarState>) -> bool {
    let mut children = state.children.lock().unwrap();
    for c in children.iter_mut() {
        kill_tree(c);
    }
    children.clear();
    state.running.store(false, Ordering::SeqCst);
    true
}

/* ================= 桌面歌词窗口控制（2026-11-29 改为懒创建 + 关闭即销毁，省 55MB 常驻内存） ================= */

#[tauri::command]
async fn desktop_lyrics_show(
    app: tauri::AppHandle,
    show: bool,
    x: Option<f64>,
    y: Option<f64>,
) -> Result<(), String> {
    if show {
        let win = if let Some(existing) = app.get_webview_window("desktop_lyrics") {
            existing
        } else {
            /* ★ 必须用 localhost 而不是 127.0.0.1：见 AGENTS.md Origin 白名单约束
               ★ 必须 async fn：Tauri v2 在 Windows 上若在同步命令（主 UI 线程）里
                 WebviewWindowBuilder::build() 会阻塞 Win32 消息泵导致 WebView2 死锁/无法显示。 */
            let lyrics_url = format!("http://localhost:{}/lyrics.html", server_port());
            let url = tauri::Url::parse(&lyrics_url)
                .map_err(|e| e.to_string())?;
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
            let w = builder.build().map_err(|e| e.to_string())?;
            #[cfg(target_os = "windows")]
            apply_transparent_overlay_frame_fix(&w);
            w
        };
        if let (Some(px), Some(py)) = (x, y) {
            if px > -8000.0 && py > -8000.0 {
                use tauri::LogicalPosition;
                let _ = win.set_position(LogicalPosition::new(px, py));
            }
        }
        if let Ok(cur) = win.url() {
            if cur.path() != "/lyrics.html" {
                let lyrics_url = format!("http://localhost:{}/lyrics.html", server_port());
                if let Ok(u) = tauri::Url::parse(&lyrics_url) {
                    let _ = win.navigate(u);
                }
            }
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_always_on_top(true);
    } else if let Some(win) = app.get_webview_window("desktop_lyrics") {
        /* 关掉桌面歌词时直接销毁 WebView 窗口，立即释放整条 ~55MB WebView2 渲染进程 */
        let _ = win.close();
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
    let target_url = format!("http://localhost:{}/widget.html?kind={}", server_port(), kind);
    let parsed_url = tauri::Url::parse(&target_url).map_err(|e| e.to_string())?;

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

    let win = if let Some(existing) = app.get_webview_window(&label) {
        existing
    } else {
        /* ★ 必须在 async fn 中调用 WebviewWindowBuilder::build()，避免阻塞 Windows WebView2 主线程导致小组件无法显示 */
        let builder = tauri::WebviewWindowBuilder::new(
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
        let built = builder.build().map_err(|e| e.to_string())?;
        #[cfg(target_os = "windows")]
        apply_transparent_overlay_frame_fix(&built);
        built
    };

    use tauri::LogicalPosition;
    let _ = win.set_position(LogicalPosition::new(pos_x, pos_y));
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_always_on_top(on_top);
    Ok(())
}

#[tauri::command]
fn desktop_widget_close(app: tauri::AppHandle, kind: String) -> Result<(), String> {
    let label = widget_window_label(&kind)?;
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.close();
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
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    win.set_size(LogicalSize::new(w.max(180.0), h.max(48.0)))
        .map_err(|e| e.to_string())?;
    if let Some(xl) = x {
        let scale = win.scale_factor().unwrap_or(1.0).max(1.0);
        let x_phys = (xl * scale).round() as i32;
        let _ = win.set_position(PhysicalPosition::new(x_phys, pos.y));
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
fn set_wallpaper_mode_impl(app: &tauri::AppHandle, enable: bool) -> Result<bool, String> {
    /* ★ 2026-12-05 重构：
       不再劫持 main 主窗口塞进 WorkerW（解决「切换壁纸后主窗口消失不保留」），
       改为独立的 `desktop_wallpaper` WebView 窗口加载全铺 `wallpaper.html` 挂载到 WorkerW；
       退出时直接关闭 `desktop_wallpaper` 并重绘 WorkerW，主窗口全程 100% 完好保留。 */
    let state = app.state::<WallpaperState>();
    let mut guard = state.active.lock().unwrap();

    if !enable {
        let saved = guard.take();
        drop(guard);
        if let Some(wp_win) = app.get_webview_window("desktop_wallpaper") {
            let _ = wp_win.close();
        }
        if let Some(info) = saved {
            redraw_workerw(info.workerw);
        }
        broadcast_wallpaper_state(app, false);
        return Ok(false);
    }

    if let Some(existing) = app.get_webview_window("desktop_wallpaper") {
        if let Some(info) = *guard {
            let _ = attach_wallpaper_window_to_workerw(app, &existing, info.workerw);
        }
        drop(guard);
        broadcast_wallpaper_state(app, true);
        return Ok(true);
    }

    let workerw = find_desktop_workerw()?;
    *guard = Some(WallpaperSavedInfo { workerw });
    drop(guard);
    Ok(true)
}

#[cfg(not(target_os = "windows"))]
fn set_wallpaper_mode_impl(_app: &tauri::AppHandle, _enable: bool) -> Result<bool, String> {
    Err("动态壁纸模式仅支持 Windows 桌面版".into())
}

#[tauri::command]
async fn desktop_wallpaper_toggle(app: tauri::AppHandle, enable: bool) -> Result<bool, String> {
    if !enable {
        return set_wallpaper_mode_impl(&app, false);
    }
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
            let wp_url = format!("http://localhost:{}/index.html?wallpaper=1", server_port());
            let url = tauri::Url::parse(&wp_url)
                .map_err(|e| e.to_string())?;
            let builder = tauri::WebviewWindowBuilder::new(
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
            builder.build().map_err(|e| e.to_string())?
        };
        attach_wallpaper_window_to_workerw(&app, &wp_win, workerw)?;
        {
            let state = app.state::<WallpaperState>();
            let mut guard = state.active.lock().unwrap();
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
            .map(|s| s.active.lock().unwrap().is_some())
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

fn sync_game_overlay_visibility(app: &tauri::AppHandle, state: &OcclusionMonitorState, hide: bool) {
    if hide && state.auto_hide_overlays_in_game.load(Ordering::SeqCst) {
        let mut hidden = state.hidden_overlays.lock().unwrap();
        for lbl in OVERLAY_WINDOW_LABELS {
            if let Some(w) = app.get_webview_window(lbl) {
                if w.is_visible().unwrap_or(false) && !hidden.iter().any(|s| s == lbl) {
                    let _ = w.hide();
                    hidden.push(lbl.to_string());
                }
            }
        }
    } else {
        let to_restore: Vec<String> = {
            let mut hidden = state.hidden_overlays.lock().unwrap();
            std::mem::take(&mut *hidden)
        };
        for lbl in to_restore {
            if let Some(w) = app.get_webview_window(&lbl) {
                let _ = w.show();
            }
        }
    }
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
    let fs_now = state.last_fullscreen_game.load(Ordering::SeqCst);
    sync_game_overlay_visibility(&app, &state, enabled && fs_now);
    enabled
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    /* ★ WebView2 启动前自动自愈麦克风误拒记录：避免用户误点「拒绝」后因无地址栏图标而永久变砖 */
    let _ = heal_webview_mic_denial();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .manage(SidecarState {
            children: Mutex::new(Vec::new()),
            running: AtomicBool::new(false),
        })
        .manage(NativeAudioState::new())
        .manage(WallpaperState::default())
        .manage(OcclusionMonitorState::default())
        .invoke_handler(tauri::generate_handler![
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
            // 启动时确定性拉起 Python(8001) 核心服务（shazam 18089 改为按需拉起，省 20MB 内存）
            let state = app.state::<SidecarState>();
            if !start_sidecar(&state) {
                eprintln!("[sidecar] auto-start failed; frontend may retry via sidecar_start");
            }
            /* ★ Microsoft Store 式全窗启动屏：
               - `main` 主窗口以原尺寸（1200×800）visible:true 启动，直接加载 dist-stub/splash.html；
               - 启动瞬间即从磁盘读取 cache/splash_theme.json（或 mods_state.json）注入外观模组启动屏样式，
                 解决 tauri://localhost 与 http://localhost:8001 不同源导致启动屏不跟随外观模组的问题；
               - 后台线程等 Python(8001) TCP/HTTP 就绪后，原地导航 `main` 到 http://localhost:8001/index.html。 */
            if let Some(window) = app.get_webview_window("main") {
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
                    let ready = wait_for_port("127.0.0.1", port, Duration::from_secs(45));
                    if !ready {
                        eprintln!("[sidecar] server not ready within timeout on port {}", port);
                        let notice_js = format!(
                            "if(window.__setSplashNotice){{window.__setSplashNotice('本地服务启动超时，请确认 {} 端口未被防火墙拦截','Local service timed out (port {})');}}",
                            port, port
                        );
                        let _ = win.eval(&notice_js);
                        return;
                    }
                    /* TCP 就绪后再等 HTTP 200（Python listen 后仍在初始化） */
                    if !wait_for_http(port, "/index.html", Duration::from_secs(30)) {
                        eprintln!("[sidecar] http probe failed within timeout on port {}", port);
                    }
                    /* ★ 同 lyrics.html：窗口必须走 localhost —— AI 反代 Worker 的来源
                       白名单只放行 localhost，用 127.0.0.1 会 403。 */
                    let main_url = format!("http://localhost:{}/index.html", port);
                    if let Ok(url) = tauri::Url::parse(&main_url) {
                        for attempt in 1..=3 {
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
                            sync_game_overlay_visibility(&app_handle, &occ_state, fs_game);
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
                    tauri::WindowEvent::CloseRequested { .. } => {
                        let app = window.app_handle();
                        if let Some(occ_state) = app.try_state::<OcclusionMonitorState>() {
                            occ_state.running.store(false, Ordering::SeqCst);
                        }
                        let _ = set_wallpaper_mode_impl(app, false);
                        for lbl in OVERLAY_WINDOW_LABELS {
                            if let Some(sub) = app.get_webview_window(lbl) {
                                let _ = sub.close();
                            }
                        }
                    }
                    tauri::WindowEvent::Focused(true) => {
                        /* 切回 Aria 主窗口瞬间零延迟唤醒，不等下一轮 450ms 探针 */
                        let app = window.app_handle();
                        if let Some(occ_state) = app.try_state::<OcclusionMonitorState>() {
                            let was_occ = occ_state.last_occluded.swap(false, Ordering::SeqCst);
                            let was_fs = occ_state.last_fullscreen_game.swap(false, Ordering::SeqCst);
                            let was_min = occ_state.last_minimized.swap(false, Ordering::SeqCst);
                            if was_fs {
                                sync_game_overlay_visibility(app, &occ_state, false);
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
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            /* ★ 进程回收：关窗/退出时先通知 8001 优雅清理（vendor/shazam 副进程），
               随即 taskkill 强杀 sidecar 进程树兜底 —— 修「关窗即退出但 node
               副进程全部残留、只能手动 StopAria.bat 清理」的历史硬缺陷。 */
            if let tauri::RunEvent::ExitRequested { .. } = event {
                if let Some(occ_state) = app.try_state::<OcclusionMonitorState>() {
                    occ_state.running.store(false, Ordering::SeqCst);
                }
                let _ = set_wallpaper_mode_impl(app, false);
                request_shutdown(server_port());
                std::thread::sleep(Duration::from_millis(350));
                if let Some(state) = app.try_state::<SidecarState>() {
                    let mut children = state.children.lock().unwrap();
                    for c in children.iter_mut() {
                        kill_tree(c);
                    }
                    children.clear();
                    state.running.store(false, Ordering::SeqCst);
                }
            }
        });
}
