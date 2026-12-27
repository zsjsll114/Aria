/* tools/lib/signing.mjs — 基于 Node 内置 Ed25519 的模组签名、验签与吊销校验 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SIG_FILENAME = 'aria.sig.json';
const IGNORED_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

export function collectModFiles(modDir, { excludeSig = true } = {}) {
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) throw new Error(`禁止包含符号链接: ${ent.name}`);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        const rel = path.relative(modDir, full).replace(/\\/g, '/').normalize('NFC');
        const base = ent.name.toLowerCase();
        if (IGNORED_FILES.has(base)) continue;
        if (excludeSig && rel === SIG_FILENAME) continue;
        out.push({ path: rel, fullPath: full, data: fs.readFileSync(full) });
      }
    }
  };
  walk(modDir);
  out.sort((a, b) => (a.path < b.path ? -1 : (a.path > b.path ? 1 : 0)));
  return out;
}

/** 计算目录确定性内容摘要（排序后 `<sha256> <nfc-relative-path>` 换行拼接再 SHA-256） */
export function computeDirDigest(modDir) {
  const files = collectModFiles(modDir, { excludeSig: true });
  const lines = files.map((f) => {
    const h = crypto.createHash('sha256').update(f.data).digest('hex');
    return `${h} ${f.path}`;
  });
  const payload = lines.join('\n');
  const digest = 'sha256:' + crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
  return { digest, payload, fileCount: files.length };
}

export function generateSigningKeyPair({ keyId, channel = 'release' }) {
  if (!keyId || !/^[a-z0-9][a-z0-9._-]{2,64}$/i.test(keyId)) {
    throw new Error('keyId 格式无效');
  }
  const ch = channel === 'beta' ? 'beta' : 'release';
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  return {
    publicEntry: { keyId, channel: ch, algorithm: 'ed25519', publicKeyPem: pubPem },
    secretJson: { keyId, channel: ch, algorithm: 'ed25519', privateKeyPem: privPem },
  };
}

export function signModDirectory(modDir, { modId, modVersion, keyJson, signedAt = new Date().toISOString() }) {
  const { digest } = computeDirDigest(modDir);
  const sigObj = {
    format: 'aria-signature',
    version: 1,
    modId,
    modVersion,
    digest,
    keyId: keyJson.keyId,
    channel: keyJson.channel === 'beta' ? 'beta' : 'release',
    signedAt,
  };
  const message = `${sigObj.format}|${sigObj.version}|${sigObj.modId}|${sigObj.modVersion}|${sigObj.digest}|${sigObj.keyId}|${sigObj.channel}|${sigObj.signedAt}`;
  const privKey = crypto.createPrivateKey(keyJson.privateKeyPem);
  const signature = crypto.sign(null, Buffer.from(message, 'utf8'), privKey).toString('base64');
  const full = { ...sigObj, signature };
  fs.writeFileSync(path.join(modDir, SIG_FILENAME), JSON.stringify(full, null, 2) + '\n', 'utf8');
  return full;
}

export function verifyModSignature(modDir, { expectedChannel, trustedKeys = [], revokedDigests = [], modId, modVersion }) {
  const sigPath = path.join(modDir, SIG_FILENAME);
  if (!fs.existsSync(sigPath)) {
    return { ok: false, unsigned: true, reason: `缺少 ${SIG_FILENAME}` };
  }
  let sigObj;
  try {
    sigObj = JSON.parse(fs.readFileSync(sigPath, 'utf8'));
  } catch {
    return { ok: false, reason: `${SIG_FILENAME} JSON 无效` };
  }
  if (sigObj.format !== 'aria-signature' || sigObj.version !== 1) {
    return { ok: false, reason: '签名格式版本不受支持' };
  }
  if (modId && sigObj.modId !== modId) return { ok: false, reason: '签名 modId 不匹配' };
  if (modVersion && sigObj.modVersion !== modVersion) return { ok: false, reason: '签名 modVersion 不匹配' };

  const { digest } = computeDirDigest(modDir);
  if (sigObj.digest !== digest) {
    return { ok: false, reason: '目录内容摘要与签名不一致（文件已被修改）' };
  }
  if (revokedDigests.includes(digest)) {
    return { ok: false, revoked: true, reason: '该模组摘要已被吊销' };
  }
  const key = trustedKeys.find((k) => k.keyId === sigObj.keyId);
  if (!key) {
    return { ok: false, reason: `未受信任的签名密钥: ${sigObj.keyId}` };
  }
  if (expectedChannel && key.channel !== expectedChannel) {
    return { ok: false, reason: `签名通道不匹配（期望 ${expectedChannel}，实际 ${key.channel}）` };
  }
  const message = `${sigObj.format}|${sigObj.version}|${sigObj.modId}|${sigObj.modVersion}|${sigObj.digest}|${sigObj.keyId}|${sigObj.channel}|${sigObj.signedAt}`;
  try {
    const pubKey = crypto.createPublicKey(key.publicKeyPem);
    const valid = crypto.verify(null, Buffer.from(message, 'utf8'), pubKey, Buffer.from(sigObj.signature || '', 'base64'));
    if (!valid) return { ok: false, reason: 'Ed25519 签名验证失败' };
  } catch {
    return { ok: false, reason: 'Ed25519 公钥或签名编码无效' };
  }
  return { ok: true, digest, keyId: sigObj.keyId, channel: key.channel, signedAt: sigObj.signedAt };
}
