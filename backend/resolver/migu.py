"""Migu H5 API headers and XOR response decryption helpers."""
import json

UA_DESKTOP = (
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
    '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
)
_MIGU_MAGIC = b'\xab\xcd\x01'
_MIGU_KEY = b'Jk8qzuePiJ1qE3mDYhLQ3T73DtDoAhLP'


def _migu_headers(extra=None):
    h = {
        'User-Agent': UA_DESKTOP,
        'Accept': 'application/json, text/plain, */*',
        'Origin': 'https://h5.nf.migu.cn',
        'Referer': 'https://h5.nf.migu.cn/',
        'ua': 'Android_migu',
        'version': '6.8.8',
        'channel': '014021I',
        'subchannel': '014021I',
    }
    if extra:
        h.update(extra)
    return h


def _migu_decrypt(raw, resp_headers):
    """咪咕部分接口响应为加密体: MAGIC(3B) + seed(1B) + 逐字节异或偏移密文。"""
    if (resp_headers or {}).get('signature') == '1' or raw[:3] == _MIGU_MAGIC:
        seed = raw[3]
        plain = bytes(
            (b + seed - _MIGU_KEY[i % len(_MIGU_KEY)]) & 0xFF
            for i, b in enumerate(raw[4:])
        )
        return json.loads(plain.decode('utf-8'))
    return json.loads(raw.decode('utf-8'))
