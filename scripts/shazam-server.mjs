/*
 * shazam-server.mjs — 多引擎听歌识曲与哼唱识曲本地 HTTP 侧车服务 (端口 18089)
 *
 * 支持引擎：
 *   1. 网易云音乐原生声学指纹 (afp.wasm + interface.music.163.com/api/music/audio/match) — 免 Key，华语/ACG/热歌极强
 *   2. Shazam 声学指纹 (shazamio-core + amp.shazam.com) — 免 Key，欧美/日韩/AM 曲库极强
 *   3. ACRCloud 双引擎 (原曲指纹 + 哼唱/吹口哨 QBH, HMAC-SHA1 v1) — BYOK 用户自带 Key
 *
 * 路由:
 *   GET  /health            -> { ok:true, service, port, up:{shazamioCore,neteaseAfp,acrCloud,ffmpeg} }
 *   GET  /proxy?url=<目标>   -> 通用 CORS 代理
 *   POST /recognize         -> body { audioBase64, filename, mode?: 'audio'|'humming', acrConfig?: {host,accessKey,accessSecret} }
 */
import { createRequire } from 'module';
import crypto from 'crypto';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const core = require('shazamio-core');
let ffmpegInstaller = null;
try { ffmpegInstaller = require('@ffmpeg-installer/ffmpeg'); } catch { /* slim portable may load ffmpeg via cache/addons/ffmpeg */ }

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const PORT = Number(process.env.SHAZAM_PORT) || 18089;
const HOST = '127.0.0.1';

function resolveFfmpegPath() {
  const cands = [
    process.env.ARIA_FFMPEG || '',
    path.join(PROJECT_ROOT, 'cache', 'addons', 'ffmpeg', 'ffmpeg.exe'),
    (ffmpegInstaller && ffmpegInstaller.path) || '',
    path.join(PROJECT_ROOT, 'runtime', 'ffmpeg.exe'),
  ];
  for (const c of cands) {
    if (c && fs.existsSync(c)) return c;
  }
  return '';
}

/* 懒加载网易云 afp.wasm 指纹提取器（复用 _eval/NeteaseCloudMusicApi 自带模块） */
let _neteaseAfpMod = undefined;
function getNeteaseAfp() {
  if (_neteaseAfpMod !== undefined) return _neteaseAfpMod;
  const candidates = [
    path.join(PROJECT_ROOT, '_eval', 'NeteaseCloudMusicApi', 'public', 'audio_match_demo', 'afp.js'),
    path.join(process.cwd(), '_eval', 'NeteaseCloudMusicApi', 'public', 'audio_match_demo', 'afp.js'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const mod = require(p);
        if (mod && typeof mod.GenerateFP === 'function') {
          _neteaseAfpMod = mod;
          return _neteaseAfpMod;
        }
      } catch { /* ignore load error */ }
    }
  }
  _neteaseAfpMod = null;
  return null;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...CORS });
  res.end(body);
}

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  }).toUpperCase();
}

function spawnFfmpegBuffer(args) {
  return new Promise((resolve, reject) => {
    const bin = resolveFfmpegPath();
    if (!bin) return reject(new Error('ffmpeg not installed (download ffmpeg-audio addon in Settings or OOBE)'));
    const proc = spawn(bin, args);
    const chunks = [];
    proc.stdout.on('data', c => chunks.push(c));
    proc.stderr.on('data', () => {});
    proc.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg exit ${code}`)));
    proc.on('error', reject);
  });
}

/** 截取指定片段为 16kHz 单声道标准 WAV (供 Shazam / ACRCloud；低音量录音自动安全归一化) */
function extractWavSnippet(inputPath, startSec = 0, durationSec = 10, normalize = false) {
  const args = [
    '-ss', String(startSec), '-i', inputPath,
    '-t', String(durationSec),
  ];
  if (normalize) {
    args.push('-af', 'highpass=f=80,dynaudnorm=f=150:g=15:m=12');
  }
  args.push('-f', 'wav', '-ar', '16000', '-ac', '1', 'pipe:1');
  return spawnFfmpegBuffer(args);
}

/** 截取指定片段为 8kHz 单声道 Float32 PCM (供网易云 afp.wasm；最长取前 95 秒以覆盖整首与录音) */
function extractNeteasePcmF32Full(inputPath, maxDurationSec = 95, isMicLike = false) {
  const args = ['-i', inputPath, '-t', String(maxDurationSec)];
  if (isMicLike) {
    args.push('-af', 'highpass=f=100');
  }
  args.push('-f', 'f32le', '-ar', '8000', '-ac', '1', 'pipe:1');
  return spawnFfmpegBuffer(args);
}

/** 转为轻量 16kHz 单声道 MP3 片段（供多模态 AI 哼唱/清唱识曲，体积 ~60-120KB） */
function extractCompactMp3Snippet(inputPath, startSec = 0, durationSec = 15) {
  return spawnFfmpegBuffer([
    '-ss', String(startSec), '-i', inputPath,
    '-t', String(durationSec),
    '-af', 'highpass=f=80,dynaudnorm=f=150:g=15:m=12',
    '-ar', '16000', '-ac', '1', '-b:a', '48k',
    '-f', 'mp3', 'pipe:1'
  ]);
}

/** 计算 Float32 切片均方根音量与峰值 */
function sliceStats(f32, start, len) {
  const end = Math.min(f32.length, start + len);
  if (end <= start) return { rms: 0, peak: 0 };
  let sum = 0;
  let peak = 0;
  for (let i = start; i < end; i++) {
    const a = Math.abs(f32[i]);
    if (a > peak) peak = a;
    sum += a * a;
  }
  return { rms: Math.sqrt(sum / (end - start)), peak };
}

/** 对低音量麦克风切片做峰值归一化（目标峰值 0.85，最大增益 18x），提升网易云 afp.wasm 识别率 */
function normalizePcmSlice(slice) {
  let peak = 0;
  for (let i = 0; i < slice.length; i++) {
    const a = Math.abs(slice[i]);
    if (a > peak) peak = a;
  }
  if (peak < 0.002 || peak >= 0.65) return slice;
  const gain = Math.min(18, 0.85 / peak);
  const out = new Float32Array(slice.length);
  for (let i = 0; i < slice.length; i++) {
    const v = slice[i] * gain;
    out[i] = v > 1 ? 1 : (v < -1 ? -1 : v);
  }
  return out;
}

/**
 * 为网易云 afp.wasm 挑选最多 4 个精确 3.0s (24000 采样点) 窗口：
 * ★ 实测关键发现：
 *   1. 网易云 shazam_v2 严格要求 duration=3 (24000 samples @ 8kHz)，传 5s 会 100% 返回 noMatchReason:10；
 *   2. 短录音开头 0~0.4s 常带鼠标点击声（瞬时 RMS 极高），必须跳过开头杂音，按时间顺序取多窗；
 *   3. 每个独立 3s 窗口必须使用独立的 sessionId + times=1（不能乱序复用同一 sessionId）。
 */
function pickNetease3sWindows(f32) {
  const WIN = 24000; /* 3s * 8000Hz — 严禁修改 */
  const total = f32.length;
  if (total < 12000) return [];
  if (total <= WIN) {
    const padded = new Float32Array(WIN);
    padded.set(f32.subarray(0, Math.min(total, WIN)));
    const st = sliceStats(padded, 0, WIN);
    return [{ offsetSec: 0, samples: normalizePcmSlice(padded), rms: st.rms, peak: st.peak }];
  }
  const totalSec = total / 8000;
  let candidateOffsets;
  if (totalSec <= 16) {
    /* 短录音（麦克风/系统内录）：优先跳过前 0.4s 点击声，按时间轴均匀覆盖前/中/后 3s 窗 */
    const start0 = totalSec >= 3.6 ? 0.5 : 0;
    const maxStart = Math.max(0, totalSec - 3.0);
    const mid = Math.max(0, (totalSec - 3.0) / 2);
    const pts = [start0, mid, maxStart];
    if (totalSec >= 6.5) pts.push(Math.min(maxStart, start0 + 1.8));
    candidateOffsets = [];
    for (const s of pts) {
      const r = Math.round(Math.max(0, Math.min(maxStart, s)) * 10) / 10;
      if (candidateOffsets.every(x => Math.abs(x - r) >= 0.7)) candidateOffsets.push(r);
    }
  } else {
    /* 长音频文件：覆盖前奏/主歌/副歌多段 */
    candidateOffsets = [15, 35, 55, 0, 75].filter(s => s + 3 <= totalSec);
    if (!candidateOffsets.length) candidateOffsets = [0];
  }
  return candidateOffsets.slice(0, 4).map(sec => {
    const idx = Math.max(0, Math.min(total - WIN, Math.floor(sec * 8000)));
    const raw = f32.slice(idx, idx + WIN);
    const st = sliceStats(raw, 0, WIN);
    return {
      offsetSec: sec,
      rms: st.rms,
      peak: st.peak,
      samples: normalizePcmSlice(raw),
    };
  });
}

async function queryNeteaseSingleWindow(afp, win) {
  const audioFP = await afp.GenerateFP(win.samples);
  if (!audioFP || typeof audioFP !== 'string') return null;
  const sessionId = crypto.randomBytes(8).toString('hex');
  const url = `https://interface.music.163.com/api/music/audio/match?sessionId=${sessionId}&algorithmCode=shazam_v2&duration=3&rawdata=${encodeURIComponent(audioFP)}&times=1&decrypt=1`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Referer': 'https://music.163.com/',
    },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  const list = json?.data?.result;
  if (!Array.isArray(list) || !list.length) return null;
  const song = list[0]?.song;
  if (!song || !song.name) return null;
  const artists = Array.isArray(song.artists)
    ? song.artists.map(a => a?.name).filter(Boolean).join(' / ')
    : (song.ar ? song.ar.map(a => a?.name).filter(Boolean).join(' / ') : '未知歌手');
  const coverUrl = song.album?.picUrl || song.al?.picUrl || '';
  return {
    success: true,
    method: 'netease-fp',
    title: song.name,
    artist: artists || '未知歌手',
    album: song.album?.name || song.al?.name || '',
    coverUrl: coverUrl ? coverUrl.replace(/^http:\/\//i, 'https://') : '',
    neteaseId: song.id ? String(song.id) : '',
    isrc: '',
    offset: win.offsetSec,
    startTimeMs: list[0]?.startTime || 0,
  };
}

/* ==================== 引擎 1：网易云音乐原生声学指纹 (免费、华语/ACG/全曲库强) ==================== */
async function recognizeNetease(filePath, isMicLike = false) {
  const afp = getNeteaseAfp();
  if (!afp) return null;
  let pcmBuf;
  try {
    pcmBuf = await extractNeteasePcmF32Full(filePath, 95, isMicLike);
  } catch {
    return null;
  }
  if (!pcmBuf || pcmBuf.byteLength < 8000 * 4 * 1.5) return null;
  const f32 = new Float32Array(pcmBuf.buffer, pcmBuf.byteOffset, Math.floor(pcmBuf.byteLength / 4));
  const windows = pickNetease3sWindows(f32);
  if (!windows.length) return null;

  /* 串行提取指纹（WASM 单线程）但每个独立 3s 窗口用独立 sessionId 发起并发请求 */
  const hits = [];
  for (const win of windows) {
    try {
      const hit = await queryNeteaseSingleWindow(afp, win);
      if (hit) {
        hits.push(hit);
        /* 如果已有两窗命中同一首歌，立即确认返回；对高信噪比文件单窗即可返回 */
        if (!isMicLike || hits.length >= 2) {
          const same = hits.find(h => h !== hit && h.neteaseId && h.neteaseId === hit.neteaseId);
          if (!isMicLike || same) return hit;
        }
      }
    } catch { /* 尝试下一 3s 窗口 */ }
  }
  /* 麦克风录音如果只命中了 1 窗，返回该结果；若多窗各自命中不同歌曲（噪声误报），优先返回后段非静音窗或交给 Shazam */
  if (hits.length === 1) return hits[0];
  if (hits.length >= 2) {
    const counts = new Map();
    for (const h of hits) counts.set(h.neteaseId || h.title, (counts.get(h.neteaseId || h.title) || 0) + 1);
    hits.sort((a, b) => (counts.get(b.neteaseId || b.title) || 0) - (counts.get(a.neteaseId || a.title) || 0));
    return hits[0];
  }
  return null;
}

/* ==================== 引擎 2：Apple Shazam 声学指纹 (免费、欧美/日韩强) ==================== */
async function queryShazam(sig) {
  const endpoint = `https://amp.shazam.com/discovery/v5/zh/CN/web/-/tag/${uuidv4()}/${uuidv4()}?sync=true&webv3=true&sampling=true&shazamapiversion=v3`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      },
      body: JSON.stringify({
        timezone: 'Asia/Shanghai',
        signature: { uri: sig.uri, samplems: sig.samplems },
        timestamp: Date.now(),
        context: {},
        geolocation: {}
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text) return null;
    try { return JSON.parse(text)?.track || null; } catch { return null; }
  } catch { return null; }
}

async function recognizeShazam(filePath, isMicLike = false) {
  const offsets = isMicLike ? [0, 3, 20, 45] : [0, 20, 45, 75, 100];
  for (const offset of offsets) {
    try {
      const wavBuffer = await extractWavSnippet(filePath, offset, 10, isMicLike);
      if (!wavBuffer || wavBuffer.length < 4096) continue;

      const decodedSig = core.recognizeBytes(new Uint8Array(wavBuffer));
      const sig = Array.isArray(decodedSig) ? decodedSig[0] : decodedSig;
      if (!sig || !sig.uri) continue;

      const track = await queryShazam(sig);
      if (track && track.title) {
        let coverUrl = track.images?.coverarthq || track.images?.coverart || '';
        if (coverUrl && coverUrl.includes('400x400')) coverUrl = coverUrl.replace('400x400', '800x800');
        return {
          success: true,
          method: 'shazam-node',
          title: track.title,
          artist: track.subtitle || '未知歌手',
          album: track.sections?.[0]?.metadata?.find(m => m.title === 'Album')?.text || '',
          year: track.sections?.[0]?.metadata?.find(m => m.title === 'Released')?.text || '',
          genre: track.genres?.primary || '',
          label: track.sections?.[0]?.metadata?.find(m => m.title === 'Label')?.text || '',
          coverUrl,
          isrc: track.isrc || '',
          offset
        };
      }
    } catch { /* 尝试下一 offset */ }
  }
  return null;
}

/* ==================== 引擎 3：ACRCloud 原曲 + 哼唱/吹口哨 (BYOK) ==================== */
async function recognizeACRCloud(filePath, acrConfig) {
  const host = String(acrConfig?.host || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const accessKey = String(acrConfig?.accessKey || '').trim();
  const accessSecret = String(acrConfig?.accessSecret || '').trim();
  if (!host || !accessKey || !accessSecret) return null;

  try {
    const wavBuf = await extractWavSnippet(filePath, 0, 12);
    if (!wavBuf || wavBuf.length < 4096) return null;

    const httpMethod = 'POST';
    const httpUri = '/v1/identify';
    const dataType = 'audio';
    const signatureVersion = '1';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const stringToSign = [httpMethod, httpUri, accessKey, dataType, signatureVersion, timestamp].join('\n');
    const signature = crypto.createHmac('sha1', accessSecret).update(stringToSign, 'utf8').digest('base64');

    const form = new FormData();
    form.append('sample', new Blob([wavBuf], { type: 'audio/wav' }), 'sample.wav');
    form.append('sample_bytes', String(wavBuf.length));
    form.append('access_key', accessKey);
    form.append('data_type', dataType);
    form.append('signature_version', signatureVersion);
    form.append('signature', signature);
    form.append('timestamp', timestamp);

    const resp = await fetch(`https://${host}${httpUri}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) return null;
    const json = await resp.json().catch(() => null);
    if (!json || json.status?.code !== 0) return null;

    const musicHit = Array.isArray(json.metadata?.music) && json.metadata.music[0];
    const humHit = Array.isArray(json.metadata?.humming) && json.metadata.humming[0];
    const hit = musicHit || humHit;
    if (!hit || !hit.title) return null;

    const isHum = !musicHit && Boolean(humHit);
    const artists = Array.isArray(hit.artists) ? hit.artists.map(a => a?.name).filter(Boolean).join(' / ') : '未知歌手';
    return {
      success: true,
      method: isHum ? 'acrcloud-humming' : 'acrcloud-audio',
      title: hit.title,
      artist: artists || '未知歌手',
      album: hit.album?.name || '',
      coverUrl: '',
      isrc: hit.external_ids?.isrc || '',
      score: typeof hit.score === 'number' ? hit.score : undefined,
      candidates: isHum && Array.isArray(json.metadata?.humming)
        ? json.metadata.humming.slice(0, 5).map(it => ({
            title: it.title || '',
            artist: Array.isArray(it.artists) ? it.artists.map(a => a?.name).filter(Boolean).join(' / ') : '',
            score: it.score || 0,
          }))
        : undefined,
    };
  } catch {
    return null;
  }
}

/** 多引擎并联调度：原曲模式并发网易云+Shazam(+ACRCloud)；哼唱模式优先 ACRCloud Humming */
async function recognizeFile(filePath, opts = {}) {
  const mode = opts.mode === 'humming' ? 'humming' : 'audio';
  const acrConfig = opts.acrConfig || null;
  const isMicLike = Boolean(opts.isMicLike);
  const hasAcr = Boolean(acrConfig && acrConfig.host && acrConfig.accessKey && acrConfig.accessSecret);

  if (mode === 'humming') {
    if (hasAcr) {
      const acr = await recognizeACRCloud(filePath, acrConfig);
      if (acr && acr.success) return acr;
    }
    return {
      success: false,
      method: 'humming-miss',
      error: hasAcr
        ? 'ACRCloud 哼唱未命中，将尝试 Gemini 听音与歌词反查'
        : '未配置 ACRCloud 哼唱密钥，将尝试 Gemini 听音与歌词反查',
    };
  }

  /* 原曲听歌识曲：并发竞速网易云 + Shazam（+ ACRCloud），先命中有效结果立即返回 */
  const tasks = [
    recognizeNetease(filePath, isMicLike).then(r => (r && r.success ? r : Promise.reject(new Error('ncm-miss')))),
    recognizeShazam(filePath, isMicLike).then(r => (r && r.success ? r : Promise.reject(new Error('shazam-miss')))),
  ];
  if (hasAcr) {
    tasks.push(recognizeACRCloud(filePath, acrConfig).then(r => (r && r.success ? r : Promise.reject(new Error('acr-miss')))));
  }
  try {
    return await Promise.any(tasks);
  } catch {
    return { success: false, method: 'multi-engine', error: '网易云与 Shazam 均未收录此音频指纹' };
  }
}

/** 解码 base64(data URL 或裸 base64) 并按文件名/类型写临时文件 */
function decodeBase64Audio(audioBase64, filename) {
  if (!audioBase64) return null;
  let b64 = audioBase64;
  let ext = '.webm';
  const mimeMatch = /^data:([^;]+);base64,/.exec(b64);
  if (mimeMatch) {
    const mime = mimeMatch[1];
    ext = mime.includes('webm') ? '.webm' : mime.includes('ogg') ? '.ogg' : mime.includes('mpeg') || mime.includes('mp3') ? '.mp3' : mime.includes('m4a') ? '.m4a' : '.webm';
    b64 = b64.slice(mimeMatch[0].length);
  }
  if (filename) {
    const fext = path.extname(filename).toLowerCase();
    if (['.webm', '.ogg', '.wav', '.mp3', '.mp4', '.m4a', '.flac', '.aac'].includes(fext)) ext = fext;
  }
  const buf = Buffer.from(b64, 'base64');
  if (buf.length === 0) return null;
  const tmpDir = path.join(os.tmpdir(), 'lyrics-shazam-node');
  fs.mkdirSync(tmpDir, { recursive: true });
  const tmpPath = path.join(tmpDir, `rec_${Date.now()}${ext}`);
  fs.writeFileSync(tmpPath, buf);
  return tmpPath;
}

/** 通用 CORS 代理: 取目标 URL 并透传 */
async function handleProxy(url, res, req) {
  const target = url.searchParams.get('url');
  if (!target) return sendJSON(res, 400, { error: 'url param missing' });
  try {
    const u = new URL(target);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return sendJSON(res, 400, { error: 'scheme rejected' });
    }
    const origin = req.headers.origin || '';
    if (origin && !origin.startsWith('http://localhost') && !origin.startsWith('http://127.0.0.1')) {
      return sendJSON(res, 403, { error: 'origin rejected' });
    }
  } catch {
    return sendJSON(res, 400, { error: 'url invalid' });
  }
  try {
    const upstream = await fetch(target, { signal: AbortSignal.timeout(15000) });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Content-Length': buf.length,
      ...CORS
    });
    res.end(buf);
  } catch (e) {
    sendJSON(res, 502, { error: 'PROXY_FAIL', message: e.message });
  }
}

/** 读取 JSON body (上限 32MB) */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 32 * 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('invalid json: ' + e.message)); }
    });
    req.on('error', reject);
  });
}

async function handleRecognize(req, res) {
  let body;
  try { body = await readJsonBody(req); }
  catch (e) { return sendJSON(res, 400, { success: false, error: e.message }); }

  const tmpPath = decodeBase64Audio(body?.audioBase64, body?.filename);
  if (!tmpPath) return sendJSON(res, 400, { success: false, error: 'no audioBase64 provided or empty' });

  try {
    const isMicLike = /recorded_sample|\.webm$/i.test(String(body?.filename || ''));
    const result = await recognizeFile(tmpPath, {
      mode: body?.mode,
      acrConfig: body?.acrConfig,
      isMicLike,
    });
    sendJSON(res, 200, result);
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  } finally {
    try { fs.unlinkSync(tmpPath); } catch { /* 清理临时音频失败可忽略 */ }
  }
}

async function handleSnippet(req, res) {
  let body;
  try { body = await readJsonBody(req); }
  catch (e) { return sendJSON(res, 400, { ok: false, error: e.message }); }

  const tmpPath = decodeBase64Audio(body?.audioBase64, body?.filename);
  if (!tmpPath) return sendJSON(res, 400, { ok: false, error: 'no audioBase64 provided or empty' });

  try {
    const dur = Math.min(20, Math.max(4, Number(body?.durationSec) || 15));
    const mp3Buf = await extractCompactMp3Snippet(tmpPath, 0, dur);
    if (!mp3Buf || mp3Buf.length < 256) {
      return sendJSON(res, 422, { ok: false, error: 'audio too short or unreadable' });
    }
    sendJSON(res, 200, {
      ok: true,
      mimeType: 'audio/mp3',
      audioBase64: mp3Buf.toString('base64'),
      bytes: mp3Buf.length,
    });
  } catch (e) {
    sendJSON(res, 500, { ok: false, error: e.message });
  } finally {
    try { fs.unlinkSync(tmpPath); } catch { /* 清理临时音频失败可忽略 */ }
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }

  let pathname, url;
  try { url = new URL(req.url, `http://${HOST}:${PORT}`); pathname = url.pathname; }
  catch { return sendJSON(res, 400, { error: 'bad url' }); }

  if (req.method === 'GET' && pathname === '/health') {
    let up = {
      shazamioCore: typeof core?.recognizeBytes === 'function',
      neteaseAfp: Boolean(getNeteaseAfp()),
      acrCloud: true,
    };
    try { up.ffmpeg = Boolean(resolveFfmpegPath()); } catch { up.ffmpeg = false; }
    return sendJSON(res, 200, { ok: true, service: 'aria-recognize-node', port: PORT, up });
  }
  if (pathname === '/proxy') return handleProxy(url, res, req);
  if (req.method === 'POST' && pathname === '/recognize') return handleRecognize(req, res);
  if (req.method === 'POST' && pathname === '/snippet') return handleSnippet(req, res);

  return sendJSON(res, 404, { ok: false, error: 'not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[shazam-server] multi-engine recognizer listening on http://${HOST}:${PORT}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
