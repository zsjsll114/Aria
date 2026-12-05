use std::process::{Child, Command};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::net::TcpStream;
use std::io::{Read, Write};
use std::time::{Duration, Instant};
use tauri::Manager;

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

    /* ★ 2026-11-30 关键修复（绿色版浅目录打不开报错 8001 超时）：
       便携版必须优先检查同级 server.exe，绝对不能先调 project_root()（要向上跳 4 级目录）；
       否则用户解压到 D:\AriaPortable\ 或 C:\AriaPortable\ 时 project_root() 返回 None，
       直接提前 return (None, None)，导致 server.exe 根本没启动、45 秒后误报 8001 端口被占用！ */
    let bundled_server = app.join("server.exe");
    let py_cmd = if bundled_server.is_file() {
        hide_console(Command::new(&bundled_server).current_dir(&app)).spawn()
    } else {
        let root = match project_root() {
            Some(r) => r,
            None => {
                eprintln!("[sidecar] server.exe not found in {:?} and cannot resolve dev project root", app);
                return (None, None);
            }
        };
        #[cfg(target_os = "windows")]
        let p = hide_console(Command::new("python").current_dir(&root).arg("server.py")).spawn();
        #[cfg(not(target_os = "windows"))]
        let p = Command::new("python3").current_dir(&root).arg("server.py").spawn();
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
            let url = tauri::Url::parse("http://localhost:8001/lyrics.html")
                .map_err(|e| e.to_string())?;
            let builder = tauri::WebviewWindowBuilder::new(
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
            let w = builder.build().map_err(|e| e.to_string())?;
            #[cfg(target_os = "windows")]
            apply_windows_frame_fix(&w);
            w
        };
        if let (Some(x), Some(y)) = (x, y) {
            if x > -1000.0 && y > -1000.0 {
                use tauri::LogicalPosition;
                let _ = win.set_position(LogicalPosition::new(x, y));
            }
        }
        if let Ok(cur) = win.url() {
            if cur.path() != "/lyrics.html" {
                if let Ok(u) = tauri::Url::parse("http://localhost:8001/lyrics.html") {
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
    let target_url = format!("http://localhost:8001/widget.html?kind={}", kind);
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
        apply_windows_frame_fix(&built);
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
    /* 若处于动态壁纸模式且已无其他可用悬浮小组件，自动退出壁纸还原主窗口，杜绝无法撤回 */
    let still_open = ["widget_island", "widget_vinyl", "widget_card", "widget_spectrum"]
        .iter()
        .any(|l| *l != label && app.get_webview_window(l).is_some());
    if !still_open && desktop_wallpaper_status(app.clone()) {
        let _ = set_wallpaper_mode_impl(&app, false);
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
struct WallpaperSavedRect {
    left: i32,
    top: i32,
    width: i32,
    height: i32,
    style: isize,
    ex_style: isize,
    workerw: isize,
}

#[derive(Default)]
struct WallpaperState {
    saved: Mutex<Option<WallpaperSavedRect>>,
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
fn set_wallpaper_mode_impl(app: &tauri::AppHandle, enable: bool) -> Result<bool, String> {
    #[repr(C)]
    #[derive(Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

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
        fn SetParent(hwnd_child: isize, hwnd_new_parent: isize) -> isize;
        fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, n_index: i32, dw_new_long: isize) -> isize;
        fn GetWindowRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
        fn SetWindowPos(
            hwnd: isize,
            hwnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
        fn ShowWindow(hwnd: isize, n_cmd_show: i32) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn InvalidateRect(hwnd: isize, lp_rect: *const Rect, b_erase: i32) -> i32;
        fn UpdateWindow(hwnd: isize) -> i32;
        fn RedrawWindow(hwnd: isize, lprc_update: *const Rect, hrgn_update: isize, flags: u32) -> i32;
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

    let state = app.state::<WallpaperState>();
    let mut guard = state.saved.lock().unwrap();
    let main_win = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;
    let hwnd = main_win.hwnd().map_err(|e| e.to_string())?.0 as isize;

    const GWL_STYLE: i32 = -16;
    const GWL_EXSTYLE: i32 = -20;
    const WS_CHILD: isize = 0x4000_0000;
    const WS_POPUP: isize = 0x8000_0000_u32 as isize;
    const WS_CAPTION: isize = 0x00C0_0000;
    const WS_THICKFRAME: isize = 0x0004_0000;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;
    const SWP_SHOWWINDOW: u32 = 0x0040;
    const SW_SHOW: i32 = 5;
    const RDW_INVALIDATE: u32 = 0x0001;
    const RDW_ERASE: u32 = 0x0004;
    const RDW_ALLCHILDREN: u32 = 0x0080;
    const RDW_UPDATENOW: u32 = 0x0100;

    if enable {
        if guard.is_some() {
            drop(guard);
            broadcast_wallpaper_state(app, true);
            return Ok(true);
        }
        let progman_cls: Vec<u16> = "Progman\0".encode_utf16().collect();
        let progman = unsafe { FindWindowW(progman_cls.as_ptr(), std::ptr::null()) };
        if progman == 0 {
            return Err("未找到 Windows 桌面 Progman 窗口".into());
        }
        let mut msg_res: usize = 0;
        unsafe {
            let _ = SendMessageTimeoutW(progman, 0x052C, 0xD, 0x1, 0x0000, 1000, &mut msg_res);
        }
        let mut workerw: isize = 0;
        unsafe {
            let _ = EnumWindows(enum_find_workerw, &mut workerw as *mut isize as isize);
            if workerw == 0 {
                let worker_cls: Vec<u16> = "WorkerW\0".encode_utf16().collect();
                workerw = FindWindowExW(progman, 0, worker_cls.as_ptr(), std::ptr::null());
            }
        }
        if workerw == 0 {
            return Err("未找到桌面背景层 WorkerW（请确认系统未禁用桌面壁纸）".into());
        }
        let mut rect = Rect::default();
        let saved_style = unsafe { GetWindowLongPtrW(hwnd, GWL_STYLE) };
        let saved_ex_style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) };
        unsafe {
            let _ = GetWindowRect(hwnd, &mut rect);
        }
        let screen_w = unsafe { GetSystemMetrics(0) }.max(800);
        let screen_h = unsafe { GetSystemMetrics(1) }.max(600);
        let _ = main_win.unminimize();
        unsafe {
            let child_style = (saved_style & !(WS_POPUP | WS_CAPTION | WS_THICKFRAME)) | WS_CHILD;
            let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, child_style);
            let _ = SetParent(hwnd, workerw);
            let _ = SetWindowPos(
                hwnd,
                0,
                0,
                0,
                screen_w,
                screen_h,
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
            );
        }
        *guard = Some(WallpaperSavedRect {
            left: rect.left,
            top: rect.top,
            width: (rect.right - rect.left).max(960),
            height: (rect.bottom - rect.top).max(640),
            style: saved_style,
            ex_style: saved_ex_style,
            workerw,
        });
        drop(guard);
        broadcast_wallpaper_state(app, true);
        Ok(true)
    } else {
        let Some(saved) = guard.take() else {
            drop(guard);
            broadcast_wallpaper_state(app, false);
            return Ok(false);
        };
        unsafe {
            let _ = SetParent(hwnd, 0);
            let restored_style = (saved.style & !WS_CHILD) | (saved.style & WS_POPUP);
            let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, restored_style);
            let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, saved.ex_style);
            let _ = SetWindowPos(
                hwnd,
                0,
                saved.left,
                saved.top,
                saved.width,
                saved.height,
                SWP_SHOWWINDOW | SWP_FRAMECHANGED,
            );
            let _ = ShowWindow(hwnd, SW_SHOW);
            let _ = SetForegroundWindow(hwnd);
            let _ = InvalidateRect(saved.workerw, std::ptr::null(), 1);
            let _ = UpdateWindow(saved.workerw);
            let _ = RedrawWindow(
                saved.workerw,
                std::ptr::null(),
                0,
                RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW,
            );
        }
        let _ = main_win.unminimize();
        let _ = main_win.show();
        let _ = main_win.set_focus();
        drop(guard);
        broadcast_wallpaper_state(app, false);
        Ok(false)
    }
}

#[cfg(not(target_os = "windows"))]
fn set_wallpaper_mode_impl(_app: &tauri::AppHandle, _enable: bool) -> Result<bool, String> {
    Err("动态壁纸模式仅支持 Windows 桌面版".into())
}

#[tauri::command]
fn desktop_wallpaper_toggle(app: tauri::AppHandle, enable: bool) -> Result<bool, String> {
    set_wallpaper_mode_impl(&app, enable)
}

#[tauri::command]
fn desktop_wallpaper_status(app: tauri::AppHandle) -> bool {
    app.try_state::<WallpaperState>()
        .map(|s| s.saved.lock().unwrap().is_some())
        .unwrap_or(false)
}

#[tauri::command]
fn desktop_widget_focus_main(app: tauri::AppHandle) -> Result<(), String> {
    let _ = set_wallpaper_mode_impl(&app, false);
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
                    if k.contains("localhost:8001") || k.contains("127.0.0.1:8001") {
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
    /* OS 原生拖拽：由 DWM 以 60fps+ 合成，彻底杜绝 IPC 抖动/闪烁/跟手差 */
    win.start_dragging()
        .map_err(|e| e.to_string())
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
        .invoke_handler(tauri::generate_handler![
            sidecar_status,
            sidecar_start,
            sidecar_stop,
            page_loaded,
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
                    let ready = wait_for_port("127.0.0.1", 8001, Duration::from_secs(45));
                    if !ready {
                        eprintln!("[sidecar] server not ready within timeout");
                        let _ = win.eval(
                            "if(window.__setSplashNotice){window.__setSplashNotice('本地服务启动超时，请确认 8001 端口未被占用','Local service timed out (port 8001)');}"
                        );
                        return;
                    }
                    /* TCP 就绪后再等 HTTP 200（Python listen 后仍在初始化） */
                    if !wait_for_http(8001, "/index.html", Duration::from_secs(30)) {
                        eprintln!("[sidecar] http probe failed within timeout");
                    }
                    /* ★ 同 lyrics.html：窗口必须走 localhost —— AI 反代 Worker 的来源
                       白名单只放行 http://localhost:8001，用 127.0.0.1 会 403。 */
                    if let Ok(url) = tauri::Url::parse("http://localhost:8001/index.html") {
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
            Ok(())
        })
        .on_window_event(|window, event| {
            /* 主窗口关闭时同步关闭所有桌面歌词/桌面小组件悬浮窗并退出壁纸模式，绝不留孤儿窗体 */
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    let app = window.app_handle();
                    let _ = set_wallpaper_mode_impl(app, false);
                    for lbl in [
                        "desktop_lyrics",
                        "widget_island",
                        "widget_vinyl",
                        "widget_card",
                        "widget_spectrum",
                    ] {
                        if let Some(sub) = app.get_webview_window(lbl) {
                            let _ = sub.close();
                        }
                    }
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
                let _ = set_wallpaper_mode_impl(app, false);
                request_shutdown(8001);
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
