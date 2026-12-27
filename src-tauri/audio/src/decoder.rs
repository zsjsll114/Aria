//! symphonia 解码封装。
//!
//! 输出的**统一格式**：交错 f32、立体声（2 声道）。
//! 归一化到立体声的理由：
//!   · 下游（EQ / 交叉混音 / 输出）只处理一种布局，分支少、不易错；
//!   · 单声道源在立体声设备上本来就要复制（否则只有左耳有声音）；
//!   · 5.1 等多余声道在音乐场景里没有意义，直接取前两个。
//! 采样率**不做**统一：保留源采样率，交给输出层决定是重采样还是 autoconvert
//! （独占模式下 44100 源直通设备才是 bit-perfect，统一到 48000 反而破坏它）。
//!
//! 错误语义：解码中途遇到坏包（`DecodeError`）跳过继续，只有**结构性失败**
//! （容器损坏 / IO 断开）才向上抛。在线流偶尔有坏帧，跳过是正确行为。

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;

use symphonia::core::audio::{SampleBuffer, SignalSpec};
use symphonia::core::codecs::{Decoder as SymphoniaDecoder, DecoderOptions};
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::{MediaSource, MediaSourceStream, MediaSourceStreamOptions};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

use crate::error::{AudioError, Result};
use crate::source::ByteStream;

/// symphonia 需要一个 `MediaSource`：
/// 我们的 `ByteStream` 已经满足 Read + Seek + Send，这里做一层薄适配。
struct StreamAdapter(Box<dyn ByteStream>);

impl std::io::Read for StreamAdapter {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        self.0.read(buf)
    }
}
impl std::io::Seek for StreamAdapter {
    fn seek(&mut self, pos: std::io::SeekFrom) -> std::io::Result<u64> {
        self.0.seek(pos)
    }
}
impl MediaSource for StreamAdapter {
    fn is_seekable(&self) -> bool {
        self.0.is_seekable()
    }
    fn byte_len(&self) -> Option<u64> {
        self.0.byte_len()
    }
}

/// 一首曲目的基本参数（加载时就能拿到，供 UI 与时钟使用）。
#[derive(Debug, Clone)]
pub struct TrackInfo {
    pub sample_rate: u32,
    pub channels: usize,
    /// 秒；容器未声明帧数时为 None（例如部分 chunked 流）——此时 UI 应显示"直播式"进度
    pub duration_sec: Option<f64>,
    /// 解码器认定的编码名（诊断用）
    pub codec: String,
}

pub struct Decoder {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn SymphoniaDecoder>,
    track_id: u32,
    /// 复用缓冲：避免每帧分配（解码是热路径）
    sample_buf: Option<SampleBuffer<f32>>,
    pub sample_rate: u32,
    pub channels: usize,
    /// 已完成解码的帧数（用于把「当前位置」换算成秒）
    decoded_frames: u64,
    /// 容器声明的总帧数
    total_frames: Option<u64>,
    /// 解码器标识（诊断：确认走的是 mp3 还是 aac 分支）
    codec_name: String,
    exact_length: bool,
    frames_per_tick: f64,
    seek_target: Option<u64>,
    at_end: bool,
    failed: bool,
}

fn interleave_buffer(
    slot: &mut Option<SampleBuffer<f32>>,
    frames: usize,
    spec: SignalSpec,
) -> Result<&mut SampleBuffer<f32>> {
    // SampleBuffer capacity counts samples. Later packets may have more
    // frames or channels than the packet that created the buffer.
    let required = frames
        .checked_mul(spec.channels.count())
        .filter(|&n| (1..=16_777_216).contains(&n))
        .ok_or_else(|| AudioError::SourceFailed("invalid PCM packet size".into()))?;
    if slot.as_ref().is_some_and(|b| b.capacity() < required) {
        *slot = None;
    }
    Ok(slot.get_or_insert_with(|| SampleBuffer::new(frames as u64, spec)))
}

impl Decoder {
    /// 打开一个音频源并完成探测。返回的 Decoder 已就绪，可以直接 `next_chunk`。
    pub fn open(stream: Box<dyn ByteStream>, hint_path: Option<&Path>) -> Result<Self> {
        if stream.byte_len() == Some(0) {
            return Err(AudioError::SourceFailed("empty audio stream".into()));
        }
        // Some malformed container headers trigger assertions in Symphonia.
        catch_unwind(AssertUnwindSafe(|| Self::probe(stream, hint_path)))
            .unwrap_or_else(|_| Err(AudioError::SourceFailed("invalid audio container".into())))
    }

    fn probe(mut stream: Box<dyn ByteStream>, hint_path: Option<&Path>) -> Result<Self> {
        // The RIFF reader constructs TimeBase before exposing CodecParameters
        // and asserts on zero rates. Reject bad canonical WAV headers first.
        if stream.is_seekable() && stream.byte_len().is_some_and(|n| n >= 36) {
            let mut header = [0; 36];
            stream.read_exact(&mut header)?;
            stream.rewind()?;
            if &header[..4] == b"RIFF" && &header[8..16] == b"WAVEfmt " {
                let rate = u32::from_le_bytes([header[24], header[25], header[26], header[27]]);
                let channels = u16::from_le_bytes([header[22], header[23]]);
                if !(1..=crate::MAX_SAMPLE_RATE).contains(&rate) || !(1..=32).contains(&channels) {
                    return Err(AudioError::SourceFailed("invalid WAV geometry".into()));
                }
            }
        }
        let mss = MediaSourceStream::new(
            Box::new(StreamAdapter(stream)),
            MediaSourceStreamOptions::default(),
        );

        let mut hint = Hint::new();
        if let Some(p) = hint_path {
            if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                /* 扩展名提示能显著提速探测（MP4/FLAC 靠魔数，MP3 靠帧同步较慢）。
                   注意只是「提示」：探测失败时会退化成扫描，不改变正确性。 */
                hint.with_extension(ext);
            }
        }

        let probed = symphonia::default::get_probe()
            .format(
                &hint,
                mss,
                &FormatOptions {
                    enable_gapless: true,
                    ..Default::default()
                },
                &MetadataOptions::default(),
            )
            .map_err(|e| {
                AudioError::SourceFailed(format!("probe failed (unrecognized container): {:?}", e))
            })?;

        let format = probed.format;
        let track = format
            .default_track()
            .or_else(|| format.tracks().first())
            .ok_or_else(|| AudioError::SourceFailed("no audio track in container".into()))?;

        let track_id = track.id;
        let codec_params = track.codec_params.clone();
        let sample_rate = codec_params
            .sample_rate
            .ok_or_else(|| AudioError::SourceFailed("track declares no sample rate".into()))?;
        let channels = codec_params.channels.map(|c| c.count()).unwrap_or(2);
        if !(1..=crate::MAX_SAMPLE_RATE).contains(&sample_rate)
            || !(1..=32).contains(&channels)
            || codec_params
                .max_frames_per_packet
                .is_some_and(|n| n > 16_777_216 / channels as u64)
        {
            return Err(AudioError::SourceFailed("invalid audio geometry".into()));
        }
        let frames_per_tick = match codec_params.time_base {
            Some(tb) if tb.numer == 0 || tb.denom == 0 => {
                return Err(AudioError::SourceFailed("invalid time base".into()))
            }
            Some(tb) => tb.numer as f64 * sample_rate as f64 / tb.denom as f64,
            None => 1.0,
        };
        let total_frames = codec_params
            .n_frames
            .filter(|&n| n > 0)
            .map(|n| (n as f64 * frames_per_tick).round() as u64);
        let exact_length = symphonia::default::get_codecs()
            .get_codec(codec_params.codec)
            .is_some_and(|c| c.short_name.starts_with("pcm_"));

        let decoder = symphonia::default::get_codecs()
            .make(&codec_params, &DecoderOptions::default())
            .map_err(|e| AudioError::SourceFailed(format!("no decoder for codec: {:?}", e)))?;

        let codec_name = format!("{:?}", codec_params.codec);

        Ok(Self {
            format,
            decoder,
            track_id,
            sample_buf: None,
            sample_rate,
            channels,
            decoded_frames: 0,
            total_frames,
            codec_name,
            exact_length,
            frames_per_tick,
            seek_target: None,
            at_end: false,
            failed: false,
        })
    }

    pub fn info(&self) -> TrackInfo {
        TrackInfo {
            sample_rate: self.sample_rate,
            channels: self.channels,
            /* ★ duration 只有在容器声明了 n_frames 时才给。
               给不出就是 None —— 绝不能编一个值：前端拿它画进度条、
               automix 拿它判断"歌尾还剩多久"，一个假的时长比没有更危险
               （原 JS 实现踩过的坑：duration=Infinity 时整个 ARM 判定失效）。 */
            duration_sec: self
                .total_frames
                .map(|n| n as f64 / self.sample_rate.max(1) as f64),
            codec: self.codec_name.clone(),
        }
    }

    /// 解出下一块**立体声交错 f32**，追加到 `out`。
    /// 返回新增的样本数；返回 0 表示解码结束（正常 EOF）。
    pub fn next_chunk(&mut self, out: &mut Vec<f32>) -> Result<usize> {
        let before = out.len();
        let result = self.guarded(|d| d.decode_packet(out));
        if result.is_err() {
            out.truncate(before);
        }
        result
    }

    // Never reuse a third-party decoder after it unwound mid-packet.
    fn guarded<T>(&mut self, f: impl FnOnce(&mut Self) -> Result<T>) -> Result<T> {
        if !self.failed {
            match catch_unwind(AssertUnwindSafe(|| f(self))) {
                Ok(result) => return result,
                Err(_) => self.failed = true,
            }
        }
        Err(AudioError::SourceFailed("invalid decoder state".into()))
    }

    fn decode_packet(&mut self, out: &mut Vec<f32>) -> Result<usize> {
        if self.at_end {
            return Ok(0);
        }
        // Bound work on corrupt packets, empty pre-roll and unrelated tracks.
        for _ in 0..1024 {
            let packet = match self.format.next_packet() {
                Ok(p) => p,
                Err(symphonia::core::errors::Error::IoError(ref e))
                    if e.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    if self.exact_length
                        && self.total_frames.is_some_and(|n| self.decoded_frames < n)
                    {
                        return Err(AudioError::SourceFailed("truncated PCM stream".into()));
                    }
                    self.at_end = true;
                    return Ok(0);
                }
                Err(symphonia::core::errors::Error::ResetRequired) => {
                    return Err(AudioError::SourceFailed(
                        "audio format changed mid-stream".into(),
                    ));
                }
                Err(e) => return Err(AudioError::from(e)),
            };

            if packet.track_id() != self.track_id {
                continue;
            }

            let decoded = match self.decoder.decode(&packet) {
                Ok(d) => d,
                Err(symphonia::core::errors::Error::DecodeError(_)) => {
                    /* 坏帧跳过：在线流偶发，跳过比整首失败正确得多 */
                    continue;
                }
                Err(e) => return Err(AudioError::from(e)),
            };

            /* ★ 顺序很重要：`copy_interleaved_ref` 会**移动** decoded，
               之后不能再读 decoded.spec()（AudioBufferRef 不是 Copy）。
               所以先把声道数取出来备用。 */
            let spec = *decoded.spec();
            let src_channels = spec.channels.count();
            if src_channels == 0 || spec.rate == 0 || spec.rate != self.sample_rate {
                return Err(AudioError::SourceFailed(
                    "invalid or changed audio format".into(),
                ));
            }
            let frames = decoded.frames();
            if self.exact_length
                && (packet.dur() as f64 * self.frames_per_tick).round() as usize > frames
            {
                return Err(AudioError::SourceFailed("truncated PCM packet".into()));
            }
            if frames == 0 {
                continue;
            }
            // Accurate seek lands on an earlier packet. Decode the pre-roll
            // for codec state, but never expose it to the playback queue.
            let skip = self.seek_target.map_or(0, |target| {
                (target.saturating_sub(packet.ts()) as f64 * self.frames_per_tick).round() as usize
            });
            if skip >= frames {
                continue;
            }
            self.seek_target = None;
            let sb = interleave_buffer(&mut self.sample_buf, frames, spec)?;
            sb.copy_interleaved_ref(decoded);
            let before = out.len();
            mixdown_to_stereo(&sb.samples()[skip * src_channels..], src_channels, out);
            self.channels = src_channels;
            self.decoded_frames = self.decoded_frames.saturating_add((frames - skip) as u64);
            return Ok(out.len() - before);
        }
        Err(AudioError::SourceFailed(
            "no decodable audio after 1024 packets".into(),
        ))
    }

    pub fn seek(&mut self, sec: f64) -> Result<()> {
        if !sec.is_finite() || self.sample_rate == 0 {
            return Err(AudioError::SourceFailed("invalid seek".into()));
        }
        self.guarded(|d| d.seek_inner(sec.max(0.0)))
    }

    fn seek_inner(&mut self, sec: f64) -> Result<()> {
        if let Some(end) = self.total_frames {
            if sec >= end as f64 / self.sample_rate as f64 {
                self.decoded_frames = end;
                self.at_end = true;
                self.seek_target = None;
                return Ok(());
            }
        }
        if sec > u32::MAX as f64 {
            return Err(AudioError::SourceFailed("seek out of bounds".into()));
        }
        /* Time::new(seconds, frac) —— frac 是 f64 的小数秒，
           这里传的是**秒**不是纳秒（别被 *_1e9 的乘子骗了）。 */
        let t = Time::new(sec as u64, sec.fract());
        let seeked = self
            .format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time: t,
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|e| AudioError::SourceFailed(format!("seek failed: {:?}", e)))?;
        /* 编码器内部有预测状态（如 MP3 的 bit reservoir），seek 必须重置 */
        self.decoder.reset();
        self.at_end = false;
        self.seek_target = Some(seeked.required_ts);
        self.decoded_frames = (seeked.required_ts as f64 * self.frames_per_tick).round() as u64;
        Ok(())
    }

    /// 当前解码位置（秒）。注意这是**解码位置**，比扬声器实际出声要靠前
    /// （中间还隔着 ring buffer 与设备缓冲）——时钟补偿在 engine 层做。
    pub fn position_sec(&self) -> f64 {
        self.decoded_frames as f64 / self.sample_rate.max(1) as f64
    }
}

/// 任意声道数 → 立体声交错。
/// 单声道复制成左右；多声道取前两个（左右主声道）。
fn mixdown_to_stereo(src: &[f32], src_channels: usize, out: &mut Vec<f32>) {
    if src_channels == 0 {
        return;
    }
    let frames = src.len() / src_channels;
    out.reserve(frames * 2);
    match src_channels {
        0 => {}
        1 => {
            for &v in src {
                out.push(v);
                out.push(v);
            }
        }
        2 => out.extend_from_slice(&src[..frames * 2]),
        n => {
            for f in 0..frames {
                let base = f * n;
                out.push(src[base]);
                out.push(src[base + 1]);
            }
        }
    }
}

#[cfg(test)]
impl ByteStream for std::io::Cursor<Vec<u8>> {
    fn byte_len(&self) -> Option<u64> {
        Some(self.get_ref().len() as u64)
    }
    fn is_seekable(&self) -> bool {
        true
    }
}

#[cfg(test)]
pub(crate) fn test_wav(frames: u32, rate: u32) -> Box<dyn ByteStream> {
    use std::io::Cursor;
    let mut bytes = b"RIFF".to_vec();
    bytes.extend((36 + frames * 2).to_le_bytes());
    bytes.extend(b"WAVEfmt ");
    bytes.extend(16u32.to_le_bytes());
    bytes.extend([1, 0, 1, 0]);
    bytes.extend(rate.to_le_bytes());
    bytes.extend(rate.saturating_mul(2).to_le_bytes());
    bytes.extend([2, 0, 16, 0]);
    bytes.extend(b"data");
    bytes.extend((frames * 2).to_le_bytes());
    for i in 0..frames {
        bytes.extend((i as i16).to_le_bytes());
    }
    Box::new(Cursor::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixdown_mono_duplicates_to_both_channels() {
        let mut out = Vec::new();
        mixdown_to_stereo(&[0.1, 0.2, 0.3], 1, &mut out);
        assert_eq!(out, vec![0.1, 0.1, 0.2, 0.2, 0.3, 0.3]);
    }

    #[test]
    fn mixdown_stereo_passthrough() {
        let mut out = Vec::new();
        mixdown_to_stereo(&[0.1, -0.1, 0.2, -0.2], 2, &mut out);
        assert_eq!(out, vec![0.1, -0.1, 0.2, -0.2]);
    }

    #[test]
    fn mixdown_51_takes_front_pair() {
        let mut out = Vec::new();
        /* 一帧 6 声道，取前两个 */
        mixdown_to_stereo(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], 6, &mut out);
        assert_eq!(out, vec![1.0, 2.0]);
    }

    #[test]
    fn mixdown_ignores_partial_trailing_frame() {
        /* 声道数不能整除时，尾部的半个帧必须被丢掉，不能错位 */
        let mut out = Vec::new();
        mixdown_to_stereo(&[1.0, 2.0, 3.0, 4.0, 5.0], 2, &mut out);
        assert_eq!(out, vec![1.0, 2.0, 3.0, 4.0]);
    }

    #[test]
    fn seek_trims_packet_preroll_and_clamps_end() {
        let mut d = Decoder::open(test_wav(4000, 8000), None).unwrap();
        assert_eq!(d.info().duration_sec, Some(0.5));
        assert!(d.seek(f64::NAN).is_err());
        assert!(d.seek(f64::INFINITY).is_err());
        d.seek(0.125).unwrap();
        let mut samples = vec![];
        while d.next_chunk(&mut samples).unwrap() > 0 {}
        assert_eq!(samples.len(), 3000 * 2);
        assert_eq!(samples[0], 1000.0 / 32768.0);
        assert_eq!(d.position_sec(), 0.5);
        d.seek(f64::MAX).unwrap();
        assert_eq!(d.next_chunk(&mut samples).unwrap(), 0);
        d.seek(-1.0).unwrap();
        assert!(d.next_chunk(&mut samples).unwrap() > 0);
    }

    #[test]
    fn rejects_invalid_geometry_empty_and_truncated_streams() {
        use std::io::Cursor;
        let mut output = vec![1.0];
        mixdown_to_stereo(&[1., 2.], 0, &mut output);
        mixdown_to_stereo(&[1., 2.], usize::MAX, &mut output);
        assert_eq!(output, [1.0]);
        assert!(Decoder::open(Box::new(Cursor::new(vec![])), None).is_err());
        for rate in [0, u32::MAX] {
            assert!(Decoder::open(test_wav(4, rate), None).is_err());
        }
        let mut wav = vec![];
        test_wav(4000, 8000).read_to_end(&mut wav).unwrap();
        wav.truncate(200);
        if let Ok(mut d) = Decoder::open(Box::new(Cursor::new(wav)), None) {
            assert!(d.next_chunk(&mut output).is_err());
            assert_eq!(output, [1.0]);
        }
    }

    #[test]
    fn interleave_buffer_grows_for_larger_multichannel_packets() {
        use symphonia::core::audio::Channels;
        let mono = SignalSpec::new(48000, Channels::FRONT_LEFT);
        let stereo = SignalSpec::new(48000, Channels::FRONT_LEFT | Channels::FRONT_RIGHT);
        let mut buf = None;
        assert_eq!(interleave_buffer(&mut buf, 1, mono).unwrap().capacity(), 1);
        assert_eq!(
            interleave_buffer(&mut buf, 1024, stereo)
                .unwrap()
                .capacity(),
            2048
        );
        assert_eq!(
            interleave_buffer(&mut buf, 32, mono).unwrap().capacity(),
            2048
        );
        assert!(interleave_buffer(&mut buf, usize::MAX, stereo).is_err());
    }
}
