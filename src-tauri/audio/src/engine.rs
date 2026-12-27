//! 播放引擎核心：命令 → 解码 → 队列 → 输出。
//!
//! 线程拓扑（三条线程）：
//!
//! ```text
//!   调用方 ──Cmd──► [控制线程] ──spawn/kill──┬─► [解码线程]  decoder → ring
//!                     │                      └─► [输出线程]  ring → WASAPI → 设备
//!                     └── 维护共享状态（时钟 / 音量 / 曲目信息 / 错误）
//! ```
//!
//! The last handle joins the controller. Closing the track ring stops
//! decoding, while device changes cancel only the render worker.
//! Each batch carries its original playback rate to the device queue.
//! Its source frames advance the clock only as padding drains.

use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{sleep, Builder, JoinHandle};
use std::time::Duration;

use crate::decoder::{Decoder, TrackInfo};
use crate::dsp::{EqChain, EqSettings, SpatialChain, SpatialSettings};
use crate::error::{AudioError, Result};
use crate::output::{OutputConfig, OutputMode, OutputSampleFormat, WasapiOutput};
use crate::ring::{FrameRuns, SampleRing};
use crate::source::{self, AudioSourceSpec};

/// 队列容量。2 秒 @48k：足够吸收解码抖动（尤其是 HTTP 源整首下载后的
/// 解码高峰），又短到 seek 时丢弃的旧数据不会太多。
const RING_FRAMES: usize = 96_000;
const CHANNELS: usize = 2;

/// 播放速率量程。UI 的"练习模式"只用到 0.5~2.0，这里给调试留余量。
pub const MIN_RATE: f64 = 0.25;
pub const MAX_RATE: f64 = 4.0;
/// 每批使用一个速率，已在 ring 里的帧仍按原速率计时。
const RESAMPLE_BATCH_FRAMES: usize = 8192;

/// 读当前速率，并把非有限值/越界值夹回合法区间。
fn read_rate(shared: &Shared) -> f64 {
    let r = f64::from_bits(shared.rate_bits.load(Ordering::Relaxed));
    if r.is_finite() {
        r.clamp(MIN_RATE, MAX_RATE)
    } else {
        1.0
    }
}

/// 供前端/CLI 读取的一致快照（无副作用）。
#[derive(Debug, Clone)]
pub struct EngineSnapshot {
    pub playing: bool,
    pub ended: bool,
    pub position_sec: f64,
    pub duration_sec: Option<f64>,
    pub sample_rate: u32,
    /// 当前播放速率（1.0 = 原速）。仅供前端显示/探针核对。
    pub rate: f64,
    pub volume: f32,
    pub buffered_frames: usize,
    pub underruns: u64,
    pub decoding: bool,
    pub track: Option<TrackInfo>,
    pub output_mode: OutputMode,
    /// 设备实际接受的样本格式。共享恒为 f32；独占由驱动协商决定
    /// （本机实测是 s24/s16）——前端把它显示给用户，才能回答
    /// 「我现在听到的到底是不是比特完美」。
    pub sample_format: OutputSampleFormat,
    pub last_error: Option<String>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

// Lock order: transport, then ring. Never hold either across decoder/COM
// calls, DSP, sleeps, command waits or joins. The epoch invalidates pending
// writes on *both* sides of the ring, including any in-progress decode.
#[derive(Default)]
struct Transport {
    track: Option<TrackInfo>,
    ring: Option<Arc<SampleRing>>,
    playing: bool,
    ended: bool,
    decoding: bool,
    position_frames: f64,
    epoch: u64,
    seek: Option<f64>,
    last_error: Option<String>,
    output_failed: bool,
}

impl Transport {
    fn sample_rate(&self) -> u32 {
        self.track.as_ref().map_or(48_000, |i| i.sample_rate.max(1))
    }

    fn duration(&self) -> Option<f64> {
        self.track.as_ref().and_then(|i| i.duration_sec)
    }

    fn position(&self) -> f64 {
        let sec = self.position_frames / self.sample_rate() as f64;
        self.duration().map_or(sec, |d| sec.min(d))
    }

    fn request_seek(&mut self, sec: f64) {
        if self.track.is_none() || !sec.is_finite() {
            return;
        }
        let sec = sec.max(0.0).min(self.duration().unwrap_or(u32::MAX as f64));
        self.epoch = self.epoch.wrapping_add(1);
        self.seek = Some(sec);
        self.ended = false;
        self.decoding = true;
        if let Some(ring) = &self.ring {
            ring.clear();
        }
    }

    fn render(
        &mut self,
        ring: &SampleRing,
        pending: &mut FrameRuns,
        padding: usize,
        buf: &mut [f32],
    ) -> usize {
        self.position_frames += pending.played(padding);
        let frames = buf.len() / CHANNELS;
        let got = if self.playing && self.seek.is_none() {
            ring.pop_timed(buf, Some(pending), self.decoding)
        } else {
            buf.fill(0.0);
            0
        };
        pending.append(frames - got, 0.0);
        // A short final packet can still be in the endpoint. Don't signal
        // ended until its last *audio* frame has left the queue.
        if self.playing && !self.decoding && got == 0 && !pending.has_audio() {
            self.ended = self.last_error.is_none();
            self.playing = false;
        }
        got
    }
}

struct Shared {
    transport: Mutex<Transport>,
    shutting_down: AtomicBool,
    volume_bits: AtomicU32,
    rate_bits: AtomicU64,
    output_mode: Mutex<OutputMode>,
    sample_format: Mutex<OutputSampleFormat>,
    eq: Mutex<EqSettings>,
    eq_version: AtomicU64,
    spatial: Mutex<SpatialSettings>,
    spatial_version: AtomicU64,
}

impl Shared {
    fn volume(&self) -> f32 {
        f32::from_bits(self.volume_bits.load(Ordering::Relaxed))
    }
}

enum Cmd {
    Load {
        spec: AudioSourceSpec,
        autoplay: bool,
        reply: Option<Sender<Result<TrackInfo>>>,
        cancelled: Arc<AtomicBool>,
    },
    Play,
    Pause,
    Seek(f64),
    SetVolume(f32),
    /// 播放速率。非有限值/越界一律夹到 [MIN_RATE, MAX_RATE]（IPC 是不可信输入）。
    SetRate(f64),
    SetEq(EqSettings),
    SetSpatial(SpatialSettings),
    SetOutput(OutputConfig),
    /// 主动交还输出设备（关掉原生输出时由前端调用）。见 `AudioEngine::release_output`。
    ReleaseOutput,
    Shutdown,
}

// Only public handles own this join guard. The control thread never owns
// one, so the last clone can synchronously stop it without a self-join.
struct Controller {
    tx: Sender<Cmd>,
    join: Mutex<Option<JoinHandle<()>>>,
    load_cancel: Mutex<Option<Arc<AtomicBool>>>,
    shared: Arc<Shared>,
}

impl Controller {
    // Serialize token replacement with enqueueing, so concurrent clones can
    // never disagree about which load reached the channel last.
    fn load(
        &self,
        spec: AudioSourceSpec,
        autoplay: bool,
        reply: Option<Sender<Result<TrackInfo>>>,
    ) -> Result<()> {
        let mut current = lock(&self.load_cancel);
        if self.shared.shutting_down.load(Ordering::Acquire) {
            return Err(AudioError::Internal("engine shutting down".into()));
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        if let Some(old) = current.replace(cancelled.clone()) {
            old.store(true, Ordering::Release);
        }
        self.tx
            .send(Cmd::Load {
                spec,
                autoplay,
                reply,
                cancelled,
            })
            .map_err(|_| AudioError::Internal("engine control thread gone".into()))
    }

    fn cancel_and_send(&self, cmd: Cmd) {
        let mut current = lock(&self.load_cancel);
        if let Some(old) = current.take() {
            old.store(true, Ordering::Release);
        }
        let _ = self.tx.send(cmd);
    }

    fn stop(&self) {
        let mut join = lock(&self.join);
        if let Some(h) = join.take() {
            self.shared.shutting_down.store(true, Ordering::Release);
            self.cancel_and_send(Cmd::Shutdown);
            let _ = h.join();
        }
    }
}

impl Drop for Controller {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Clone)]
pub struct AudioEngine {
    controller: Arc<Controller>,
    shared: Arc<Shared>,
}

impl AudioEngine {
    pub fn new() -> Result<Self> {
        let (tx, rx) = channel();
        let shared = Arc::new(Shared {
            transport: Mutex::new(Transport::default()),
            shutting_down: AtomicBool::new(false),
            volume_bits: AtomicU32::new(1.0f32.to_bits()),
            output_mode: Mutex::new(OutputMode::Shared),
            sample_format: Mutex::new(OutputSampleFormat::F32),
            eq: Mutex::new(EqSettings::default()),
            eq_version: AtomicU64::new(0),
            spatial: Mutex::new(SpatialSettings::default()),
            spatial_version: AtomicU64::new(0),
            rate_bits: AtomicU64::new(1.0f64.to_bits()),
        });
        let worker = shared.clone();
        let join = Builder::new()
            .name("aria-control".into())
            .spawn(move || control_loop(rx, worker))?;
        let controller = Arc::new(Controller {
            tx,
            join: Mutex::new(Some(join)),
            load_cancel: Mutex::new(None),
            shared: shared.clone(),
        });
        Ok(Self { controller, shared })
    }

    /// 加载一首并（可选）自动播放。
    /// ★ 同步等待加载完成——**只给 CLI 与测试用**。IPC 层请用 `load_async`，
    ///   否则一次网络卡顿会把命令线程堵住。
    pub fn load_blocking(&self, spec: AudioSourceSpec, autoplay: bool) -> Result<TrackInfo> {
        let (rtx, rrx) = channel();
        self.controller.load(spec, autoplay, Some(rtx))?;
        rrx.recv_timeout(Duration::from_secs(120))
            .map_err(|_| AudioError::Internal("load timed out".into()))?
    }

    pub fn load_async(&self, spec: AudioSourceSpec, autoplay: bool) {
        let _ = self.controller.load(spec, autoplay, None);
    }

    pub fn play(&self) {
        let _ = self.controller.tx.send(Cmd::Play);
    }

    pub fn pause(&self) {
        let _ = self.controller.tx.send(Cmd::Pause);
    }

    pub fn seek(&self, sec: f64) {
        let _ = self.controller.tx.send(Cmd::Seek(sec));
    }

    pub fn set_volume(&self, v: f32) {
        let _ = self.controller.tx.send(Cmd::SetVolume(v));
    }

    /// 设置播放速率（1.0 = 原速）。0.5~2.0 是给"练习模式"用的量程，
    /// 这里放到 0.25~4.0 只是给调试留余量。
    pub fn set_rate(&self, r: f64) {
        let _ = self.controller.tx.send(Cmd::SetRate(r));
    }

    /// 当前播放速率（读原子，不经过控制线程）。
    pub fn rate(&self) -> f64 {
        read_rate(&self.shared)
    }

    /// 应用均衡器设置（10 段增益 + 总开关）。
    /// 换曲/换设备都不会重置 EQ —— 它是**跨曲目**的用户偏好。
    pub fn set_eq(&self, s: EqSettings) {
        let _ = self.controller.tx.send(Cmd::SetEq(s));
    }

    /// 当前 EQ 设置（诊断/回显用）。
    pub fn eq_settings(&self) -> EqSettings {
        *lock(&self.shared.eq)
    }

    /// 应用空间处理设置（空间音频 HRTF + 虚拟声场）。跨曲目保持，与 EQ 同理。
    pub fn set_spatial(&self, s: SpatialSettings) {
        let _ = self.controller.tx.send(Cmd::SetSpatial(s));
    }

    /// 当前空间处理设置（诊断/回显用）。
    pub fn spatial_settings(&self) -> SpatialSettings {
        *lock(&self.shared.spatial)
    }

    pub fn set_output(&self, cfg: OutputConfig) {
        let _ = self.controller.tx.send(Cmd::SetOutput(cfg));
    }

    /// 交还输出设备：停掉输出线程、丢掉队列，让端点回到「无人占用」。
    ///
    /// ★ 为什么必须有这个命令：WASAPI **独占**要求端点空闲，而引擎一旦
    ///   打开过输出就会一直持有它（共享模式也一样）。前端关掉原生输出后再
    ///   打开时，如果引擎还占着设备，独占 `Initialize` 会直接返回
    ///   AUDCLNT_E_DEVICE_IN_USE ——表现是「同一个开关第二次就点不亮了」。
    ///   顺带的好处：用户不用原生输出时，设备交还出去，别的播放器才能拿独占。
    ///
    /// 只停输出与队列，**不销毁控制线程**：引擎仍可继续 load/play，
    /// 下一次 Load 会按 `pending_output` 重新开设备。
    pub fn release_output(&self) {
        self.controller.cancel_and_send(Cmd::ReleaseOutput);
    }

    pub fn shutdown(&self) {
        self.controller.stop();
    }

    pub fn snapshot(&self) -> EngineSnapshot {
        let s = &self.shared;
        let t = lock(&s.transport);
        let (buffered_frames, underruns) = t
            .ring
            .as_ref()
            .map(|r| (r.available_frames(), r.underrun_frames()))
            .unwrap_or_default();
        EngineSnapshot {
            playing: t.playing,
            ended: t.ended,
            position_sec: t.position(),
            duration_sec: t.duration(),
            sample_rate: t.sample_rate(),
            rate: read_rate(s),
            volume: s.volume(),
            buffered_frames,
            underruns,
            decoding: t.decoding,
            track: t.track.clone(),
            output_mode: *lock(&s.output_mode),
            sample_format: *lock(&s.sample_format),
            last_error: t.last_error.clone(),
        }
    }
}

struct Renderer {
    stop: Arc<AtomicBool>,
    join: Option<JoinHandle<()>>,
}

impl Drop for Renderer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(h) = self.join.take() {
            let _ = h.join();
        }
    }
}

struct Live {
    cancelled: Arc<AtomicBool>,
    ring: Arc<SampleRing>,
    decode: Option<JoinHandle<()>>,
    renderer: Option<Renderer>,
}

impl Drop for Live {
    fn drop(&mut self) {
        // Also interrupt a decoder waiting on the proxy during local teardown
        // (e.g. output initialization failed without another Load command).
        self.cancelled.store(true, Ordering::Release);
        self.ring.close();
        drop(self.renderer.take());
        if let Some(h) = self.decode.take() {
            let _ = h.join();
        }
    }
}

fn teardown(live: &mut Option<Live>, shared: &Shared) {
    drop(live.take());
    *lock(&shared.transport) = Transport::default();
    *lock(&shared.sample_format) = OutputSampleFormat::F32;
}

fn control_loop(rx: Receiver<Cmd>, shared: Arc<Shared>) {
    let mut live: Option<Live> = None;
    let mut config = OutputConfig::default();
    while let Ok(cmd) = rx.recv() {
        if shared.shutting_down.load(Ordering::Acquire) {
            break;
        }
        match cmd {
            Cmd::Load {
                spec,
                autoplay,
                reply,
                cancelled,
            } => {
                teardown(&mut live, &shared);
                let result = do_load(&spec, autoplay, &shared, &mut live, &mut config, &cancelled);
                if let Err(e) = &result {
                    let superseded = cancelled.load(Ordering::Acquire);
                    teardown(&mut live, &shared);
                    if !superseded {
                        lock(&shared.transport).last_error = Some(e.to_string());
                    }
                }
                if let Some(ch) = reply {
                    let _ = ch.send(result);
                }
            }
            Cmd::Play => {
                if let Some(l) = &mut live {
                    let failed = lock(&shared.transport).output_failed;
                    if failed {
                        restart_output(&shared, l, &config);
                    }
                    let mut t = lock(&shared.transport);
                    if t.ended {
                        t.request_seek(0.0);
                    }
                    t.playing = !t.output_failed;
                }
            }
            Cmd::Pause => lock(&shared.transport).playing = false,
            Cmd::Seek(sec) => lock(&shared.transport).request_seek(sec),
            Cmd::SetVolume(v) => {
                if v.is_finite() {
                    shared
                        .volume_bits
                        .store(v.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
                }
            }
            Cmd::SetRate(r) => {
                let rate = if r.is_finite() {
                    r.clamp(MIN_RATE, MAX_RATE)
                } else {
                    1.0
                };
                shared.rate_bits.store(rate.to_bits(), Ordering::Relaxed);
            }
            Cmd::SetEq(mut s) => {
                s.sanitize();
                *lock(&shared.eq) = s;
                shared.eq_version.fetch_add(1, Ordering::Release);
            }
            Cmd::SetSpatial(s) => {
                *lock(&shared.spatial) = s;
                shared.spatial_version.fetch_add(1, Ordering::Release);
            }
            Cmd::SetOutput(cfg) => {
                config = cfg;
                if let Some(l) = &mut live {
                    config.sample_rate = lock(&shared.transport).sample_rate();
                    restart_output(&shared, l, &config);
                } else {
                    *lock(&shared.output_mode) = config.mode;
                }
            }
            Cmd::ReleaseOutput => teardown(&mut live, &shared),
            Cmd::Shutdown => break,
        }
    }
    teardown(&mut live, &shared);
}

fn do_load(
    spec: &AudioSourceSpec,
    autoplay: bool,
    shared: &Arc<Shared>,
    live: &mut Option<Live>,
    config: &mut OutputConfig,
    cancelled: &Arc<AtomicBool>,
) -> Result<TrackInfo> {
    let stream = source::open_cancellable(spec, cancelled)?;
    source::check_cancelled(cancelled)?;
    let hint_path = match spec {
        AudioSourceSpec::File(p) => Some(p.as_path()),
        AudioSourceSpec::Http { .. } => None,
    };
    let decoder = Decoder::open(stream, hint_path)?;
    let info = decoder.info();
    source::check_cancelled(cancelled)?;
    config.sample_rate = info.sample_rate;
    let ring = Arc::new(SampleRing::new(CHANNELS, RING_FRAMES));
    let renderer = spawn_output(config.clone(), ring.clone(), shared.clone())?;
    source::check_cancelled(cancelled)?;
    let decode = spawn_decode(decoder, ring.clone(), shared.clone(), cancelled.clone())?;
    *live = Some(Live {
        cancelled: cancelled.clone(),
        ring: ring.clone(),
        decode: Some(decode),
        renderer: Some(renderer),
    });
    let mut t = lock(&shared.transport);
    source::check_cancelled(cancelled)?;
    if t.output_failed {
        return Err(AudioError::Wasapi(t.last_error.clone().unwrap_or_default()));
    }
    t.track = Some(info.clone());
    t.ring = Some(ring);
    t.decoding = true;
    t.playing = autoplay;
    Ok(info)
}

fn restart_output(shared: &Arc<Shared>, live: &mut Live, config: &OutputConfig) {
    // Only join the renderer. The decoder lives until the ring closes.
    drop(live.renderer.take());
    {
        let mut t = lock(&shared.transport);
        // The previous device may have discarded already-popped frames.
        if !t.ended && t.seek.is_none() {
            let sec = t.position();
            t.request_seek(sec);
        }
        t.output_failed = false;
        t.last_error = None;
    }
    match spawn_output(config.clone(), live.ring.clone(), shared.clone()) {
        Ok(renderer) => live.renderer = Some(renderer),
        Err(e) => output_failed(shared, e),
    }
}

fn output_failed(shared: &Shared, err: AudioError) {
    let mut t = lock(&shared.transport);
    t.playing = false;
    t.output_failed = true;
    t.last_error = Some(err.to_string());
}

fn spawn_output(cfg: OutputConfig, ring: Arc<SampleRing>, shared: Arc<Shared>) -> Result<Renderer> {
    if cfg.channels != CHANNELS {
        return Err(AudioError::FormatUnsupported(
            "engine output must be stereo".into(),
        ));
    }
    let (ready, rx) = channel();
    let stop = Arc::new(AtomicBool::new(false));
    let cancel = stop.clone();
    let join = Builder::new().name("aria-render".into()).spawn(move || {
        let opened = WasapiOutput::open_started(&cfg);
        let mut output = match opened {
            Ok(output) => output,
            Err(e) => {
                let _ = ready.send(Err(e));
                return;
            }
        };
        *lock(&shared.output_mode) = output.mode();
        *lock(&shared.sample_format) = output.sample_format();
        if ready.send(Ok(())).is_err() {
            return;
        }
        if let Err(e) = render_loop(&mut output, &ring, &shared, &cancel) {
            output_failed(&shared, e);
        }
    })?;
    let renderer = Renderer {
        stop,
        join: Some(join),
    };
    rx.recv()
        .map_err(|_| AudioError::Internal("renderer exited during startup".into()))??;
    Ok(renderer)
}

fn render_loop(
    output: &mut WasapiOutput,
    ring: &SampleRing,
    shared: &Shared,
    stop: &AtomicBool,
) -> Result<()> {
    let chunk = output.max_chunk_frames();
    let mut buf = vec![0.0f32; chunk * CHANNELS];
    let mut eq = EqChain::new(output.sample_rate());
    let mut spatial = SpatialChain::new(output.sample_rate());
    let (mut eq_ver, mut spatial_ver) = (u64::MAX, u64::MAX);
    let mut pending = FrameRuns::default();
    let mut epoch = lock(&shared.transport).epoch;
    let mut timeouts = 0;
    let mut flush = false;
    while !stop.load(Ordering::Acquire) {
        if flush {
            // Reset before waiting again. An exclusive event may be the only
            // opportunity to submit a packet until the endpoint is restarted.
            epoch = lock(&shared.transport).epoch;
            pending = FrameRuns::default();
            eq.reset();
            spatial.reset();
            output.flush()?;
            flush = false;
        }
        if let Err(e) = output.wait_event(200) {
            timeouts += 1;
            if timeouts >= 5 {
                return Err(e);
            }
            continue;
        }
        timeouts = 0;
        if stop.load(Ordering::Acquire) {
            break;
        }
        let (space, padding) = output.writable()?;
        let frames = space.min(chunk);
        let block = &mut buf[..frames * CHANNELS];
        let got = {
            let mut t = lock(&shared.transport);
            if epoch != t.epoch {
                flush = true;
                continue;
            }
            if frames == 0 {
                continue;
            }
            t.render(ring, &mut pending, padding, block)
        };
        if got != 0 {
            let ver = shared.eq_version.load(Ordering::Acquire);
            if ver != eq_ver {
                let settings = *lock(&shared.eq);
                eq.apply(&settings);
                eq_ver = ver;
            }
            let ver = shared.spatial_version.load(Ordering::Acquire);
            if ver != spatial_ver {
                let settings = *lock(&shared.spatial);
                spatial.apply(&settings);
                spatial_ver = ver;
            }
            let audio = &mut block[..got * CHANNELS];
            eq.process_interleaved(audio);
            spatial.process_interleaved(audio);
            let vol = shared.volume();
            if vol != 1.0 {
                for s in audio {
                    *s *= vol;
                }
            }
        }
        if lock(&shared.transport).epoch == epoch {
            output.write_f32(frames, block)?;
        } else {
            flush = true;
        }
    }
    Ok(())
}

/**
 * 分数重采样：按 `rate` 把 `src` 里的源帧抽成输出帧写进 `out`。
 * `pos` 是**跨批保留**的浮点源帧位置（相对 `src` 起点）——
 * 变速时每产出一帧 `pos += rate`：rate>1 走得快（变短），rate<1 走得慢（拉长）。
 * 线性插值 ⇒ **音色随速度变化**（黑胶/磁带那种），所以 Web 侧练习模式必须
 * 同步把 `preservesPitch` 置 false，否则两条路径听感不一致。
 *
 * 返回产出的输出帧数；缓冲里不足 2 帧（没有插值需要的下一帧）时返回 0。
 * ★ 抽成自由函数是为了能在无音频设备的环境里单测（CI 没有 WASAPI 设备）。
 */
fn resample_into(
    src: &[f32],
    pos: &mut f64,
    rate: f64,
    max_out: usize,
    out: &mut Vec<f32>,
) -> usize {
    if !(MIN_RATE..=MAX_RATE).contains(&rate) {
        return 0;
    }
    let frames = src.len() / CHANNELS;
    let mut produced = 0usize;
    while produced < max_out {
        if !pos.is_finite() || *pos < 0.0 {
            *pos = 0.0;
        }
        let i = *pos as usize;
        if i >= frames.saturating_sub(1) {
            break;
        }
        let f = (*pos - i as f64) as f32;
        let a = i * CHANNELS;
        let b = a + CHANNELS;
        for c in 0..CHANNELS {
            let s0 = src[a + c];
            out.push(if f == 0.0 {
                s0
            } else {
                s0 + (src[b + c] - s0) * f
            });
        }
        *pos += rate;
        produced += 1;
    }
    produced
}

fn spawn_decode(
    mut decoder: Decoder,
    ring: Arc<SampleRing>,
    shared: Arc<Shared>,
    cancelled: Arc<AtomicBool>,
) -> Result<JoinHandle<()>> {
    Ok(Builder::new().name("aria-decode".into()).spawn(move || {
        let mut raw = Vec::with_capacity(1 << 16);
        let mut out = Vec::with_capacity(RESAMPLE_BATCH_FRAMES * CHANNELS);
        let mut out_pos = 0;
        let mut pos = 0.0f64;
        let mut batch_rate = 1.0;
        let mut eof = false;

        while !ring.is_closed() && !cancelled.load(Ordering::Acquire) {
            let (epoch, seek, active) = {
                let t = lock(&shared.transport);
                (t.epoch, t.seek, t.playing && t.decoding)
            };
            if let Some(sec) = seek {
                let result = decoder.seek(sec);
                if cancelled.load(Ordering::Acquire) {
                    break;
                }
                raw.clear();
                out.clear();
                out_pos = 0;
                pos = 0.0;
                eof = false;
                let mut t = lock(&shared.transport);
                if epoch != t.epoch {
                    continue;
                }
                t.seek = None;
                match result {
                    Ok(()) => {
                        t.position_frames = decoder.position_sec() * t.sample_rate() as f64;
                        if !t.output_failed {
                            t.last_error = None;
                        }
                    }
                    Err(e) => {
                        t.last_error = Some(e.to_string());
                        t.decoding = false;
                        t.playing = false;
                    }
                }
                continue;
            }
            if !active {
                sleep(Duration::from_millis(10));
                continue;
            }

            if out_pos >= out.len() {
                let consumed = (pos as usize).min(raw.len() / CHANNELS);
                raw.drain(..consumed * CHANNELS);
                pos -= consumed as f64;
                if raw.len() / CHANNELS < 2 && !eof {
                    let result = decoder.next_chunk(&mut raw);
                    if cancelled.load(Ordering::Acquire) {
                        break;
                    }
                    match result {
                        Ok(0) => {
                            eof = true;
                            // Hold the last frame only at true EOF. At packet
                            // boundaries the next packet provides the neighbour.
                            if raw.len() == CHANNELS {
                                raw.extend_from_within(..CHANNELS);
                            }
                        }
                        Ok(_) => {}
                        Err(e) => {
                            let mut t = lock(&shared.transport);
                            if t.epoch == epoch {
                                t.last_error = Some(format!("decode failed: {e}"));
                                t.decoding = false;
                            }
                            continue;
                        }
                    }
                }
                out.clear();
                out_pos = 0;
                batch_rate = read_rate(&shared);
                if resample_into(&raw, &mut pos, batch_rate, RESAMPLE_BATCH_FRAMES, &mut out) == 0 {
                    if eof {
                        let mut t = lock(&shared.transport);
                        if t.epoch == epoch {
                            t.decoding = false;
                        }
                    }
                    continue;
                }
            }
            let frames = {
                let t = lock(&shared.transport);
                if epoch != t.epoch {
                    continue;
                }
                ring.push_at_rate(&out[out_pos..], batch_rate)
            };
            if frames == 0 {
                sleep(Duration::from_millis(2));
            } else {
                out_pos += frames * CHANNELS;
            }
        }
    })?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};

    // Read through the blank line before cancelling. This synchronizes with
    // an actual pending request, without relying on a startup sleep.
    fn accept_request(listener: &TcpListener) -> (TcpStream, String) {
        listener.set_nonblocking(true).unwrap();
        let mut accepted = None;
        wait_until(|| match listener.accept() {
            Ok((socket, _)) => {
                accepted = Some(socket);
                true
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => false,
            Err(e) => panic!("accept: {e}"),
        });
        let socket = accepted.unwrap();
        socket.set_nonblocking(false).unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let mut input = BufReader::new(&socket);
        let mut request = String::new();
        while !request.ends_with("\r\n\r\n") {
            assert_ne!(input.read_line(&mut request).unwrap(), 0);
        }
        (socket, request)
    }

    fn assert_disconnected(mut socket: TcpStream) {
        match socket.read(&mut [0]) {
            Ok(0) => {}
            Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => {}
            result => panic!("cancelled proxy request still active: {result:?}"),
        }
    }

    #[test]
    fn replacement_release_and_shutdown_interrupt_stalled_probes() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let e = AudioEngine::new().unwrap();
        let start = || {
            let (tx, rx) = channel();
            let spec = AudioSourceSpec::http(&base, "offline", "test");
            e.controller.load(spec, false, Some(tx)).unwrap();
            rx
        };
        let mut reply = start();
        for _ in 0..3 {
            let (socket, _) = accept_request(&listener);
            // No response headers. The next load must run while this peer
            // stays open, and no abandoned socket may survive cancellation.
            let next = start();
            assert!(reply.recv_timeout(Duration::from_secs(2)).unwrap().is_err());
            assert_disconnected(socket);
            reply = next;
        }
        let (mut socket, _) = accept_request(&listener);
        socket
            .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\na")
            .unwrap();
        e.release_output();
        assert!(reply.recv_timeout(Duration::from_secs(2)).unwrap().is_err());
        assert_disconnected(socket);
        assert!(e.snapshot().last_error.is_none());

        let reply = start();
        let (mut socket, _) = accept_request(&listener);
        socket.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-9/10\r\nContent-Length: 10\r\n\r\na").unwrap();
        let before = std::time::Instant::now();
        e.shutdown();
        assert!(before.elapsed() < Duration::from_secs(2));
        assert!(reply.recv().unwrap().is_err());
        assert_disconnected(socket);
    }

    #[test]
    fn live_drop_interrupts_decoder_waiting_for_second_range() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let cancelled = Arc::new(AtomicBool::new(false));
        let token = cancelled.clone();
        let opener = std::thread::spawn(move || {
            let spec = AudioSourceSpec::http(&base, "offline", "wav");
            Decoder::open(source::open_cancellable(&spec, &token).unwrap(), None).unwrap()
        });
        let (mut first, _) = accept_request(&listener);
        let mut wav = crate::decoder::test_wav(200_000, 8000);
        let total = wav.byte_len().unwrap();
        let size = 256 * 1024;
        write!(first, "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-{}/{total}\r\nContent-Length: {size}\r\n\r\n", size - 1).unwrap();
        std::io::copy(&mut wav.by_ref().take(size), &mut first).unwrap();
        drop(first);
        let decoder = opener.join().unwrap();
        let e = AudioEngine::new().unwrap();
        let ring = Arc::new(SampleRing::new(2, RING_FRAMES));
        *lock(&e.shared.transport) = Transport {
            track: Some(decoder.info()),
            ring: Some(ring.clone()),
            decoding: true,
            playing: true,
            seek: Some(19.0),
            ..Default::default()
        };
        let decode =
            spawn_decode(decoder, ring.clone(), e.shared.clone(), cancelled.clone()).unwrap();
        let live = Live {
            cancelled,
            ring,
            decode: Some(decode),
            renderer: None,
        };
        let (mut second, request) = accept_request(&listener);
        assert!(request.contains(&format!("Range: bytes={size}-{}", total - 1)));
        write!(second, "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {size}-{}/{total}\r\nContent-Length: {}\r\n\r\na", total - 1, total - size).unwrap();
        let before = std::time::Instant::now();
        drop(live);
        assert!(before.elapsed() < Duration::from_secs(2));
        assert_disconnected(second);
        assert!(e.snapshot().last_error.is_none());
    }

    /// 引擎在没有音频设备的环境（CI）里也应该能构造出来——
    /// 真正的设备交互发生在 load 阶段，构造本身不该触碰硬件。
    #[test]
    fn engine_constructs_and_reports_default_state() {
        let e = AudioEngine::new().expect("engine");
        let s = e.snapshot();
        assert!(!s.playing);
        assert_eq!(s.volume, 1.0);
        assert!(s.track.is_none());
        assert!(s.last_error.is_none());
    }

    /// 未加载任何曲目时交还设备：不能 panic，且快照要回到「无曲目、未播放」。
    /// 这条命令存在的理由是独占模式要求端点空闲（见 AudioEngine::release_output），
    /// 所以「什么都不持有时调用它是安全的」必须钉住——用户可能在从没播过歌的
    /// 情况下打开又关掉独占开关。
    #[test]
    fn release_output_is_safe_without_a_loaded_track() {
        let e = AudioEngine::new().expect("engine");
        e.release_output();
        for _ in 0..50 {
            let s = e.snapshot();
            if !s.playing && !s.ended && !s.decoding && s.track.is_none() {
                return;
            }
            sleep(Duration::from_millis(10));
        }
        let s = e.snapshot();
        panic!(
            "release_output left stale state: playing={} ended={} decoding={} has_track={}",
            s.playing,
            s.ended,
            s.decoding,
            s.track.is_some()
        );
    }

    #[test]
    fn volume_clamps_and_is_visible_in_snapshot() {
        let e = AudioEngine::new().expect("engine");
        e.set_volume(0.42);
        /* 命令是异步的：给它一点时间穿过控制线程 */
        for _ in 0..50 {
            if (e.snapshot().volume - 0.42).abs() < 1e-6 {
                return;
            }
            sleep(Duration::from_millis(10));
        }
        panic!("volume not applied, got {}", e.snapshot().volume);
    }

    #[test]
    fn volume_out_of_range_is_clamped() {
        let e = AudioEngine::new().expect("engine");
        e.set_volume(5.0);
        sleep(Duration::from_millis(60));
        assert_eq!(e.snapshot().volume, 1.0);
        e.set_volume(-2.0);
        sleep(Duration::from_millis(60));
        assert_eq!(e.snapshot().volume, 0.0);
    }

    #[test]
    fn load_missing_file_reports_source_failed() {
        let e = AudioEngine::new().expect("engine");
        let r = e.load_blocking(
            AudioSourceSpec::file("D:/definitely/not/here/nope.mp3"),
            false,
        );
        match r {
            Err(AudioError::SourceFailed(_)) => {}
            other => panic!("expected SourceFailed, got {:?}", other),
        }
    }

    /* ---------- 变速（重采样）单测 ----------
       ★ 这些测的是 `resample_into` + 调用方的「跨批丢帧」组合——
         真正会出错的从来不是单批插值，而是**批与批之间**的接缝：
         位置没保留就会每批丢一帧（听感是规律的咔哒），
         丢帧算错就会整段漂移。所以用 `drain_batches` 复刻调用方逻辑。 */

    /// 复刻 `spawn_decode` 里「丢整帧 → 重采样」的批次循环（不含 ring/EOF）。
    fn drain_batches(src: &[f32], rate: f64, batch: usize) -> Vec<f32> {
        let mut raw = src.to_vec();
        let mut pos = 0.0f64;
        let mut out = Vec::new();
        let mut guard = 0;
        loop {
            guard += 1;
            assert!(guard < 10_000, "批次循环没有收敛");
            let drop_frames = pos.floor().max(0.0) as usize;
            if drop_frames > 0 {
                let n = (drop_frames * CHANNELS).min(raw.len());
                raw.drain(0..n);
                pos -= (n / CHANNELS) as f64;
            }
            if resample_into(&raw, &mut pos, rate, batch, &mut out) == 0 {
                break;
            }
        }
        out
    }

    /// 构造一段确定性的双声道斜坡信号（L = i，R = -i）
    fn ramp(frames: usize) -> Vec<f32> {
        let mut v = Vec::with_capacity(frames * CHANNELS);
        for i in 0..frames {
            v.push(i as f32);
            v.push(-(i as f32));
        }
        v
    }

    /// rate=1 必须**逐样本恒等**（原速播放不能因为引入重采样而变味）。
    /// ★ 末尾会少 1 帧：线性插值要用"下一帧"，源见底时就没有下一帧了
    ///   （1/48000 s = 20µs，听不出来，但断言必须写对，否则会误判成 bug）。
    #[test]
    fn resample_at_rate_one_is_bit_exact() {
        let src = ramp(200);
        for batch in [1usize, 7, 64, 8192] {
            let out = drain_batches(&src, 1.0, batch);
            assert_eq!(
                out.len(),
                src.len() - CHANNELS,
                "batch={} 帧数不一致",
                batch
            );
            assert_eq!(out[..], src[..out.len()], "batch={} rate=1 不是恒等", batch);
        }
    }

    /// rate=2 抽稀成一半、rate=0.5 插密成两倍（各允许末尾 1 帧的取整余量）。
    #[test]
    fn resample_scales_frame_count() {
        let frames = 400usize;
        let src = ramp(frames);
        let fast = drain_batches(&src, 2.0, 32);
        let slow = drain_batches(&src, 0.5, 32);
        let expect_fast = (frames as f64 / 2.0).round() as i64;
        let expect_slow = (frames as f64 / 0.5).round() as i64;
        assert!(
            (fast.len() as i64 / CHANNELS as i64 - expect_fast).abs() <= 1,
            "rate=2 帧数 {} 应约为 {}",
            fast.len() / CHANNELS,
            expect_fast
        );
        assert!(
            (slow.len() as i64 / CHANNELS as i64 - expect_slow).abs() <= 2,
            "rate=0.5 帧数 {} 应约为 {}",
            slow.len() / CHANNELS,
            expect_slow
        );
    }

    /// rate=0.5（拉长一倍）时相邻输出帧应是「原值 / 中点」交替 —— 线性插值生效。
    #[test]
    fn resample_half_rate_interpolates_midpoints() {
        let src = ramp(8);
        let out = drain_batches(&src, 0.5, 8192);
        /* L 声道：0, 0.5, 1, 1.5, 2 … */
        for k in 0..6 {
            let got = out[k * CHANNELS];
            let want = k as f32 * 0.5;
            assert!((got - want).abs() < 1e-4, "第 {} 帧 L={} 期望 {}", k, got, want);
        }
    }

    /// 跨批接缝不能丢帧/重复：小批量与大单批的**样本总数**必须一致。
    #[test]
    fn resample_batch_boundary_loses_nothing() {
        let src = ramp(500);
        let one = drain_batches(&src, 1.0, 100_000);
        for batch in [1usize, 3, 17, 101] {
            let many = drain_batches(&src, 1.0, batch);
            assert_eq!(
                many.len(),
                one.len(),
                "batch={} 的接缝丢了/多了样本",
                batch
            );
            assert_eq!(many, one, "batch={} 跨批结果与单批不一致", batch);
        }
    }

    /// 非法速率必须被夹到合法区间，并原样反映到 snapshot（前端据此显示）。
    #[test]
    fn rate_is_clamped_and_visible_in_snapshot() {
        let e = AudioEngine::new().expect("engine");
        assert_eq!(e.snapshot().rate, 1.0, "默认应为原速");

        e.set_rate(1.5);
        sleep(Duration::from_millis(60));
        assert!((e.snapshot().rate - 1.5).abs() < 1e-9);

        e.set_rate(99.0);
        sleep(Duration::from_millis(60));
        assert_eq!(e.snapshot().rate, MAX_RATE, "越界应夹到 MAX_RATE");

        e.set_rate(-1.0);
        sleep(Duration::from_millis(60));
        assert_eq!(e.snapshot().rate, MIN_RATE, "负数应夹到 MIN_RATE");

        /* ★ NaN/Inf 是最要命的一种「IPC 不可信输入」：不在这里挡掉，
           重采样器的 `pos += rate` 会立刻变 NaN，此后每帧都读不出数据，
           解码线程原地空转 = 永久静音。 */
        e.set_rate(f64::NAN);
        sleep(Duration::from_millis(60));
        assert_eq!(e.snapshot().rate, 1.0, "NaN 应回落到原速");

        e.set_rate(f64::INFINITY);
        sleep(Duration::from_millis(60));
        assert_eq!(e.snapshot().rate, 1.0, "Inf 应回落到原速");
    }

    fn wav_worker(frames: u32, rate: f64) -> (AudioEngine, Live) {
        let e = AudioEngine::new().unwrap();
        e.shared.rate_bits.store(rate.to_bits(), Ordering::Relaxed);
        let d = Decoder::open(crate::decoder::test_wav(frames, 8000), None).unwrap();
        let ring = Arc::new(SampleRing::new(2, RING_FRAMES));
        *lock(&e.shared.transport) = Transport {
            track: Some(d.info()),
            ring: Some(ring.clone()),
            decoding: true,
            playing: true,
            ..Default::default()
        };
        let cancelled = Arc::new(AtomicBool::new(false));
        let decode =
            Some(spawn_decode(d, ring.clone(), e.shared.clone(), cancelled.clone()).unwrap());
        (
            e,
            Live {
                cancelled,
                ring,
                decode,
                renderer: None,
            },
        )
    }

    fn wait_until(mut predicate: impl FnMut() -> bool) {
        let start = std::time::Instant::now();
        while !predicate() {
            assert!(start.elapsed() < Duration::from_secs(3), "worker timeout");
            sleep(Duration::from_millis(2));
        }
    }

    #[test]
    fn playback_clock_tracks_source_time_across_packets_rate_and_padding() {
        // Go through the real decoder, batches, EOF tail, queue and snapshot.
        // At fixed device frequency N source frames last N/rate output frames.
        for rate in [MIN_RATE, 0.5, 0.75, 1.0, 1.5, 2.0, MAX_RATE] {
            let (e, live) = wav_worker(4800, rate);
            wait_until(|| !e.snapshot().decoding);
            let s = e.snapshot();
            assert_eq!(s.last_error, None);
            assert_eq!(s.buffered_frames as f64, 4800.0 / rate);
            assert_eq!(s.position_sec, 0.0);
            assert_eq!(s.duration_sec, Some(0.6));
            let mut pending = FrameRuns::default();
            let mut block = [0.; 254];
            let mut sent = 0usize;
            let mut device_frames = 0usize;
            let mut padding = 0;
            while !e.snapshot().ended {
                let got =
                    lock(&e.shared.transport).render(&live.ring, &mut pending, padding, &mut block);
                let played = sent.min(device_frames.saturating_sub(padding));
                device_frames += block.len() / CHANNELS;
                let expected = played as f64 * rate / 8000.0;
                let s = e.snapshot();
                assert!(
                    (s.position_sec - expected).abs() < 1e-10,
                    "rate={rate} sent={sent}"
                );
                if got == 0 {
                    assert!(s.ended || padding > 0);
                    padding = 0;
                } else {
                    sent += got;
                    padding = 23;
                    assert!(!s.ended);
                }
                assert!(sent <= 19200);
            }
            assert_eq!(sent, s.buffered_frames);
            assert_eq!(e.snapshot().position_sec, 0.6);
            assert_eq!(e.snapshot().underruns, 0);
            drop(live);
        }
    }

    #[test]
    fn mixed_rates_silence_pause_and_eof_do_not_reprice_pending_audio() {
        let ring = SampleRing::new(2, 16);
        let mut t = Transport {
            playing: true,
            decoding: true,
            ..Default::default()
        };
        let mut pending = FrameRuns::default();
        let mut block = [7.; 8];
        t.render(&ring, &mut pending, 0, &mut block);
        assert_eq!(block, [0.; 8]);
        ring.push_at_rate(&[1.; 6], 0.5);
        ring.push_at_rate(&[2.; 6], 2.);
        t.render(&ring, &mut pending, 2, &mut block);
        assert_eq!(t.position_frames, 0.);
        assert_eq!(block, [1., 1., 1., 1., 1., 1., 2., 2.]);
        t.playing = false;
        t.render(&ring, &mut pending, 2, &mut block);
        assert_eq!(t.position_frames, 1.);
        assert_eq!(ring.available_frames(), 2);
        t.render(&ring, &mut pending, 0, &mut block);
        assert_eq!(t.position_frames, 3.5);
        t.playing = true;
        t.decoding = false;
        t.render(&ring, &mut pending, 1, &mut block);
        assert_eq!(t.position_frames, 3.5);
        t.render(&ring, &mut pending, 3, &mut block);
        assert_eq!(t.position_frames, 5.5);
        assert!(!t.ended);
        t.render(&ring, &mut pending, 4, &mut block);
        assert_eq!(t.position_frames, 7.5);
        assert!(t.ended);
    }

    #[test]
    fn seek_clears_full_queue_and_discards_old_decode_batch() {
        let (e, live) = wav_worker(32_000, MIN_RATE);
        wait_until(|| live.ring.available_frames() == RING_FRAMES);
        e.pause();
        e.seek(0.125);
        e.seek(3.5);
        wait_until(|| e.snapshot().position_sec == 3.5);
        assert_eq!(live.ring.available_frames(), 0);
        // This test attaches the decoder directly without a WASAPI device.
        lock(&e.shared.transport).playing = true;
        wait_until(|| !e.snapshot().decoding);
        assert_eq!(live.ring.available_frames(), 16_000);
        let mut first = [0.; 2];
        assert_eq!(live.ring.pop_into(&mut first), 1);
        assert_eq!(first, [28_000. / 32768.; 2]);
        e.seek(f64::NAN);
        e.seek(f64::MAX);
        wait_until(|| e.snapshot().position_sec == 4.);
        assert_eq!(live.ring.available_frames(), 0);
        let ring = live.ring.clone();
        drop(live);
        assert!(ring.is_closed());
    }

    #[test]
    fn concurrent_commands_shutdown_and_last_clone_join_cleanly() {
        let e = AudioEngine::new().unwrap();
        let mut workers = vec![];
        for n in 0..4 {
            let handle = e.clone();
            workers.push(std::thread::spawn(move || {
                for i in 0..40 {
                    if i % 10 == 0 {
                        handle.load_async(
                            AudioSourceSpec::file("D:/definitely/not/here/nope.mp3"),
                            true,
                        );
                    }
                    handle.set_volume(if n == 0 { f32::NAN } else { 0.25 });
                    handle.set_rate(0.5 + n as f64);
                    handle.seek(i as f64);
                    handle.pause();
                    handle.play();
                    handle.release_output();
                    assert!(handle.snapshot().volume.is_finite());
                }
            }));
        }
        for worker in workers {
            worker.join().unwrap();
        }
        e.release_output();
        e.set_volume(0.625);
        wait_until(|| e.snapshot().volume == 0.625);
        let s = e.snapshot();
        assert!(!s.playing && !s.ended && !s.decoding && s.track.is_none());
        assert_eq!(s.last_error, None);
        let clone = e.clone();
        let worker = std::thread::spawn(move || clone.shutdown());
        e.shutdown();
        worker.join().unwrap();
        assert!(lock(&e.controller.join).is_none());
        assert!(e
            .load_blocking(AudioSourceSpec::file("unused"), false)
            .is_err());

        let e = AudioEngine::new().unwrap();
        let weak = Arc::downgrade(&e.shared);
        let clone = e.clone();
        drop(e);
        clone.set_volume(0.75);
        wait_until(|| clone.snapshot().volume == 0.75);
        drop(clone);
        assert!(weak.upgrade().is_none());
    }

    #[test]
    fn poisoned_transport_and_settings_do_not_kill_control_loop() {
        let e = AudioEngine::new().unwrap();
        let _ = std::panic::catch_unwind(|| {
            let _t = lock(&e.shared.transport);
            let _eq = lock(&e.shared.eq);
            panic!("poison");
        });
        e.set_eq(EqSettings {
            enabled: true,
            gains_db: [f64::INFINITY; 10],
        });
        e.set_volume(0.5);
        wait_until(|| e.snapshot().volume == 0.5);
        assert!(e.eq_settings().enabled);
        assert_eq!(e.eq_settings().gains_db, [0.; 10]);
    }

    #[test]
    fn exact_half_speed_includes_last_frame_and_single_frame_sources() {
        for frames in [1, 400] {
            let (e, live) = wav_worker(frames, 0.5);
            wait_until(|| !e.snapshot().decoding);
            let n = frames as usize * 2;
            assert_eq!(live.ring.available_frames(), n);
            let mut block = vec![0.; n * CHANNELS];
            assert_eq!(live.ring.pop_into(&mut block), n);
            assert_eq!(block[n * 2 - 1], (frames - 1) as f32 / 32768.);
        }
    }

    #[test]
    fn failed_restart_does_not_terminate_decoder_or_claim_playback() {
        let (e, mut live) = wav_worker(4800, 1.0);
        wait_until(|| !e.snapshot().decoding);
        let bad = OutputConfig {
            channels: 0,
            ..Default::default()
        };
        restart_output(&e.shared, &mut live, &bad);
        assert!(!e.snapshot().playing);
        assert!(e.snapshot().last_error.is_some());
        assert!(!live.decode.as_ref().unwrap().is_finished());
        e.seek(0.25);
        wait_until(|| e.snapshot().position_sec == 0.25);
        assert!(e.snapshot().last_error.is_some());
        let mut slot = Some(live);
        teardown(&mut slot, &e.shared);
        let snap = e.snapshot();
        assert!(snap.track.is_none() && snap.last_error.is_none());
        assert_eq!(snap.position_sec, 0.);
    }

    #[test]
    fn release_and_replacement_cancel_pending_source_reads() {
        let e = AudioEngine::new().unwrap();
        let missing = AudioSourceSpec::file("D:/definitely/not/here/nope.mp3");
        e.load_async(missing.clone(), false);
        let old = lock(&e.controller.load_cancel).clone().unwrap();
        e.load_async(missing, false);
        let new = lock(&e.controller.load_cancel).clone().unwrap();
        assert!(source::check_cancelled(&old).is_err());
        assert!(source::check_cancelled(&new).is_ok());
        e.release_output();
        assert!(source::check_cancelled(&new).is_err());
    }
}
