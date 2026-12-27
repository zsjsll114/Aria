//! 原生音频引擎的 Tauri IPC 层（原生输出线 Phase 2b）。
//!
//! 职责边界很窄：**只做「IPC 契约」与「字符串 ↔ 引擎类型」的翻译**。
//! 所有音频逻辑都在 `aria-audio` crate 里，这里一行 DSP 都不写。
//! 这样引擎能继续用 `audio-probe` 脱离 WebView2 单独验证，而 IPC 层可以
//! 整个删掉换成别的宿主（CLI/测试）而不影响引擎。
//!
//! ## 时钟契约（前端 nativeDeck 必须遵守，否则逐字歌词会抖）
//!
//! 引擎以 20Hz 推送 `position_sec`；前端 rAF 每帧用 `performance.now()`
//! 线性插值、每次收到新推送就重锚定。**绝不要逐帧 invoke** ——
//! Tauri IPC 是 JSON over 消息循环，60fps 调用会把主线程压满。
//!
//! ## 为什么 load 是"发完就返回"
//!
//! 在线曲目的加载包含一次 HTTP 拉全曲（可能数秒）。做成 await 会让这条 IPC
//! 挂住几秒，而前端在等待期间既拿不到进度也发不出取消。所以 `native_audio_load`
//! 只把命令投进引擎就返回，加载结果由前端**本来就在做**的 20Hz snapshot 轮询
//! 发现（`track` 由 None 变 Some = loadedmetadata，`last_error` 出现 = error）。

use std::sync::Mutex;

use aria_audio::engine::{MAX_RATE, MIN_RATE};
use aria_audio::{
    check_exclusive_usable, list_output_devices, AudioEngine, AudioSourceSpec, EqSettings,
    OutputConfig, OutputMode, OutputSampleFormat, SpatialSettings,
    EQ_BAND_COUNT, EQ_MAX_GAIN_DB, IR_DEFAULT, IR_ORDER, SPATIAL_DEFAULT, SPATIAL_LEVELS,
    STAGE_DEFAULT, STAGE_LEVELS,
};
use serde::{Deserialize, Serialize};
use tauri::State;

/// 引擎句柄。**懒创建**：构造本身不碰硬件（见 engine.rs 的单测），
/// 但没必要在用户从没用过原生输出时白起一条控制线程。
#[derive(Default)]
pub struct NativeAudioState {
    engine: Mutex<EngineSlot>,
}

#[derive(Default)]
enum EngineSlot {
    #[default]
    Idle,
    Ready(AudioEngine),
    Closed,
}

impl NativeAudioState {
    pub fn new() -> Self {
        Self::default()
    }

    fn slot(&self) -> std::sync::MutexGuard<'_, EngineSlot> {
        // 只发布完整的句柄，创建中断时仍为 Idle。
        self.engine.lock().unwrap_or_else(|err| err.into_inner())
    }

    pub fn shutdown(&self) {
        let slot = std::mem::replace(&mut *self.slot(), EngineSlot::Closed);
        // 取消下载并等待控制线程退出时不能持有 IPC 锁。
        if let EngineSlot::Ready(engine) = slot {
            engine.shutdown();
        }
    }
}

fn engine_of(state: &NativeAudioState) -> Result<AudioEngine, String> {
    let mut slot = state.slot();
    match &*slot {
        EngineSlot::Closed => Err("native_audio: shutting down".into()),
        EngineSlot::Ready(engine) => Ok(engine.clone()),
        EngineSlot::Idle => {
            let engine =
                AudioEngine::new().map_err(|e| format!("native_audio: init failed: {e}"))?;
            *slot = EngineSlot::Ready(engine.clone());
            Ok(engine)
        }
    }
}

/* ============================ DTO ============================ */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusDto {
    /// 引擎能不能用。注意：**这只表示"原生引擎这条链路存在"**，
    /// 不代表独占能用——那要 `native_audio_check_exclusive` 实地试。
    pub available: bool,
    pub mode: String,
    pub sample_format: String,
    pub reason: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDto {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatDto {
    pub sample_rate: u32,
    pub channels: usize,
    /// "f32" / "s24" / "s16"
    pub format: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDto {
    pub playing: bool,
    pub ended: bool,
    pub position_sec: f64,
    pub duration_sec: Option<f64>,
    pub sample_rate: u32,
    /// 当前播放速率（1.0 = 原速）。前端显示 + 诊断用。
    pub rate: f64,
    pub volume: f32,
    pub buffered_frames: usize,
    pub underruns: u64,
    pub decoding: bool,
    /// Some = 已加载到元数据（前端据此合成 loadedmetadata / durationchange）
    pub has_track: bool,
    pub track_name: Option<String>,
    pub output_mode: String,
    pub sample_format: String,
    pub last_error: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqDto {
    pub enabled: bool,
    /// 用 f64 而非 f32：引擎侧 `EqSettings::gains_db` 是 `[f64; 10]`，
    /// 且 JSON 数字本身就是双精度——中间夹一层 f32 只会白丢精度，
    /// 还会在赋值处多出一次显式转换（曾经就是这里报的 E0308）。
    pub gains_db: Vec<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputDto {
    /// None / 空串 = 系统默认设备
    pub device_id: Option<String>,
    /// true = 独占
    pub exclusive: bool,
}

/// 空间处理设置（空间音频 HRTF + 虚拟声场）。
/// ★ 档位用**字符串**而不是索引：索引是引擎内部表示，把它暴露到 IPC
///   就等于把「表顺序」变成跨语言契约——将来在表中间插一档会静默错位。
///   字符串进引擎后由 `index_of` 翻译，未知值回落缺省档（不报错）。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpatialDto {
    /// 空间音频（HRTF 卷积）总开关
    pub spatial_enabled: bool,
    /// "light" | "medium" | "strong"
    pub spatial_level: String,
    /// IR 预设 "near" | "hall" | "wide"
    pub ir: String,
    /// 虚拟声场总开关
    pub stage_enabled: bool,
    /// "light" | "medium"
    pub stage_level: String,
}

/// 档位名 → 表内索引。未知名字回落到 `default_name`，再不行才回 0。
/// 不报错：音频路径不该因为一个脏档位名而把功能整体打回去。
fn index_of(list: &[&str], name: &str, default_name: &str) -> u8 {
    list.iter()
        .position(|n| *n == name)
        .or_else(|| list.iter().position(|n| *n == default_name))
        .unwrap_or(0) as u8
}

/* ============================ 命令 ============================ */

#[tauri::command]
pub fn native_audio_status(state: State<'_, NativeAudioState>) -> StatusDto {
    match engine_of(&state) {
        Ok(e) => {
            let s = e.snapshot();
            StatusDto {
                available: true,
                mode: s.output_mode.label().to_string(),
                sample_format: s.sample_format.label().to_string(),
                reason: None,
            }
        }
        Err(reason) => StatusDto {
            available: false,
            mode: OutputMode::Shared.label().to_string(),
            sample_format: OutputSampleFormat::F32.label().to_string(),
            reason: Some(reason),
        },
    }
}

#[tauri::command]
pub async fn native_audio_devices() -> Result<Vec<DeviceDto>, String> {
    tauri::async_runtime::spawn_blocking(list_output_devices)
        .await
        .map_err(|e| format!("native_audio: device enumeration failed: {e}"))?
        .map(|list| {
            list.into_iter()
                .map(|d| DeviceDto {
                    id: d.id,
                    name: d.name,
                    is_default: d.is_default,
                })
                .collect()
        })
        .map_err(|e| e.to_string())
}

/// 独占可用的**端到端**检查（真的开一次、启动、确认端点消费）。
///
/// 这是设置面板在放行"独占"开关之前必须问的一道问题：本机实测存在
/// "驱动说支持、Initialize 成功、却永不出声"的组合，只看格式协商会给错结论。
/// 会短暂独占设备，因此是显式的用户动作（点开关）才调用。
///
/// 阻塞长达约 600ms（等端点消费的预算），所以走 spawn_blocking，
/// 不能堵住 Tauri 的消息循环——那会让整个界面卡住。
#[tauri::command]
pub async fn native_audio_check_exclusive(
    device_id: Option<String>,
    sample_rate: u32,
) -> Result<FormatDto, String> {
    if sample_rate > 768_000 {
        return Err("native_audio: sampleRate exceeds 768000 Hz".into());
    }
    let rate = if sample_rate == 0 {
        44_100
    } else {
        sample_rate
    };
    let handle = tauri::async_runtime::spawn_blocking(move || {
        check_exclusive_usable(device_id.as_deref(), rate, 2)
    });
    match handle.await {
        Ok(Ok(info)) => Ok(FormatDto {
            sample_rate: info.sample_rate,
            channels: info.channels,
            format: info.format.label().to_string(),
        }),
        Ok(Err(reason)) => Err(reason),
        Err(e) => Err(format!("exclusive probe task failed: {}", e)),
    }
}

/// 把前端给的 `src` 翻译成引擎的来源描述。
///
/// 前端拿到的 `src` 有四种形态，全部在这里收口（**不要在 JS 侧再判一次**，
/// 两份判断迟早会分叉）：
///   1. `/api/audio/stream?url=…&songId=…`（含可能的 origin 前缀）—— 正常在线曲，
///      **拆开**它自己的参数，别再套一层代理；
///   2. 绝对 `http(s)://…` —— 裸外链（本地后端不可用时的回退），交给本机后端代理；
///   3. 站内绝对路径（`/local_music/…`）—— 本地曲库，同样走后端代理；
///   4. Windows 路径 / `file://` —— 本地音乐。
///
/// 认不出的形态（`blob:` / `data:` 等）明确报错：原生引擎读不了内存 blob，
/// 让前端回退到 HTML 元素，比在这里猜一个错的 URL 好。
fn parse_src(src: &str) -> Result<AudioSourceSpec, String> {
    parse_src_for_port(src, crate::server_port::server_port())
}

fn parse_src_for_port(src: &str, port: u16) -> Result<AudioSourceSpec, String> {
    let s = src.trim();
    if s.is_empty() || s.chars().any(char::is_control) {
        return Err("native_audio: empty or invalid src".into());
    }
    if let Some(rest) = s.strip_prefix("file://") {
        let path = percent_decode(rest.trim_start_matches('/'));
        if !is_drive_path(&path) || path.contains('\0') {
            return Err("native_audio: invalid file path".into());
        }
        return Ok(AudioSourceSpec::file(path));
    }
    if is_drive_path(s) {
        return Ok(AudioSourceSpec::file(s));
    }
    // 只解包本机后端的确切路径，避免误认 CDN 查询串中的同名路径。
    let backend = format!("http://127.0.0.1:{port}");
    let origin = format!("http://localhost:{port}");
    let (path, query) = s.split_once('?').unwrap_or((s, ""));
    if let Some(base) = path
        .strip_suffix("/api/audio/stream")
        .filter(|base| base.is_empty() || *base == backend || *base == origin)
    {
        let base = if base.is_empty() { backend.as_str() } else { base };
        let query = query.split('#').next().unwrap_or_default();
        let url = query_param(query, "url")
            .filter(|v| !v.trim().is_empty() && !v.chars().any(char::is_control))
            .ok_or_else(|| "native_audio: missing or invalid stream url".to_string())?;
        let song_id = query_param(query, "songId").unwrap_or_default();
        return Ok(AudioSourceSpec::http(base, &url, &song_id));
    }
    if s.starts_with("http://") || s.starts_with("https://") {
        if !tauri::Url::parse(s).is_ok_and(|url| url.has_host()) {
            return Err("native_audio: invalid http url".into());
        }
        return Ok(AudioSourceSpec::http(&backend, s, s));
    }
    if s.starts_with('/') {
        /* 站内绝对路径：拼成绝对 URL 再交给后端代理，
        与 getStreamCachedAudioUrl 对裸外链的处理保持同一条链路。 */
        let abs = format!("{backend}{s}");
        return Ok(AudioSourceSpec::http(&backend, &abs, s));
    }
    // 不回显签名，也不按字节截断 UTF-8。
    Err("native_audio: unsupported src form".into())
}

fn is_drive_path(path: &str) -> bool {
    matches!(
        path.as_bytes(),
        [b'A'..=b'Z' | b'a'..=b'z', b':', b'/' | b'\\', _, ..]
    )
}

/// 取查询串里的一个参数（百分号解码 + `+` 视为空格）。
/// 不引 url 库：这里只需要认自己后端生成的两种键。
fn query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        let mut it = pair.splitn(2, '=');
        let k = it.next().unwrap_or("");
        if k != key {
            continue;
        }
        let v = it.next().unwrap_or("");
        return Some(percent_decode(&v.replace('+', " ")));
    }
    None
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    /* 非法 UTF-8 用替换字符而不是丢弃：宁可路径里多个问号，
    也不要静默把两条不同的路径解码成同一条。 */
    String::from_utf8_lossy(&out).into_owned()
}

/// 加载一首（**不阻塞**，见文件头注释）。`autoplay` 为真时加载完成即播放。
#[tauri::command]
pub fn native_audio_load(
    state: State<'_, NativeAudioState>,
    src: String,
    autoplay: bool,
) -> Result<(), String> {
    let spec = parse_src(&src)?;
    let engine = engine_of(&state)?;
    engine.load_async(spec, autoplay);
    Ok(())
}

#[tauri::command]
pub fn native_audio_play(state: State<'_, NativeAudioState>) -> Result<(), String> {
    engine_of(&state)?.play();
    Ok(())
}

#[tauri::command]
pub fn native_audio_pause(state: State<'_, NativeAudioState>) -> Result<(), String> {
    engine_of(&state)?.pause();
    Ok(())
}

fn finite(field: &str, value: f64) -> Result<f64, String> {
    if value.is_finite() {
        Ok(value)
    } else {
        Err(format!("native_audio: {field} must be finite"))
    }
}

fn seek_seconds(sec: f64) -> Result<f64, String> {
    Ok(finite("sec", sec)?.max(0.0))
}

fn volume_gain(volume: f32) -> Result<f32, String> {
    Ok(finite("volume", volume.into())?.clamp(0.0, 1.0) as f32)
}

fn playback_rate(rate: f64) -> Result<f64, String> {
    Ok(finite("rate", rate)?.clamp(MIN_RATE, MAX_RATE))
}

fn eq_settings(eq: EqDto) -> Result<EqSettings, String> {
    let mut gains_db: [f64; EQ_BAND_COUNT] = eq
        .gains_db
        .try_into()
        .map_err(|_| format!("native_audio: gainsDb requires {EQ_BAND_COUNT} bands"))?;
    for (i, gain) in gains_db.iter_mut().enumerate() {
        if !gain.is_finite() {
            return Err(format!("native_audio: gainsDb[{i}] must be finite"));
        }
        *gain = gain.clamp(-EQ_MAX_GAIN_DB, EQ_MAX_GAIN_DB);
    }
    Ok(EqSettings {
        enabled: eq.enabled,
        gains_db,
    })
}

#[tauri::command]
pub fn native_audio_seek(state: State<'_, NativeAudioState>, sec: f64) -> Result<(), String> {
    let sec = seek_seconds(sec)?;
    engine_of(&state)?.seek(sec);
    Ok(())
}

#[tauri::command]
pub fn native_audio_set_volume(
    state: State<'_, NativeAudioState>,
    volume: f32,
) -> Result<(), String> {
    let volume = volume_gain(volume)?;
    engine_of(&state)?.set_volume(volume);
    Ok(())
}

#[tauri::command]
pub fn native_audio_set_eq(state: State<'_, NativeAudioState>, eq: EqDto) -> Result<(), String> {
    let settings = eq_settings(eq)?;
    engine_of(&state)?.set_eq(settings);
    Ok(())
}

/// 应用空间处理设置（空间音频 HRTF 卷积 + 虚拟声场 M/S 展宽）。
///
/// ★ 存在的意义：Web Audio 图在 WASAPI 独占下**整条不生效**（引擎由 Rust 接管），
///   所以独占时这两个功能必须由 Rust 侧承担，否则用户一开独占就"听不到空间音频"
///   且不知道原因（方案 §2.3）。Web 侧与 Rust 侧的参数/IR 来自**同一份生成数据**，
///   保证两条路径听感一致（方案 §5）。
#[tauri::command]
pub fn native_audio_set_spatial(
    state: State<'_, NativeAudioState>,
    spatial: SpatialDto,
) -> Result<(), String> {
    let engine = engine_of(&state)?;
    engine.set_spatial(SpatialSettings {
        spatial_on: spatial.spatial_enabled,
        spatial_level: index_of(&SPATIAL_LEVELS, &spatial.spatial_level, SPATIAL_DEFAULT),
        ir_index: index_of(&IR_ORDER, &spatial.ir, IR_DEFAULT),
        stage_on: spatial.stage_enabled,
        stage_level: index_of(&STAGE_LEVELS, &spatial.stage_level, STAGE_DEFAULT),
    });
    Ok(())
}

/// 设置播放速率（1.0 = 原速）。练习模式 / 变速用。
/// ★ 语义：**设备侧完全不动**（仍以源采样率打开），变速在引擎的「解码 → ring」
///   之间按 rate 重采样，所以它天然覆盖独占与共享两条路径。
/// ★ 音色：线性重采样 ⇒ **音色随速度变化**（黑胶/磁带那种）。
///   Web 侧必须同步把 `preservesPitch` 置 false，否则两条路径听感不一致。
/// 非有限值拒绝，有限值按引擎范围钳位。
#[tauri::command]
pub fn native_audio_set_rate(state: State<'_, NativeAudioState>, rate: f64) -> Result<(), String> {
    let rate = playback_rate(rate)?;
    let engine = engine_of(&state)?;
    engine.set_rate(rate);
    Ok(())
}

/// 切换输出设备 / 共享↔独占。
/// ★ 引擎会**记住**这次选择，之后的换曲沿用（见 engine.rs `pending_output`），
///   所以前端不需要在每次 load 前重发。
#[tauri::command]
pub fn native_audio_set_output(
    state: State<'_, NativeAudioState>,
    output: OutputDto,
) -> Result<(), String> {
    let engine = engine_of(&state)?;
    engine.set_output(OutputConfig {
        device_id: output.device_id.filter(|s| !s.is_empty()),
        mode: if output.exclusive {
            OutputMode::Exclusive
        } else {
            OutputMode::Shared
        },
        ..Default::default()
    });
    Ok(())
}

/// 交还输出设备（前端关掉「WASAPI 独占输出」时调用）。
///
/// 为什么这不是「关掉开关就算了」：引擎一旦开过输出就一直持有端点，
/// 而 WASAPI 独占要求端点空闲——不交还的话第二次打开必然撞
/// AUDCLNT_E_DEVICE_IN_USE。同时这也让用户不用原生输出时设备真正空出来。
#[tauri::command]
pub fn native_audio_release_output(state: State<'_, NativeAudioState>) -> Result<(), String> {
    engine_of(&state)?.release_output();
    Ok(())
}

#[tauri::command]
pub fn native_audio_snapshot(state: State<'_, NativeAudioState>) -> Result<SnapshotDto, String> {
    let engine = engine_of(&state)?;
    let s = engine.snapshot();
    Ok(SnapshotDto {
        playing: s.playing,
        ended: s.ended,
        position_sec: s.position_sec,
        duration_sec: s.duration_sec,
        sample_rate: s.sample_rate,
        rate: s.rate,
        volume: s.volume,
        buffered_frames: s.buffered_frames,
        underruns: s.underruns,
        decoding: s.decoding,
        has_track: s.track.is_some(),
        track_name: s
            .track
            .as_ref()
            .map(|t| format!("{} Hz / {} ch", t.sample_rate, t.channels)),
        output_mode: s.output_mode.label().to_string(),
        sample_format: s.sample_format.label().to_string(),
        last_error: s.last_error,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use aria_audio::DEFAULT_BACKEND_BASE;

    #[test]
    fn numeric_inputs_reject_non_finite_and_preserve_clamping() {
        for invalid in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            assert!(seek_seconds(invalid).is_err());
            assert!(playback_rate(invalid).is_err());
            assert!(volume_gain(invalid as f32).is_err());
        }
        assert_eq!(volume_gain(-1.0), Ok(0.0));
        assert_eq!(volume_gain(1.1), Ok(1.0));
        assert_eq!(seek_seconds(-2.0), Ok(0.0));
        assert_eq!(seek_seconds(0.125), Ok(0.125));
        assert_eq!(playback_rate(0.0), Ok(MIN_RATE));
        assert_eq!(playback_rate(f64::MAX), Ok(MAX_RATE));
    }

    #[test]
    fn eq_validates_all_bands_before_applying() {
        let convert = |gains_db| {
            eq_settings(EqDto {
                enabled: true,
                gains_db,
            })
        };
        for count in [0, EQ_BAND_COUNT - 1, EQ_BAND_COUNT + 1] {
            assert!(convert(vec![0.0; count]).is_err());
        }
        let mut gains = vec![0.0; EQ_BAND_COUNT];
        gains[0] = -100.0;
        gains[9] = 100.0;
        let eq = convert(gains.clone()).expect("valid EQ");
        assert!(eq.enabled);
        assert_eq!(eq.gains_db[0], -EQ_MAX_GAIN_DB);
        assert_eq!(eq.gains_db[9], EQ_MAX_GAIN_DB);
        for bad in [f64::NAN, f64::INFINITY] {
            gains[5] = bad;
            assert!(convert(gains.clone()).is_err());
        }
    }

    #[test]
    fn shutdown_recovers_poison_and_prevents_reinitialization() {
        let state = NativeAudioState::default();
        let _ = std::panic::catch_unwind(|| {
            let _guard = state.slot();
            panic!("simulate interrupted IPC");
        });
        assert!(state.engine.is_poisoned());
        let handle = engine_of(&state).expect("poison recovery");
        state.shutdown();
        state.shutdown();
        assert!(engine_of(&state).is_err());
        drop(handle);
    }

    #[test]
    fn snapshot_racing_shutdown_cannot_reopen_the_engine() {
        let state = NativeAudioState::default();
        let barrier = std::sync::Barrier::new(2);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                let reader = engine_of(&state);
                barrier.wait();
                let _ = reader.expect("reader").snapshot();
            });
            barrier.wait();
            state.shutdown();
        });
        assert!(engine_of(&state).is_err());
    }

    #[test]
    fn foreign_stream_path_uses_local_proxy() {
        let raw = "https://cdn.example/api/audio/stream?url=a.mp3";
        let spec = parse_src(raw).expect("external URL");
        assert!(matches!(spec, AudioSourceSpec::Http { base, url, .. }
            if base == DEFAULT_BACKEND_BASE && url == raw));
    }

    #[test]
    fn malformed_src_is_rejected_without_echoing_input() {
        for src in [
            "file:///",
            "file:///D:/bad%00name",
            "C:relative",
            "http://",
            "/api/audio/stream?url=",
            "/api/audio/stream?url=%20+",
            "/api/audio/stream?url=%00",
            "blob:/api/audio/stream?url=x",
        ] {
            assert!(parse_src(src).is_err(), "{src}");
        }
        let src = format!("blob:{}", "歌词".repeat(12));
        let Err(err) = parse_src(&src) else {
            panic!("unsupported source")
        };
        assert!(!err.contains("歌词"));
    }

    #[test]
    fn file_url_preserves_unicode_and_literal_plus() {
        let spec = parse_src("file:///D:/歌词/a+b%20c.mp3").expect("file URL");
        assert!(
            matches!(spec, AudioSourceSpec::File(path) if path == std::path::Path::new("D:/歌词/a+b c.mp3"))
        );
    }

    #[test]
    fn parse_src_unwraps_backend_stream_url() {
        /* 最常见的形态：getStreamCachedAudioUrl() 的产物。
        必须**拆开**而不是再套一层代理，否则后端会去请求自己。 */
        let spec =
            parse_src("/api/audio/stream?url=https%3A%2F%2Fcdn.example%2Fa.mp3&songId=186016")
                .expect("spec");
        match spec {
            AudioSourceSpec::Http { url, song_id, base } => {
                assert_eq!(url, "https://cdn.example/a.mp3");
                assert_eq!(song_id, "186016");
                assert_eq!(base, DEFAULT_BACKEND_BASE);
            }
            other => panic!("expected Http, got {:?}", other.label()),
        }
    }

    #[test]
    fn streams_use_the_selected_port() {
        for path in ["/api/audio/stream?url=a.mp3", "http://localhost:8037/api/audio/stream?url=a.mp3",
                     "https://example.org/song.flac", "/local_music/song.flac"] {
            let spec = parse_src_for_port(path, 8037).unwrap();
            assert!(matches!(spec, AudioSourceSpec::Http { base, .. } if base.ends_with(":8037")));
        }
    }

    #[test]
    fn parse_src_keeps_origin_when_stream_url_is_absolute() {
        let spec =
            parse_src("http://127.0.0.1:8001/api/audio/stream?url=a.mp3&songId=7").expect("spec");
        match spec {
            AudioSourceSpec::Http { base, song_id, .. } => {
                assert_eq!(base, "http://127.0.0.1:8001");
                assert_eq!(song_id, "7");
            }
            other => panic!("expected Http, got {:?}", other.label()),
        }
    }

    #[test]
    fn parse_src_wraps_bare_absolute_url_through_backend() {
        let spec = parse_src("https://cdn.example/b.flac").expect("spec");
        match spec {
            AudioSourceSpec::Http { url, base, .. } => {
                assert_eq!(url, "https://cdn.example/b.flac");
                assert_eq!(base, DEFAULT_BACKEND_BASE);
            }
            other => panic!("expected Http, got {:?}", other.label()),
        }
    }

    #[test]
    fn parse_src_maps_local_paths_to_file() {
        for p in [
            "D:\\music\\a.mp3",
            "D:/music/a.mp3",
            "file:///D:/music/a.mp3",
        ] {
            match parse_src(p).expect("spec") {
                AudioSourceSpec::File(path) => {
                    assert_eq!(path.to_string_lossy().replace('\\', "/"), "D:/music/a.mp3");
                }
                other => panic!("{} should be File, got {:?}", p, other.label()),
            }
        }
    }

    #[test]
    fn parse_src_rejects_memory_blobs_instead_of_guessing() {
        /* blob/data 读不了，必须明确报错让前端回退 HTML 元素——
        猜一个 URL 会得到"能加载但放的是别的东西"这种最糟的结果。 */
        assert!(parse_src("blob:http://localhost:8001/abc").is_err());
        assert!(parse_src("").is_err());
    }

    #[test]
    fn index_of_maps_names_and_falls_back_to_default() {
        assert_eq!(index_of(&SPATIAL_LEVELS, "light", SPATIAL_DEFAULT), 0);
        assert_eq!(index_of(&SPATIAL_LEVELS, "strong", SPATIAL_DEFAULT), 2);
        assert_eq!(index_of(&IR_ORDER, "hall", IR_DEFAULT), 1);
        assert_eq!(index_of(&IR_ORDER, "wide", IR_DEFAULT), 2);
        assert_eq!(index_of(&STAGE_LEVELS, "medium", STAGE_DEFAULT), 1);
        /* 未知名字回落缺省档（不报错、不 panic）——「ultra 不是档位」不该让功能失效 */
        assert_eq!(index_of(&SPATIAL_LEVELS, "ultra", SPATIAL_DEFAULT), 0);
        /* strong 是空间音频合法档位，但在**虚拟声场**表里不存在 ⇒ 回落 light */
        assert_eq!(index_of(&STAGE_LEVELS, "strong", STAGE_DEFAULT), 0);
        assert_eq!(index_of(&STAGE_LEVELS, "high", STAGE_DEFAULT), 0);
    }

    #[test]
    fn percent_decode_handles_encoded_query() {
        assert_eq!(
            percent_decode("https%3A%2F%2Fx%2Fa.mp3%3Ft%3D1"),
            "https://x/a.mp3?t=1"
        );
        assert_eq!(percent_decode("a+b"), "a+b");
        assert_eq!(query_param("url=a+b%2Bc", "url").as_deref(), Some("a b+c"));
        /* 残缺的 % 序列原样保留而不是吞掉 */
        assert_eq!(percent_decode("100%25%"), "100%%");
    }
}
