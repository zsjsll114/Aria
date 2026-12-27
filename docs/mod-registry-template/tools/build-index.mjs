#!/usr/bin/env node
/* tools/build-index.mjs — 扫描 mods/{official,community,beta}/ 生成 index.json 与 AWESOME.md */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateModDir } from './validate-mod.mjs';
import { computeDirDigest, verifyModSignature } from './lib/signing.mjs';

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function buildPermissions(manifest) {
  const perms = [];
  if (manifest.nativeBaseline) perms.push('恢复 Aria 原生默认外观与窗口样式（保留歌词视觉器）');
  if (manifest.tokens && Object.keys(manifest.tokens).length) perms.push('覆盖设计令牌 (--aria-*)');
  if (Array.isArray(manifest.styles) && manifest.styles.length) perms.push('注入已校验自定义 CSS');
  if (manifest.window && Object.keys(manifest.window).length) perms.push('调整窗口与标题栏外观');
  if (manifest.layout && Object.keys(manifest.layout).length) perms.push('重塑工作区/导轨/底栏/舞台布局结构');
  if (manifest.script) perms.push('运行模组交互增强脚本（停用自动卸载）');
  if (manifest.visualizer) {
    perms.push(manifest.visualizer.builtinMode
      ? '托管内置歌词引擎（可随时启停）'
      : 'iframe 隔离沙箱歌词视觉器（无网络与同源权限）');
  }
  if (manifest.recipe) perms.push('应用 L1 视觉配方参数');
  return perms;
}

export function renderAwesomeMarkdown(awesomeData) {
  const entries = Array.isArray(awesomeData?.entries) ? awesomeData.entries : [];
  const lines = [
    '# Awesome Aria',
    '',
    '> 外部生态项目、第三方音源适配器、独立工具与插件索引（仓库**不托管**其源码，也**不签名**，请自行审查风险）。',
    '',
    '| 名称 | 类型 | 许可证 | 简介 | 链接 |',
    '| :--- | :--- | :--- | :--- | :--- |',
  ];
  for (const it of entries) {
    const safeName = String(it.name || it.id || '').replace(/\|/g, '\\|');
    const safeKind = String(it.kind || 'other').replace(/\|/g, '\\|');
    const safeLic = String(it.license || '-').replace(/\|/g, '\\|');
    const safeDesc = String(it.description || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const safeUrl = /^https?:\/\//i.test(String(it.url || '')) ? String(it.url) : '#';
    lines.push(`| ${safeName} | ${safeKind} | ${safeLic} | ${safeDesc} | [仓库](${safeUrl}) |`);
  }
  lines.push('');
  return lines.join('\n');
}

export function buildIndex(rootDir = process.cwd(), { requireSigned = false, writeFiles = true } = {}) {
  const trustedData = readJsonSafe(path.join(rootDir, 'keys', 'trusted-keys.json'), { keys: [] });
  const revokedData = readJsonSafe(path.join(rootDir, 'keys', 'revoked-mods.json'), { digests: [] });
  const trustedKeys = Array.isArray(trustedData.keys) ? trustedData.keys : [];
  const revokedDigests = Array.isArray(revokedData.digests) ? revokedData.digests : [];

  const mods = [];
  const seenIds = new Set();

  for (const origin of ['official', 'community', 'beta']) {
    const channel = origin === 'beta' ? 'beta' : 'release';
    const dir = path.join(rootDir, 'mods', origin);
    if (!fs.existsSync(dir)) continue;

    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!ent.isDirectory()) continue;
      const modDir = path.join(dir, ent.name);
      const val = validateModDir(modDir);
      if (!val.ok) {
        throw new Error(`模组校验失败 [${origin}/${ent.name}]: ${val.errors.join('; ')}`);
      }
      const m = val.manifest;
      if (seenIds.has(m.id)) throw new Error(`存在重复模组 ID: ${m.id}`);
      seenIds.add(m.id);

      const { digest } = computeDirDigest(modDir);
      if (revokedDigests.includes(digest)) {
        throw new Error(`模组 [${origin}/${m.id}] 已被吊销 (${digest})`);
      }
      const sigRes = verifyModSignature(modDir, {
        expectedChannel: channel,
        trustedKeys,
        revokedDigests,
        modId: m.id,
        modVersion: m.version,
      });
      if (!sigRes.ok && (requireSigned || !sigRes.unsigned)) {
        throw new Error(`模组签名校验失败 [${origin}/${m.id}]: ${sigRes.reason}`);
      }

      const relPath = path.relative(rootDir, modDir).replace(/\\/g, '/');
      mods.push({
        id: m.id,
        name: m.name,
        version: m.version,
        author: m.author || 'Community',
        description: m.description || '',
        kind: m.kind || 'appearance',
        tier: m.tier || (m.visualizer ? 'L3-A' : (m.script || m.layout ? 'L2+' : 'L2')),
        tags: Array.isArray(m.tags) ? m.tags.slice(0, 8) : [],
        homepage: m.homepage || '',
        license: m.license || '',
        nativeBaseline: Boolean(m.nativeBaseline),
        previewFile: m.preview ? String(m.preview).replace(/^\.\//, '') : '',
        previewGradient: m.previewGradient || '',
        permissions: buildPermissions(m),
        origin,
        channel,
        path: relPath,
        digest,
        signed: Boolean(sigRes.ok),
        keyId: sigRes.ok ? sigRes.keyId : '',
        signedAt: sigRes.ok ? sigRes.signedAt : '',
      });
    }
  }

  const indexObj = {
    format: 'aria-compound-index',
    version: 1,
    updatedAt: new Date().toISOString(),
    mods,
  };

  const awesomeData = readJsonSafe(path.join(rootDir, 'awesome.json'), { format: 'aria-awesome', version: 1, entries: [] });
  if (writeFiles) {
    fs.writeFileSync(path.join(rootDir, 'index.json'), JSON.stringify(indexObj, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, 'AWESOME.md'), renderAwesomeMarkdown(awesomeData), 'utf8');
  }
  return { indexObj, awesomeData };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const requireSigned = process.argv.includes('--require-signed');
  const { indexObj, awesomeData } = buildIndex(process.cwd(), { requireSigned, writeFiles: true });
  console.log(`已生成 index.json（${indexObj.mods.length} 个模组）与 AWESOME.md（${(awesomeData.entries || []).length} 条外部索引）。`);
}
