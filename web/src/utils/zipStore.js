/* ============================================================
 * utils/zipStore.js — 零依赖无压缩 ZIP（STORE）打包器
 *
 * 用于歌单批量下载：将多首音频文件合并为单个 .zip 触发一次下载，
 * 避免 Chromium / WebView2 连续多次 <a download> 弹出「下载多个文件」权限框。
 * MP3 / FLAC / M4A 已为压缩格式，采用 STORE（方法 0）零 CPU 损耗。
 * ============================================================ */

const CRC_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        tbl[i] = c >>> 0;
    }
    return tbl;
})();

/** @param {Uint8Array} bytes */
function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        c = /** @type {number} */ (CRC_TABLE[(c ^ /** @type {number} */ (bytes[i])) & 0xff]) ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

/** @param {string} name */
export function sanitizeZipEntryName(name) {
    let cleaned = '';
    for (const ch of String(name || 'track.mp3')) {
        const code = ch.charCodeAt(0);
        cleaned += (code < 0x20 || '<>:"/\\|?*'.includes(ch)) ? '_' : ch;
    }
    cleaned = cleaned.replace(/^\.+/, '_').trim();
    return cleaned || 'track.mp3';
}

/**
 * 将一组 `{ name, data }` 文件打包为单个 `application/zip` Blob。
 * 全程写入 UTF-8 文件名标志位（0x0800），确保 Windows / macOS 中文歌名不乱码。
 * @param {Array<{ name: string, data: Uint8Array }>} entries
 * @returns {Blob}
 */
export function buildZipBlob(entries) {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    const usedNames = new Map();
    let offset = 0;

    for (const entry of entries) {
        if (!entry || !entry.data) continue;
        const base = sanitizeZipEntryName(entry.name);
        const count = (usedNames.get(base) || 0) + 1;
        usedNames.set(base, count);
        let finalName = base;
        if (count > 1) {
            const dot = base.lastIndexOf('.');
            finalName = dot > 0
                ? `${base.slice(0, dot)} (${count})${base.slice(dot)}`
                : `${base} (${count})`;
        }

        const nameBytes = encoder.encode(finalName);
        const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
        const crc = crc32(data);
        const size = data.byteLength;

        const localHdr = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(localHdr.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true);
        lv.setUint16(8, 0, true);
        lv.setUint16(10, 0, true);
        lv.setUint16(12, 0, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, size, true);
        lv.setUint32(22, size, true);
        lv.setUint16(26, nameBytes.length, true);
        lv.setUint16(28, 0, true);
        localHdr.set(nameBytes, 30);

        parts.push(localHdr, data);

        const cdHdr = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(cdHdr.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, 0, true);
        cv.setUint16(14, 0, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, size, true);
        cv.setUint32(24, size, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        cdHdr.set(nameBytes, 46);
        central.push(cdHdr);

        offset += localHdr.byteLength + size;
    }

    let cdSize = 0;
    for (const c of central) {
        parts.push(c);
        cdSize += c.byteLength;
    }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, central.length, true);
    ev.setUint16(10, central.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    parts.push(eocd);

    return new Blob(/** @type {BlobPart[]} */ (parts), { type: 'application/zip' });
}
