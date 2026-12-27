/* tools/lib/zip.mjs — 零依赖确定性 ZIP STORE 打包器（固定时间戳 + 排序路径，确保 SHA-256 可复现） */
import crypto from 'node:crypto';

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * 构建确定性 ZIP Buffer。
 * @param {Array<{ path: string, data: Buffer }>} entries 相对路径使用正斜杠 /
 * @returns {Buffer}
 */
export function buildDeterministicZip(entries) {
  const sorted = [...entries]
    .map((e) => ({
      path: String(e.path || '').replace(/\\/g, '/').replace(/^\/+/, '').normalize('NFC'),
      data: Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data),
    }))
    .filter((e) => e.path && !e.path.includes('..'))
    .sort((a, b) => (a.path < b.path ? -1 : (a.path > b.path ? 1 : 0)));

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  // 固定 DOS 时间: 1980-01-01 00:00:00
  const DOS_TIME = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;

  for (const item of sorted) {
    const nameBuf = Buffer.from(item.path, 'utf8');
    const data = item.data;
    const sum = crc32(data);

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHdr.writeUInt16LE(0, 8);      // STORE
    localHdr.writeUInt16LE(DOS_TIME, 10);
    localHdr.writeUInt16LE(DOS_DATE, 12);
    localHdr.writeUInt32LE(sum, 14);
    localHdr.writeUInt32LE(data.length, 18);
    localHdr.writeUInt32LE(data.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);
    localParts.push(localHdr, nameBuf, data);

    const cenHdr = Buffer.alloc(46);
    cenHdr.writeUInt32LE(0x02014b50, 0);
    cenHdr.writeUInt16LE(20, 4);
    cenHdr.writeUInt16LE(20, 6);
    cenHdr.writeUInt16LE(0x0800, 8);
    cenHdr.writeUInt16LE(0, 10);
    cenHdr.writeUInt16LE(DOS_TIME, 12);
    cenHdr.writeUInt16LE(DOS_DATE, 14);
    cenHdr.writeUInt32LE(sum, 16);
    cenHdr.writeUInt32LE(data.length, 20);
    cenHdr.writeUInt32LE(data.length, 24);
    cenHdr.writeUInt16LE(nameBuf.length, 28);
    cenHdr.writeUInt16LE(0, 30);
    cenHdr.writeUInt16LE(0, 32);
    cenHdr.writeUInt16LE(0, 34);
    cenHdr.writeUInt16LE(0, 36);
    cenHdr.writeUInt32LE(0, 38);
    cenHdr.writeUInt32LE(offset, 42);
    centralParts.push(cenHdr, nameBuf);

    offset += localHdr.length + nameBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(sorted.length, 8);
  eocd.writeUInt16LE(sorted.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}
