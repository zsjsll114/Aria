//! 音频源：把「从哪儿读字节」从解码逻辑里隔离出来。
//!
//! 两条来源，最终都表现为一个 `Read + Seek` 的字节流：
//!   · `File` —— 本地音乐 / 已落盘的在线缓存（`cache/audio/<id>.mp3`）
//!   · `Http` —— 在线流，走本机后端代理 `/api/audio/stream?url=&songId=`
//!
//! ★ 为什么在线流也要让 Rust 读**本机**代理而不是直连上游：
//!   取链、Referer 防盗链、QQ 系 CDN 的 TLS 风控、CORS，全部已经在 Python
//!   后端处理完了（server.py `_handle_audio_stream` 还顺带落盘缓存 + 支持
//!   Range 续传）。Rust 侧直连上游等于把这一整套重新实现一遍，而且会绕过
//!   缓存、把同一首歌下载两次。走 127.0.0.1 是零音源特定逻辑的唯一解。
//!
//! 在线流优先按 256 KB 分块走 HTTP Range + 有界 LRU 缓存（上限 8 MB）流式读取，
//! 首播无需等待整曲下完；遇到忽略 Range 或未知总长的响应时自动回退整曲内存模式。

use std::collections::{BTreeMap, VecDeque};
use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::error::{AudioError, Result};

/// 音频来源描述。前端只需要给出这个，不关心底下怎么读。
#[derive(Debug, Clone)]
pub enum AudioSourceSpec {
    /// 本地文件路径。也覆盖「本地音乐」与「已完整落盘的在线缓存」。
    File(PathBuf),
    /// 在线流：交给本机后端代理拉取（含 Range 透传）。
    /// `song_id` 同时用作后端缓存键，必须与实际播放链一致，否则会重复下载。
    Http { url: String, song_id: String, base: String },
}

impl AudioSourceSpec {
    pub fn file<P: AsRef<Path>>(p: P) -> Self {
        AudioSourceSpec::File(p.as_ref().to_path_buf())
    }

    /// 构造在线流来源。`base` 形如 `http://127.0.0.1:8001`。
    pub fn http(base: &str, raw_url: &str, song_id: &str) -> Self {
        AudioSourceSpec::Http {
            url: raw_url.to_string(),
            song_id: song_id.to_string(),
            base: base.trim_end_matches('/').to_string(),
        }
    }

    /// 供日志/诊断用的短描述（不含完整外链，避免把防盗链参数写进日志）。
    pub fn label(&self) -> String {
        match self {
            AudioSourceSpec::File(p) => format!("file:{}", p.display()),
            AudioSourceSpec::Http { song_id, .. } => format!("http:song={}", song_id),
        }
    }
}

/// 统一的字节流接口。
/// ★ 必须凑齐 `Read + Seek + Send + Sync` 四个 bound：symphonia 的
///   `MediaSource` 要求 `Send + Sync`（它的探测/解码可能跨线程持有），
///   少一个 Sync 就会在 `impl MediaSource` 那一行报错，而错误信息指向
///   "dyn ByteStream cannot be shared"，很容易误判成自己的实现有问题。
pub trait ByteStream: Read + Seek + Send + Sync {
    /// 总字节数；未知（chunked 无长度）时返回 None。
    fn byte_len(&self) -> Option<u64>;
    /// 是否支持随机访问。不支持时 symphonia 会退化为顺序解码，seek 由上层模拟。
    fn is_seekable(&self) -> bool;
}

/* ---------------- 本地文件 ---------------- */

pub struct FileStream {
    file: File,
    len: u64,
    pos: u64,
}

impl FileStream {
    pub fn open(path: &Path) -> Result<Self> {
        let file = File::open(path)
            .map_err(|e| AudioError::SourceFailed(format!("open {}: {}", path.display(), e)))?;
        let meta = file.metadata()?;
        let len = meta.len();
        if !meta.is_file() || len == 0 {
            return Err(AudioError::SourceFailed(
                "empty or non-regular audio file".into(),
            ));
        }
        Ok(Self { file, len, pos: 0 })
    }
}

impl Read for FileStream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let want = self.len.saturating_sub(self.pos).min(buf.len() as u64) as usize;
        let n = self.file.read(&mut buf[..want])?;
        self.pos += n as u64;
        if n == 0 && want != 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "audio file truncated",
            ));
        }
        Ok(n)
    }
}

impl Seek for FileStream {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        self.pos = self
            .file
            .seek(SeekFrom::Start(bounded_seek(pos, self.pos, self.len)))?;
        Ok(self.pos)
    }
}

impl ByteStream for FileStream {
    fn byte_len(&self) -> Option<u64> {
        Some(self.len)
    }
    fn is_seekable(&self) -> bool {
        true
    }
}

/* ---------------- 在线流（本机代理，分块 Range + 有界 LRU 缓存） ---------------- */

const CHUNK_SIZE: usize = 256 * 1024;
const MAX_CACHED_CHUNKS: usize = 32; // 32 * 256 KB = 8 MB 硬上限

// Same maximum as server.py _MAX_AUDIO. Never reserve a remote length up front.
const MAX_AUDIO: u64 = 1024 * 1024 * 1024;

// ureq's blocking call cannot be interrupted while waiting for headers. Keep
// ownership of the loopback socket on the calling thread, including during
// decoder seeks. Short timeouts poll cancellation without retrying the GET.
struct ProxySocket {
    socket: TcpStream,
    cancelled: Arc<AtomicBool>,
    deadline: Instant,
}

impl Read for ProxySocket {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        loop {
            ensure_active(&self.cancelled)?;
            if Instant::now() >= self.deadline {
                return Err(io::ErrorKind::TimedOut.into());
            }
            match self.socket.read(buf) {
                Err(e)
                    if matches!(
                        e.kind(),
                        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
                    ) =>
                {
                    continue
                }
                result => return result,
            }
        }
    }
}

fn ensure_active(cancelled: &AtomicBool) -> io::Result<()> {
    if cancelled.load(Ordering::Acquire) {
        // Interrupted would be retried indefinitely by read_exact.
        return Err(io::Error::new(
            io::ErrorKind::ConnectionAborted,
            "load cancelled",
        ));
    }
    Ok(())
}

struct ProxyResponse {
    head: ureq::Response,
    body: Box<dyn Read + Send + Sync>,
}

fn request_range(
    target: &str,
    start: u64,
    end: u64,
    probe: bool,
    cancelled: &Arc<AtomicBool>,
) -> Result<ProxyResponse> {
    check_cancelled(cancelled)?;
    // Only the local proxy is a transport endpoint. Never resolve an upstream
    // host or include the signed query string in transport errors.
    let invalid = || AudioError::SourceFailed("invalid audio proxy".into());
    let (host, path) = target
        .strip_prefix("http://")
        .and_then(|s| s.split_once('/'))
        .ok_or_else(invalid)?;
    let addr: SocketAddr = match host.strip_prefix("localhost:") {
        Some(port) => ([127, 0, 0, 1], port.parse::<u16>().map_err(|_| invalid())?).into(),
        None => host.parse().map_err(|_| invalid())?,
    };
    if !addr.ip().is_loopback() || target.chars().any(char::is_control) {
        return Err(invalid());
    }
    let mut socket = TcpStream::connect_timeout(&addr, Duration::from_millis(300))?;
    socket.set_read_timeout(Some(Duration::from_millis(80)))?;
    socket.set_write_timeout(Some(Duration::from_millis(300)))?;
    check_cancelled(cancelled)?;
    // HTTP/1.0 asks the proxy to delimit unknown-length bodies by closing.
    let marker = if probe {
        "X-Aria-Range-Probe: 1\r\n"
    } else {
        ""
    };
    let request = format!(
        "GET /{path} HTTP/1.0\r\nHost: {host}\r\nRange: bytes={start}-{end}\r\n{marker}Connection: close\r\n\r\n"
    );
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut remaining = request.as_bytes();
    while !remaining.is_empty() {
        check_cancelled(cancelled)?;
        if Instant::now() >= deadline {
            return Err(io::Error::from(io::ErrorKind::TimedOut).into());
        }
        let n = socket.write(remaining)?;
        if n == 0 {
            return Err(io::Error::from(io::ErrorKind::WriteZero).into());
        }
        remaining = &remaining[n..];
    }
    parse_proxy_response(BufReader::new(ProxySocket {
        socket,
        cancelled: cancelled.clone(),
        deadline,
    }))
}

fn parse_proxy_response(mut reader: impl BufRead + Send + Sync + 'static) -> Result<ProxyResponse> {
    let mut headers = String::new();
    let mut limited = reader.by_ref().take(64 * 1024);
    loop {
        let n = limited.read_line(&mut headers)?;
        if n == 0 || !headers.ends_with("\r\n") {
            return Err(invalid_bounds());
        }
        if n == 2 {
            break;
        }
    }
    let head: ureq::Response = headers.parse().map_err(|_| invalid_bounds())?;
    // Transfer-Encoding is invalid for our HTTP/1.0 requests. Never pass
    // encoded framing bytes to the decoder as audio.
    if head.has("Transfer-Encoding") {
        return Err(invalid_bounds());
    }
    let length = head
        .header("Content-Length")
        .map(|s| decimal(s.trim()))
        .transpose()?;
    Ok(ProxyResponse {
        head,
        body: Box::new(reader.take(length.unwrap_or(MAX_AUDIO + 1))),
    })
}

struct RangeCache {
    target: String,
    total: u64,
    chunk_size: usize,
    max_chunks: usize,
    chunks: BTreeMap<u64, Vec<u8>>,
    lru: VecDeque<u64>,
}

impl RangeCache {
    fn new(target: String, total: u64, first_chunk: Vec<u8>) -> Self {
        let mut cache = Self {
            target,
            total,
            chunk_size: CHUNK_SIZE,
            max_chunks: MAX_CACHED_CHUNKS,
            chunks: BTreeMap::new(),
            lru: VecDeque::new(),
        };
        cache.insert(0, first_chunk);
        cache
    }

    fn touch(&mut self, idx: u64) {
        if let Some(pos) = self.lru.iter().position(|&k| k == idx) {
            self.lru.remove(pos);
        }
        self.lru.push_back(idx);
    }

    fn insert(&mut self, idx: u64, data: Vec<u8>) {
        self.chunks.insert(idx, data);
        self.touch(idx);
        while self.chunks.len() > self.max_chunks {
            if let Some(evict) = self.lru.pop_front() {
                self.chunks.remove(&evict);
            } else {
                break;
            }
        }
    }

    fn expected_chunk_len(&self, idx: u64) -> Option<usize> {
        let start = idx.checked_mul(self.chunk_size as u64)?;
        if start >= self.total {
            return None;
        }
        Some(self.total.saturating_sub(start).min(self.chunk_size as u64) as usize)
    }

    fn get_or_fetch(&mut self, idx: u64, cancelled: &Arc<AtomicBool>) -> io::Result<&[u8]> {
        if self.chunks.contains_key(&idx) {
            self.touch(idx);
            return Ok(self.chunks.get(&idx).expect("checked contains_key"));
        }
        let start = idx
            .checked_mul(self.chunk_size as u64)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "chunk offset overflow"))?;
        let expect_len = self
            .expected_chunk_len(idx)
            .ok_or_else(|| io::Error::new(io::ErrorKind::UnexpectedEof, "chunk past EOF"))?;
        let end = start + expect_len as u64 - 1;
        let resp = request_range(&self.target, start, end, false, cancelled)
            .map_err(|e| io::Error::new(io::ErrorKind::Other, e.to_string()))?;
        let data = read_exact_range_chunk(resp, start, end, self.total, cancelled)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
        ensure_active(cancelled)?;
        if data.len() != expect_len {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "range chunk size mismatch",
            ));
        }
        self.insert(idx, data);
        Ok(self.chunks.get(&idx).expect("inserted chunk"))
    }
}

enum HttpBackend {
    Memory(Vec<u8>),
    Range(RangeCache),
}

/// 通过本机后端读取在线音频。
///
/// 优先使用 256 KB 分块 Range 请求与 8 MB 有界 LRU 缓存（首播不必等整曲下载，
/// Seek 仅按需拉取目标块）；若后端忽略 Range 或返回未知总长，则回退为整曲内存模式。
pub struct HttpStream {
    cancelled: Arc<AtomicBool>,
    backend: HttpBackend,
    pos: u64,
    len: u64,
}

fn bounded_seek(pos: SeekFrom, current: u64, len: u64) -> u64 {
    match pos {
        SeekFrom::Start(n) => n,
        SeekFrom::End(n) => len.saturating_add_signed(n),
        SeekFrom::Current(n) => current.saturating_add_signed(n),
    }
    .min(len)
}

fn invalid_bounds() -> AudioError {
    AudioError::SourceFailed("invalid or incomplete audio response".into())
}

fn decimal(s: &str) -> Result<u64> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return Err(invalid_bounds());
    }
    s.parse().map_err(|_| invalid_bounds())
}

fn parse_content_range(range: &str) -> Result<(u64, u64, Option<u64>)> {
    let (unit, span) = range
        .trim()
        .split_once(char::is_whitespace)
        .ok_or_else(invalid_bounds)?;
    if !unit.eq_ignore_ascii_case("bytes") {
        return Err(invalid_bounds());
    }
    let (bounds, total_str) = span
        .trim_start()
        .split_once('/')
        .ok_or_else(invalid_bounds)?;
    let (start_str, last_str) = bounds.split_once('-').ok_or_else(invalid_bounds)?;
    let start = decimal(start_str)?;
    let last = decimal(last_str)?;
    if last < start {
        return Err(invalid_bounds());
    }
    let total = if total_str == "*" {
        None
    } else {
        let t = decimal(total_str)?;
        if t == 0 || t > MAX_AUDIO || last >= t {
            return Err(invalid_bounds());
        }
        Some(t)
    };
    Ok((start, last, total))
}

fn read_exact_range_chunk(
    response: ProxyResponse,
    expect_start: u64,
    expect_end: u64,
    expect_total: u64,
    cancelled: &AtomicBool,
) -> Result<Vec<u8>> {
    let resp = response.head;
    if resp.status() != 206 {
        return Err(invalid_bounds());
    }
    let lengths = resp.all("Content-Length");
    let ranges = resp.all("Content-Range");
    if lengths.len() > 1
        || ranges.len() != 1
        || (!lengths.is_empty() && resp.header("Transfer-Encoding").is_some())
    {
        return Err(invalid_bounds());
    }
    let (start, last, total) = parse_content_range(ranges[0])?;
    if start != expect_start || last != expect_end || total != Some(expect_total) {
        return Err(invalid_bounds());
    }
    let expect_len = (expect_end - expect_start)
        .checked_add(1)
        .ok_or_else(invalid_bounds)?;
    if let Some(len_hdr) = lengths.first() {
        if decimal(len_hdr.trim())? != expect_len {
            return Err(invalid_bounds());
        }
    }
    let mut reader = response.body.take(expect_len + 1);
    let mut data = Vec::new();
    let mut buf = [0u8; 32768];
    loop {
        check_cancelled(cancelled)?;
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        if (data.len() + n) as u64 > expect_len {
            return Err(invalid_bounds());
        }
        data.try_reserve(n)
            .map_err(|_| AudioError::SourceFailed("audio chunk too large".into()))?;
        data.extend_from_slice(&buf[..n]);
    }
    if data.len() as u64 != expect_len {
        return Err(invalid_bounds());
    }
    Ok(data)
}

fn response_length(resp: &ureq::Response) -> Result<Option<u64>> {
    let lengths = resp.all("Content-Length");
    let ranges = resp.all("Content-Range");
    if lengths.len() > 1
        || ranges.len() > 1
        || (!lengths.is_empty() && resp.header("Transfer-Encoding").is_some())
    {
        return Err(invalid_bounds());
    }
    let length = lengths.first().map(|s| decimal(s.trim())).transpose()?;
    let expected = match (resp.status(), ranges.first()) {
        (200, None) => length,
        (206, Some(range)) => {
            let (start, last, total) = parse_content_range(range)?;
            let stop = last.checked_add(1).ok_or_else(invalid_bounds)?;
            // 仅当 206 覆盖完整文件时才可作为整曲内存流。
            if start != 0 || total.is_some_and(|t| t != stop) || length.is_some_and(|n| n != stop) {
                return Err(invalid_bounds());
            }
            Some(stop)
        }
        _ => return Err(invalid_bounds()),
    };
    if expected.is_some_and(|n| n == 0 || n > MAX_AUDIO) {
        return Err(invalid_bounds());
    }
    Ok(expected)
}

impl HttpStream {
    pub fn open(base: &str, raw_url: &str, song_id: &str) -> Result<Self> {
        Self::open_cancellable(base, raw_url, song_id, &Arc::default())
    }

    fn open_cancellable(
        base: &str,
        raw_url: &str,
        song_id: &str,
        cancelled: &Arc<AtomicBool>,
    ) -> Result<Self> {
        let target = format!(
            "{}/api/audio/stream?url={}&songId={}",
            base.trim_end_matches('/'),
            urlencode(raw_url),
            urlencode(song_id)
        );
        let probe_end = (CHUNK_SIZE - 1) as u64;
        let resp = request_range(&target, 0, probe_end, true, cancelled)?;
        Self::from_initial_response(target, resp, probe_end, cancelled)
    }

    fn from_initial_response(
        target: String,
        resp: ProxyResponse,
        probe_end: u64,
        cancelled: &Arc<AtomicBool>,
    ) -> Result<Self> {
        if resp.head.status() == 206 {
            let ranges = resp.head.all("Content-Range");
            if ranges.len() == 1 {
                if let Ok((0, last, Some(total))) = parse_content_range(ranges[0]) {
                    let expected_end = probe_end.min(total - 1);
                    if last == expected_end {
                        let first = read_exact_range_chunk(resp, 0, last, total, cancelled)?;
                        // 小文件（<= 首块）直接落入内存分支，省掉缓存表开销。
                        if total == first.len() as u64 {
                            return Ok(Self {
                                cancelled: cancelled.clone(),
                                backend: HttpBackend::Memory(first),
                                pos: 0,
                                len: total,
                            });
                        }
                        return Ok(Self {
                            cancelled: cancelled.clone(),
                            backend: HttpBackend::Range(RangeCache::new(target, total, first)),
                            pos: 0,
                            len: total,
                        });
                    }
                }
            }
        }
        Self::from_response(resp, cancelled)
    }

    fn from_response(resp: ProxyResponse, cancelled: &Arc<AtomicBool>) -> Result<Self> {
        let expected = response_length(&resp.head)?;
        let limit = expected.unwrap_or(MAX_AUDIO);
        let mut reader = resp.body.take(limit + 1);
        let mut data = Vec::new();
        let mut chunk = [0u8; 32768];
        loop {
            check_cancelled(cancelled)?;
            let n = reader.read(&mut chunk)?;
            if n == 0 {
                break;
            }
            if (data.len() + n) as u64 > limit {
                return Err(invalid_bounds());
            }
            data.try_reserve(n)
                .map_err(|_| AudioError::SourceFailed("audio too large".into()))?;
            data.extend_from_slice(&chunk[..n]);
        }
        if data.is_empty() || expected.is_some_and(|n| n != data.len() as u64) {
            return Err(invalid_bounds());
        }
        let len = data.len() as u64;
        Ok(Self {
            cancelled: cancelled.clone(),
            backend: HttpBackend::Memory(data),
            pos: 0,
            len,
        })
    }
}

impl Read for HttpStream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        ensure_active(&self.cancelled)?;
        if buf.is_empty() || self.pos >= self.len {
            return Ok(0);
        }
        match &mut self.backend {
            HttpBackend::Memory(data) => {
                let start = self.pos as usize;
                let end = start.saturating_add(buf.len()).min(data.len());
                let n = end - start;
                buf[..n].copy_from_slice(&data[start..end]);
                self.pos = end as u64;
                Ok(n)
            }
            HttpBackend::Range(cache) => {
                let chunk_idx = self.pos / cache.chunk_size as u64;
                let chunk_off = (self.pos % cache.chunk_size as u64) as usize;
                let chunk = cache.get_or_fetch(chunk_idx, &self.cancelled)?;
                if chunk_off >= chunk.len() {
                    return Ok(0);
                }
                let n = (chunk.len() - chunk_off).min(buf.len());
                buf[..n].copy_from_slice(&chunk[chunk_off..chunk_off + n]);
                self.pos += n as u64;
                Ok(n)
            }
        }
    }
}

impl Seek for HttpStream {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        ensure_active(&self.cancelled)?;
        self.pos = bounded_seek(pos, self.pos, self.len);
        Ok(self.pos)
    }
}

impl ByteStream for HttpStream {
    fn byte_len(&self) -> Option<u64> {
        Some(self.len)
    }
    fn is_seekable(&self) -> bool {
        true
    }
}

/* ---------------- 打开 ---------------- */

pub fn open(spec: &AudioSourceSpec) -> Result<Box<dyn ByteStream>> {
    open_cancellable(spec, &Arc::default())
}

pub(crate) fn check_cancelled(cancelled: &AtomicBool) -> Result<()> {
    if cancelled.load(Ordering::Acquire) {
        Err(AudioError::SourceFailed("load cancelled".into()))
    } else {
        Ok(())
    }
}

pub(crate) fn open_cancellable(
    spec: &AudioSourceSpec,
    cancelled: &Arc<AtomicBool>,
) -> Result<Box<dyn ByteStream>> {
    check_cancelled(cancelled)?;
    match spec {
        AudioSourceSpec::File(p) => Ok(Box::new(FileStream::open(p)?)),
        AudioSourceSpec::Http { base, url, song_id } => Ok(Box::new(HttpStream::open_cancellable(
            base, url, song_id, cancelled,
        )?)),
    }
}

/// 最小百分号编码（只编码非 unreserved 字符）。
/// 不引第三方 url 库：这里只需要保证 `?` `&` `=` `#` ` ` 等不会破坏查询串。
fn urlencode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for b in s.as_bytes() {
        let c = *b as char;
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~') {
            out.push(c);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urlencode_escapes_query_breakers() {
        assert_eq!(urlencode("a b&c=d?e#f"), "a%20b%26c%3Dd%3Fe%23f");
        assert_eq!(urlencode("http://x/y.mp3"), "http%3A%2F%2Fx%2Fy.mp3");
        /* unreserved 字符必须原样保留，否则后端拿到的 url 与原链不等价 */
        assert_eq!(urlencode("aZ0-_.~"), "aZ0-_.~");
    }

    #[test]
    fn http_stream_seeks_within_memory() {
        let mut s = HttpStream {
            cancelled: Arc::default(),
            backend: HttpBackend::Memory((0u8..=99).collect()),
            pos: 0,
            len: 100,
        };
        let mut head = [0u8; 4];
        s.read_exact(&mut head).unwrap();
        assert_eq!(head, [0, 1, 2, 3]);
        s.seek(SeekFrom::Start(50)).unwrap();
        let mut one = [0u8; 1];
        s.read_exact(&mut one).unwrap();
        assert_eq!(one[0], 50);
        /* End 负偏移与越界钳制 */
        assert_eq!(s.seek(SeekFrom::End(-10)).unwrap(), 90);
        assert_eq!(s.seek(SeekFrom::Start(9999)).unwrap(), 100);
        let mut tail = [0u8; 4];
        assert_eq!(s.read(&mut tail).unwrap(), 0);
    }

    fn response(status: u16, headers: &str, body: &str) -> Result<HttpStream> {
        let raw = format!("HTTP/1.1 {status} OK\r\n{headers}\r\n\r\n{body}");
        let resp = parse_proxy_response(io::Cursor::new(raw.into_bytes()))?;
        HttpStream::from_response(resp, &Arc::default())
    }

    #[test]
    fn rejects_truncation_partial_ranges_conflicts_and_overflow() {
        for header in [
            "Content-Length: -1",
            "Content-Length: +3",
            "Content-Length: 4",
            "Content-Length: 1073741825",
            "Content-Length: 3\r\nContent-Length: 2",
            "Content-Range: bytes 0-2/3",
        ] {
            assert!(response(200, header, "abc").is_err(), "{header}");
        }
        for header in [
            "Content-Length: 3",
            "Content-Range: bytes 1-3/4",
            "Content-Range: bytes 0-2/10",
            "Content-Range: bytes 0-18446744073709551615/*",
            "Content-Range: bytes 0-3/*",
            "Content-Range: bytes 0-1/2\r\nContent-Length: 3",
        ] {
            assert!(response(206, header, "abc").is_err(), "{header}");
        }
        assert!(response(200, "Content-Length: 0", "").is_err());
    }

    #[test]
    fn cancelled_response_aborts_before_reading() {
        let raw = b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\nabc";
        let response = parse_proxy_response(io::Cursor::new(raw)).unwrap();
        assert!(HttpStream::from_response(response, &Arc::new(AtomicBool::new(true))).is_err());
    }

    #[test]
    fn complete_responses_and_extreme_offsets() {
        for (status, header) in [
            (200, "Content-Length: 3"),
            (200, "Connection: close"),
            (206, "Content-Range: bytes 0-2/3"),
            (206, "Content-Range: bytes 0-2/*"),
        ] {
            let mut s = response(status, header, "abc").unwrap();
            assert_eq!(s.seek(SeekFrom::Start(u64::MAX)).unwrap(), 3);
            assert_eq!(s.seek(SeekFrom::End(i64::MAX)).unwrap(), 3);
            assert_eq!(s.seek(SeekFrom::Current(i64::MIN)).unwrap(), 0);
            match s.backend {
                HttpBackend::Memory(data) => assert_eq!(data, b"abc"),
                HttpBackend::Range(_) => panic!("expected memory fallback"),
            }
        }
    }

    #[test]
    fn slow_full_probe_survives_read_polls_without_reissuing_get() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://localhost:{}", listener.local_addr().unwrap().port());
        let cancelled = Arc::new(AtomicBool::new(false));
        let token = cancelled.clone();
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut request = String::new();
            let mut input = BufReader::new(&socket);
            while !request.ends_with("\r\n\r\n") {
                assert_ne!(input.read_line(&mut request).unwrap(), 0);
            }
            assert!(request.contains("\r\nX-Aria-Range-Probe: 1\r\n"));
            drop(listener);
            socket.write_all(b"HTTP/1.1 200 OK\r\nContent-").unwrap();
            std::thread::sleep(Duration::from_millis(200));
            socket.write_all(b"Length: 4\r\n\r\nab").unwrap();
            std::thread::sleep(Duration::from_millis(200));
            socket.write_all(b"cd").unwrap();
        });
        let opened = HttpStream::open_cancellable(&base, "offline", "test", &token);
        server.join().unwrap();
        let mut stream = opened.unwrap();
        let mut bytes = [0; 4];
        stream.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"abcd");
        stream.seek(SeekFrom::Start(0)).unwrap();
        cancelled.store(true, Ordering::Release);
        assert_eq!(
            stream.read(&mut bytes).unwrap_err().kind(),
            io::ErrorKind::ConnectionAborted
        );
    }

    #[test]
    fn range_stream_fetches_only_needed_chunks_and_caches_reads() {
        use std::io::Write;
        use std::net::TcpListener;
        use std::sync::{Arc, Mutex};
        use std::thread;

        let total = CHUNK_SIZE * 2 + 12345;
        let payload: Arc<Vec<u8>> = Arc::new((0..total).map(|i| (i % 251) as u8).collect());
        let seen_ranges: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();

        let srv_payload = payload.clone();
        let srv_ranges = seen_ranges.clone();
        let handle = thread::spawn(move || {
            for (index, stream) in listener.incoming().take(2).enumerate() {
                let mut sock = stream.unwrap();
                let mut req_str = String::new();
                let mut input = BufReader::new(&sock);
                while !req_str.ends_with("\r\n\r\n") {
                    assert_ne!(input.read_line(&mut req_str).unwrap(), 0);
                }
                let markers: Vec<_> = req_str
                    .lines()
                    .filter_map(|line| {
                        let (key, value) = line.split_once(':')?;
                        key.eq_ignore_ascii_case("X-Aria-Range-Probe")
                            .then(|| value.trim())
                    })
                    .collect();
                if index == 0 {
                    assert_eq!(markers, ["1"]);
                } else {
                    assert!(markers.is_empty());
                }
                let range_hdr = req_str
                    .lines()
                    .find_map(|l| {
                        let (k, v) = l.split_once(':')?;
                        k.eq_ignore_ascii_case("range").then(|| v.trim().to_string())
                    })
                    .unwrap();
                srv_ranges.lock().unwrap().push(range_hdr.clone());
                let (s_str, e_str) = range_hdr.strip_prefix("bytes=").unwrap().split_once('-').unwrap();
                let start: usize = s_str.parse().unwrap();
                let end: usize = e_str.parse::<usize>().unwrap().min(srv_payload.len() - 1);
                let slice = &srv_payload[start..=end];
                let hdr = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{end}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    srv_payload.len(),
                    slice.len()
                );
                sock.write_all(hdr.as_bytes()).unwrap();
                sock.write_all(slice).unwrap();
            }
        });

        let mut s = HttpStream::open(&format!("http://{addr}"), "https://example.invalid/a.flac", "t1").unwrap();
        assert_eq!(s.byte_len(), Some(total as u64));
        // 首开只抓了第 0 块（256 KB），未下整曲
        assert_eq!(seen_ranges.lock().unwrap().len(), 1);
        let mut buf = [0u8; 16];
        s.read_exact(&mut buf).unwrap();
        assert_eq!(&buf, &payload[0..16]);

        // 跳到末尾第 2 块（跳过第 1 块）：只新增 1 次请求
        let tail_off = CHUNK_SIZE * 2 + 100;
        s.seek(SeekFrom::Start(tail_off as u64)).unwrap();
        s.read_exact(&mut buf).unwrap();
        assert_eq!(&buf, &payload[tail_off..tail_off + 16]);
        assert_eq!(seen_ranges.lock().unwrap().len(), 2);

        // 回跳到第 0 块：命中 LRU 缓存，不发第 3 次请求
        s.seek(SeekFrom::Start(128)).unwrap();
        s.read_exact(&mut buf).unwrap();
        assert_eq!(&buf, &payload[128..144]);
        assert_eq!(seen_ranges.lock().unwrap().len(), 2);
        handle.join().unwrap();
    }

    #[test]
    fn range_cache_enforces_bounded_lru_capacity() {
        let mut cache = RangeCache::new("http://127.0.0.1:0/a".into(), (CHUNK_SIZE * 40) as u64, vec![0; 4]);
        for i in 1u64..40 {
            cache.insert(i, vec![i as u8; 4]);
        }
        assert_eq!(cache.chunks.len(), MAX_CACHED_CHUNKS);
        assert!(!cache.chunks.contains_key(&0));
        assert!(cache.chunks.contains_key(&39));
    }

    #[test]
    fn empty_and_truncated_files_fail_explicitly() {
        let path = std::env::temp_dir().join(format!("aria-empty-{}.wav", std::process::id()));
        let file = File::create_new(&path).unwrap();
        assert!(FileStream::open(&path).is_err());
        file.set_len(2).unwrap();
        let mut stream = FileStream::open(&path).unwrap();
        file.set_len(0).unwrap();
        let result = stream.read(&mut [0; 2]);
        drop((stream, file));
        std::fs::remove_file(path).unwrap();
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidData);
    }
}
