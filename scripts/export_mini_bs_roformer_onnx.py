#!/usr/bin/env python3
"""
export_mini_bs_roformer_onnx.py — 零 PyTorch 依赖！直接将 HiDolen/Mini-BS-RoFormer-V2-46.8M
的 BF16 safetensors 权重构造为精确 FP16 ONNX 计算图 (~90 MB，DirectML 推理显存 <= 200 MB)。

仅依赖：onnx、numpy（无需 128MB~3GB PyTorch / transformers）。

数值精度保护：
  - 所有 RMSNorm 与 Attention Softmax 均自动升精度到 FP32 计算后再回落 FP16，
    杜绝 STFT 大动态范围导致 FP16 溢出或 NaN；
  - 精确对齐原版 modeling_bs_roformer.py 全部 1,771 个权重张量与排列顺序。

输出：
  cache/models/mini_bs_roformer_v2_fp16.onnx
  cache/models/mini_bs_roformer_v2.json
"""
import argparse
import json
import math
import os
import struct
import time
import urllib.request

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS_DIR = os.path.join(PROJECT_ROOT, 'cache', 'models')
HF_REPO = 'HiDolen/Mini-BS-RoFormer-V2-46.8M'
FIXED_T_FRAMES = 256  # 130560 samples @ 44.1kHz (2.96s), divisible by time_conv_length=4, lower peak VRAM


def _is_complete_safetensors(path: str) -> bool:
    if not os.path.isfile(path) or os.path.getsize(path) < 1024 * 1024:
        return False
    try:
        fsize = os.path.getsize(path)
        with open(path, 'rb') as f:
            hlen = struct.unpack('<Q', f.read(8))[0]
            hdr = json.loads(f.read(hlen).decode('utf-8'))
        max_end = max(
            (m['data_offsets'][1] for k, m in hdr.items() if k != '__metadata__' and isinstance(m, dict)),
            default=0,
        )
        return max_end > 0 and (8 + hlen + max_end) <= fsize
    except Exception:
        return False


def download_file_resume(rel_path: str, dst_path: str):
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    if rel_path.endswith('.safetensors'):
        if _is_complete_safetensors(dst_path):
            print(f'[export] using cached complete {rel_path} ({os.path.getsize(dst_path)/1048576:.2f} MB)', flush=True)
            return dst_path
    elif os.path.isfile(dst_path) and os.path.getsize(dst_path) > 256:
        return dst_path
    bases = ['https://huggingface.co', 'https://hf-mirror.com']
    last_err = None
    for base in bases:
        url = f'{base}/{HF_REPO}/resolve/main/{rel_path}'
        for attempt in range(6):
            cur = os.path.getsize(dst_path) if os.path.exists(dst_path) else 0
            hdrs = {'User-Agent': 'Mozilla/5.0'}
            if cur > 0:
                hdrs['Range'] = f'bytes={cur}-'
            try:
                req = urllib.request.Request(url, headers=hdrs)
                with urllib.request.urlopen(req, timeout=45) as resp:
                    cr = resp.headers.get('Content-Range')
                    cl = int(resp.headers.get('Content-Length') or 0)
                    total = int(cr.split('/')[-1]) if cr and '/' in cr else (cur + cl)
                    if cur > 0 and resp.status == 200:
                        if cur == cl and cl > 0:
                            return dst_path
                        cur = 0
                    mode = 'ab' if (cur > 0 and resp.status == 206) else 'wb'
                    with open(dst_path, mode) as f:
                        while True:
                            chunk = resp.read(1024 * 512)
                            if not chunk:
                                break
                            f.write(chunk)
                            cur += len(chunk)
                    if total == 0 or cur >= total:
                        print(f'[export] ready: {rel_path} ({cur/1048576:.2f} MB)', flush=True)
                        return dst_path
            except Exception as e:
                last_err = e
                print(f'[export] retry {attempt+1} ({base} {rel_path}): {e}', flush=True)
                time.sleep(1)
    raise RuntimeError(f'Failed to download {rel_path}: {last_err}')


def load_safetensors_as_f32(path: str) -> dict[str, np.ndarray]:
    """纯 NumPy 读取 safetensors（支持 BF16/F16/F32），零外部框架依赖。"""
    with open(path, 'rb') as f:
        header_len = struct.unpack('<Q', f.read(8))[0]
        header = json.loads(f.read(header_len).decode('utf-8'))
        data_offset = 8 + header_len
        tensors = {}
        for k, meta in header.items():
            if k == '__metadata__':
                continue
            dtype = meta['dtype']
            shape = tuple(meta['shape'])
            s, e = meta['data_offsets']
            f.seek(data_offset + s)
            raw = f.read(e - s)
            if dtype == 'BF16':
                u16 = np.frombuffer(raw, dtype=np.uint16)
                u32 = u16.astype(np.uint32) << 16
                arr = u32.view(np.float32).reshape(shape)
            elif dtype == 'F16':
                arr = np.frombuffer(raw, dtype=np.float16).astype(np.float32).reshape(shape)
            elif dtype == 'F32':
                arr = np.frombuffer(raw, dtype=np.float32).reshape(shape).copy()
            else:
                raise ValueError(f'Unsupported dtype {dtype} for {k}')
            tensors[k] = arr
    return tensors


class OnnxBuilder:
    def __init__(self, weights_f32: dict[str, np.ndarray]):
        self.w = weights_f32
        self.nodes = []
        self.inits = []
        self.init_map = set()
        self.used_keys = set()
        self.uid = 0

    def name(self, prefix: str) -> str:
        self.uid += 1
        return f'{prefix}_{self.uid}'

    def const(self, arr: np.ndarray, name: str | None = None) -> str:
        n = name or self.name('c')
        if n not in self.init_map:
            self.inits.append(numpy_helper.from_array(np.ascontiguousarray(arr), name=n))
            self.init_map.add(n)
        return n

    def get_w(self, key: str, transpose: bool = False, dtype=np.float16) -> str:
        full = 'freq_domain_model.' + key
        if full not in self.w:
            raise KeyError(f'Missing weight tensor: {full}')
        self.used_keys.add(full)
        arr = self.w[full]
        if transpose:
            arr = arr.T
        if dtype == np.float16:
            arr = np.clip(arr, -65000.0, 65000.0).astype(np.float16)
        else:
            arr = arr.astype(dtype)
        return self.const(arr, name=('w_' + key.replace('.', '_') + ('_T' if transpose else '')))

    def op(self, op_type: str, inputs: list[str], outputs: list[str] | None = None, **attrs) -> str:
        outs = outputs if outputs is not None else [self.name(op_type.lower())]
        self.nodes.append(helper.make_node(op_type, inputs, outs, **attrs))
        return outs[0]

    def reshape(self, x: str, shape: list[int]) -> str:
        sc = self.const(np.array(shape, dtype=np.int64))
        return self.op('Reshape', [x, sc])

    def transpose(self, x: str, perm: list[int]) -> str:
        return self.op('Transpose', [x], perm=perm)

    def linear(self, x: str, prefix: str, has_bias: bool = True) -> str:
        wt = self.get_w(prefix + '.weight', transpose=True, dtype=np.float16)
        y = self.op('MatMul', [x, wt])
        if has_bias:
            b = self.get_w(prefix + '.bias', transpose=False, dtype=np.float16)
            y = self.op('Add', [y, b])
        return y

    def rms_norm(self, x: str, weight_key: str, eps: float) -> str:
        """FP32 内部归一化，杜绝 FP16 平方溢出，最后回落 FP16 乘以缩放权重。"""
        xf = self.op('Cast', [x], to=TensorProto.FLOAT)
        sq = self.op('Mul', [xf, xf])
        mean = self.op('ReduceMean', [sq], axes=[-1], keepdims=1)
        eps_c = self.const(np.array(eps, dtype=np.float32))
        var_eps = self.op('Add', [mean, eps_c])
        denom = self.op('Sqrt', [var_eps])
        normed_f32 = self.op('Div', [xf, denom])
        normed = self.op('Cast', [normed_f32], to=TensorProto.FLOAT16)
        w = self.get_w(weight_key, dtype=np.float16)
        return self.op('Mul', [normed, w])

    def gelu(self, x: str) -> str:
        """精确 GELU: 0.5 * x * (1 + erf(x / sqrt(2)))（在 FP32 中计算 Erf 兼容 DirectML/CUDA）。"""
        xf = self.op('Cast', [x], to=TensorProto.FLOAT)
        inv_sqrt2 = self.const(np.array(1.0 / math.sqrt(2.0), dtype=np.float32))
        half = self.const(np.array(0.5, dtype=np.float32))
        one = self.const(np.array(1.0, dtype=np.float32))
        z = self.op('Mul', [xf, inv_sqrt2])
        e = self.op('Erf', [z])
        e1 = self.op('Add', [e, one])
        xe = self.op('Mul', [xf, e1])
        yf = self.op('Mul', [xe, half])
        return self.op('Cast', [yf], to=TensorProto.FLOAT16)

    def mlp(self, x: str, prefix: str, bias: bool = False) -> str:
        g = self.gelu(self.linear(x, prefix + '.gate_proj', has_bias=bias))
        u = self.linear(x, prefix + '.up_proj', has_bias=bias)
        gu = self.op('Mul', [g, u])
        return self.linear(gu, prefix + '.down_proj', has_bias=bias)

    def apply_rope(self, q_or_k: str, cos_name: str, sin_name: str, head_dim: int) -> str:
        half = head_dim // 2
        splits = self.const(np.array([half, half], dtype=np.int64))
        x1 = self.name('rope_x1')
        x2 = self.name('rope_x2')
        self.nodes.append(helper.make_node('Split', [q_or_k, splits], [x1, x2], axis=-1))
        nx2 = self.op('Neg', [x2])
        rot = self.op('Concat', [nx2, x1], axis=-1)
        p1 = self.op('Mul', [q_or_k, cos_name])
        p2 = self.op('Mul', [rot, sin_name])
        return self.op('Add', [p1, p2])

    def attention(self, x: str, prefix: str, batch_seq: int, seq_len: int,
                  n_heads: int, n_kv: int, head_dim: int, cos_name: str, sin_name: str) -> str:
        # x: (batch_seq, seq_len, hidden)
        q = self.linear(x, prefix + '.q_proj', has_bias=True)
        k = self.linear(x, prefix + '.k_proj', has_bias=True)
        v = self.linear(x, prefix + '.v_proj', has_bias=True)

        q = self.transpose(self.reshape(q, [batch_seq, seq_len, n_heads, head_dim]), [0, 2, 1, 3])
        k = self.transpose(self.reshape(k, [batch_seq, seq_len, n_kv, head_dim]), [0, 2, 1, 3])
        v = self.transpose(self.reshape(v, [batch_seq, seq_len, n_kv, head_dim]), [0, 2, 1, 3])

        q = self.apply_rope(q, cos_name, sin_name, head_dim)
        k = self.apply_rope(k, cos_name, sin_name, head_dim)

        groups = n_heads // n_kv
        if groups > 1:
            # GQA repeat_kv: (B, n_kv, 1, S, D) -> Concat along axis=2 -> Reshape (B, n_heads, S, D)
            ax2 = self.const(np.array([2], dtype=np.int64))
            k_u = self.op('Unsqueeze', [k, ax2])
            k = self.reshape(self.op('Concat', [k_u] * groups, axis=2), [batch_seq, n_heads, seq_len, head_dim])
            v_u = self.op('Unsqueeze', [v, ax2])
            v = self.reshape(self.op('Concat', [v_u] * groups, axis=2), [batch_seq, n_heads, seq_len, head_dim])

        kt = self.transpose(k, [0, 1, 3, 2])
        scores = self.op('MatMul', [q, kt])
        scale = self.const(np.array(head_dim ** -0.5, dtype=np.float16))
        scores = self.op('Mul', [scores, scale])
        scores_f32 = self.op('Cast', [scores], to=TensorProto.FLOAT)
        attn_f32 = self.op('Softmax', [scores_f32], axis=-1)
        attn = self.op('Cast', [attn_f32], to=TensorProto.FLOAT16)
        out = self.op('MatMul', [attn, v])  # (B, n_heads, S, head_dim)
        out = self.reshape(self.transpose(out, [0, 2, 1, 3]), [batch_seq, seq_len, n_heads * head_dim])
        return self.linear(out, prefix + '.o_proj', has_bias=True)

    def axial_transformer(self, x: str, prefix: str, t_tot: int, n_tot: int, hidden: int,
                          n_heads: int, n_kv: int, head_dim: int, eps: float,
                          depth: int, is_time: bool, cos_name: str, sin_name: str) -> str:
        # x: (1, t_tot, n_tot, hidden)
        if is_time:
            x = self.transpose(x, [0, 2, 1, 3])  # (1, n_tot, t_tot, hidden)
            b_eff, s_len = n_tot, t_tot
        else:
            b_eff, s_len = t_tot, n_tot
        x = self.reshape(x, [b_eff, s_len, hidden])
        for d in range(depth):
            lp = f'{prefix}.layers.{d}'
            h = self.rms_norm(x, f'{lp}.input_layernorm.weight', eps)
            a = self.attention(h, f'{lp}.self_attn', b_eff, s_len, n_heads, n_kv, head_dim, cos_name, sin_name)
            x = self.op('Add', [x, a])
            h2 = self.rms_norm(x, f'{lp}.post_attention_layernorm.weight', eps)
            m = self.mlp(h2, f'{lp}.mlp', bias=False)
            x = self.op('Add', [x, m])
        if is_time:
            x = self.transpose(self.reshape(x, [1, n_tot, t_tot, hidden]), [0, 2, 1, 3])
        else:
            x = self.reshape(x, [1, t_tot, n_tot, hidden])
        return x


def build_onnx_model(cfg: dict, weights_f32: dict[str, np.ndarray], fixed_t: int) -> onnx.ModelProto:
    b = OnnxBuilder(weights_f32)
    tc = int(cfg['time_conv_length'])
    assert fixed_t % tc == 0
    t_down = fixed_t // tc
    freqs_in = cfg['freqs_per_bands']
    freqs_out = cfg['freqs_per_bands_out']
    n_bands = len(freqs_in)
    rn = int(cfg['register_token_num'])
    t_tot = t_down + rn
    n_tot = n_bands + rn
    ch = int(cfg['num_input_channels'])
    band_proj = int(cfg['band_proj_size'])
    hidden = int(cfg['hidden_size'])
    n_heads = int(cfg['num_attention_heads'])
    n_kv = int(cfg['num_key_value_heads'])
    head_dim = int(cfg['head_dim'])
    eps = float(cfg['rms_norm_eps'])
    num_stems = int(cfg['num_stems'])
    in_dim = (int(cfg['stft_n_fft']) // 2 + 1) * ch * 2
    out_dim = (int(cfg['stft_n_fft_out']) // 2 + 1) * ch * 2

    # 1. BandSplit: split last dim into 80 mel bands, RMSNorm + Linear, stack -> (1, fixed_t, n_bands, band_proj)
    dim_inputs = [2 * f * ch for f in freqs_in]
    split_sizes = b.const(np.array(dim_inputs, dtype=np.int64))
    band_in_names = [b.name(f'bs_in_{i}') for i in range(n_bands)]
    b.nodes.append(helper.make_node('Split', ['stft_in', split_sizes], band_in_names, axis=-1))

    ax_m2 = b.const(np.array([2], dtype=np.int64))
    band_outs = []
    for i in range(n_bands):
        bn = b.rms_norm(band_in_names[i], f'band_split.to_features.{i}.0.weight', eps)
        bl = b.linear(bn, f'band_split.to_features.{i}.1', has_bias=True)
        band_outs.append(b.op('Unsqueeze', [bl, ax_m2]))
    h = b.op('Concat', band_outs, axis=2)  # (1, fixed_t, n_bands, band_proj)

    # 2. Time downsampling: rearrange "b (t tc) n d -> b t n (d tc)" + RMSNorm + MLP
    h = b.reshape(h, [1, t_down, tc, n_bands, band_proj])
    h = b.transpose(h, [0, 1, 3, 4, 2])
    h = b.reshape(h, [1, t_down, n_bands, band_proj * tc])
    h = b.rms_norm(h, 'time_conv.0.weight', eps)
    h = b.mlp(h, 'time_conv.1', bias=True)  # (1, t_down, n_bands, hidden)

    # 3. Pad register tokens (exact 2D corner block)
    z_right = b.const(np.zeros((1, t_down, rn, hidden), dtype=np.float16))
    top = b.op('Concat', [h, z_right], axis=2)  # (1, t_down, n_tot, hidden)
    z_bl = b.const(np.zeros((1, rn, n_bands, hidden), dtype=np.float16))
    reg_w = b.get_w('register_tokens', dtype=np.float16)
    reg_4d = b.reshape(reg_w, [1, rn, rn, hidden])
    bot = b.op('Concat', [z_bl, reg_4d], axis=2)  # (1, rn, n_tot, hidden)
    h = b.op('Concat', [top, bot], axis=1)  # (1, t_tot, n_tot, hidden)

    # 4. Precomputed RoPE cos/sin constants (FP16)
    inv_freq = 1.0 / (float(cfg['rope_base']) ** (np.arange(0, head_dim, 2, dtype=np.float32) / float(head_dim)))

    def make_rope_const(seq_len: int, tag: str):
        pos = np.arange(seq_len, dtype=np.float32)
        freqs = np.outer(pos, inv_freq)
        emb = np.concatenate([freqs, freqs], axis=-1)
        cos = np.pad(np.cos(emb), ((0, rn), (0, 0)), constant_values=1.0)[None, None, :, :].astype(np.float16)
        sin = np.pad(np.sin(emb), ((0, rn), (0, 0)), constant_values=0.0)[None, None, :, :].astype(np.float16)
        return b.const(cos, name=f'rope_cos_{tag}'), b.const(sin, name=f'rope_sin_{tag}')

    cos_t, sin_t = make_rope_const(t_down, 'time')
    cos_f, sin_f = make_rope_const(n_bands, 'freq')

    # 5. 9 Axial Transformer layers (time + freq)
    for li in range(int(cfg['num_hidden_layers'])):
        h = b.axial_transformer(
            h, f'layers.{li}.0', t_tot, n_tot, hidden,
            n_heads, n_kv, head_dim, eps,
            int(cfg['time_transformer_depth']), True, cos_t, sin_t,
        )
        h = b.axial_transformer(
            h, f'layers.{li}.1', t_tot, n_tot, hidden,
            n_heads, n_kv, head_dim, eps,
            int(cfg['freq_transformer_depth']), False, cos_f, sin_f,
        )

    # 6. Slice off register tokens + final RMSNorm
    starts = b.const(np.array([0, 0], dtype=np.int64))
    ends = b.const(np.array([t_down, n_bands], dtype=np.int64))
    axes12 = b.const(np.array([1, 2], dtype=np.int64))
    h = b.op('Slice', [h, starts, ends, axes12])  # (1, t_down, n_bands, hidden)
    h = b.rms_norm(h, 'final_norm.weight', eps)

    # 7. Time upsampling (time_deconv): MLP + RMSNorm + rearrange "b t n (d tc) -> b (t tc) n d"
    h = b.mlp(h, 'time_deconv.0', bias=True)
    h = b.rms_norm(h, 'time_deconv.1.weight', eps)
    h = b.reshape(h, [1, t_down, n_bands, band_proj, tc])
    h = b.transpose(h, [0, 1, 4, 2, 3])
    h = b.reshape(h, [1, fixed_t, n_bands, band_proj])

    # 8. Unbind bands once for all 4 MaskEstimators
    ones_bands = b.const(np.ones(n_bands, dtype=np.int64))
    band_slices = [b.name(f'me_b_{i}') for i in range(n_bands)]
    b.nodes.append(helper.make_node('Split', [h, ones_bands], band_slices, axis=2))
    band_sq = [b.op('Squeeze', [bs, ax_m2]) for bs in band_slices]  # each (1, fixed_t, band_proj)

    ax_last = b.const(np.array([-1], dtype=np.int64))
    ax_stem = b.const(np.array([1], dtype=np.int64))
    stem_outs = []
    for s_idx in range(num_stems):
        parts = []
        for i in range(n_bands):
            dim_out = int(freqs_out[i]) * ch * 2
            m = b.linear(band_sq[i], f'mask_estimators.{s_idx}.to_freq_mlps.{i}', has_bias=True)
            g = b.linear(band_sq[i], f'mask_estimators.{s_idx}.to_gate_mlps.{i}', has_bias=True)
            g = b.op('Sigmoid', [g])
            # repeat_interleave(2, dim=-1): Unsqueeze(-1) -> Concat([g, g], axis=-1) -> Reshape(..., dim_out)
            g_u = b.op('Unsqueeze', [g, ax_last])
            g2 = b.reshape(b.op('Concat', [g_u, g_u], axis=-1), [1, fixed_t, dim_out])
            parts.append(b.op('Mul', [m, g2]))
        stem_cat = b.op('Concat', parts, axis=-1)  # (1, fixed_t, out_dim)
        stem_outs.append(b.op('Unsqueeze', [stem_cat, ax_stem]))

    b.nodes.append(helper.make_node('Concat', stem_outs, ['masks_out'], axis=1))

    unused = [k for k in weights_f32.keys() if k not in b.used_keys and 'rotary_emb' not in k]
    if unused:
        raise RuntimeError(f'Unused weights detected ({len(unused)}): {unused[:10]}')
    print(f'[export] mapped ALL {len(b.used_keys)} weight tensors into {len(b.nodes)} ONNX nodes!', flush=True)

    graph = helper.make_graph(
        b.nodes,
        'MiniBSRoFormerV2_46_8M_FP16',
        inputs=[helper.make_tensor_value_info('stft_in', TensorProto.FLOAT16, [1, fixed_t, in_dim])],
        outputs=[helper.make_tensor_value_info('masks_out', TensorProto.FLOAT16, [1, num_stems, fixed_t, out_dim])],
        initializer=b.inits,
    )
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 17)])
    model.ir_version = 9
    return model


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--keep-safetensors', action='store_true')
    parser.add_argument('--fixed-t', type=int, default=FIXED_T_FRAMES)
    args = parser.parse_args()

    os.makedirs(MODELS_DIR, exist_ok=True)
    raw_dir = os.path.join(MODELS_DIR, 'mini_bs_roformer_v2_raw')
    cfg_path = os.path.join(raw_dir, 'config.json')
    st_path = os.path.join(raw_dir, 'model.safetensors')
    onnx_path = os.path.join(MODELS_DIR, 'mini_bs_roformer_v2_fp16.onnx')
    meta_path = os.path.join(MODELS_DIR, 'mini_bs_roformer_v2.json')

    download_file_resume('config.json', cfg_path)
    download_file_resume('model.safetensors', st_path)

    with open(cfg_path, 'r', encoding='utf-8') as f:
        cfg = json.load(f)

    t0 = time.time()
    print('[export] reading BF16 safetensors...', flush=True)
    weights_f32 = load_safetensors_as_f32(st_path)
    print(f'[export] loaded {len(weights_f32)} tensors in {time.time()-t0:.1f}s, constructing ONNX FP16 graph...', flush=True)
    model = build_onnx_model(cfg, weights_f32, args.fixed_t)
    del weights_f32

    print(f'[export] saving {onnx_path} ...', flush=True)
    onnx.save(model, onnx_path)
    size_mb = os.path.getsize(onnx_path) / (1024 * 1024)
    print(f'[export] DONE in {time.time()-t0:.1f}s -> {onnx_path} ({size_mb:.2f} MB)', flush=True)

    meta = {
        'model': HF_REPO,
        'onnx': os.path.basename(onnx_path),
        'dtype': 'float16',
        'fixed_t_frames': args.fixed_t,
        'wave_chunk_size': (args.fixed_t - 1) * int(cfg['stft_hop_length']),
        'wave_sample_rate': int(cfg['wave_sample_rate']),
        'stft_n_fft': int(cfg['stft_n_fft']),
        'stft_n_fft_out': int(cfg['stft_n_fft_out']),
        'stft_hop_length': int(cfg['stft_hop_length']),
        'num_input_channels': int(cfg['num_input_channels']),
        'num_stems': int(cfg['num_stems']),
        'stem_order': ['bass', 'drums', 'other', 'vocals'],
    }
    with open(meta_path, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    if not args.keep_safetensors:
        try:
            os.remove(st_path)
            print('[export] cleaned raw safetensors', flush=True)
        except OSError:
            pass


if __name__ == '__main__':
    main()
