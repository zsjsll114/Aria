#!/usr/bin/env node
/* tools/build-site.mjs — 构建纯静态在线市场站 dist/（含确定性 ZIP、预览图、catalog.json 与网页） */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildIndex } from './build-index.mjs';
import { collectModFiles } from './lib/signing.mjs';
import { buildDeterministicZip, sha256Hex } from './lib/zip.mjs';

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function buildSite(rootDir = process.cwd(), { requireSigned = false, baseUrl = '' } = {}) {
  const { indexObj, awesomeData } = buildIndex(rootDir, { requireSigned, writeFiles: true });
  const releasesData = readJsonSafe(path.join(rootDir, 'awesome-releases.json'), { releases: {} });
  const distDir = path.join(rootDir, 'dist');
  const dlDir = path.join(distDir, 'downloads');
  const pvDir = path.join(distDir, 'previews');
  const assetsOut = path.join(distDir, 'assets');

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(dlDir, { recursive: true });
  fs.mkdirSync(pvDir, { recursive: true });
  fs.mkdirSync(assetsOut, { recursive: true });

  const catalogMods = [];
  for (const mod of indexObj.mods) {
    const modDir = path.join(rootDir, mod.path);
    const files = collectModFiles(modDir, { excludeSig: false });
    const zipEntries = files.map((f) => ({ path: `${mod.id}/${f.path}`, data: f.data }));
    const zipBuf = buildDeterministicZip(zipEntries);
    const zipName = `${mod.id}-${mod.version}.zip`;
    fs.writeFileSync(path.join(dlDir, zipName), zipBuf);
    const zipSha = sha256Hex(zipBuf);

    let previewRel = '';
    if (mod.previewFile) {
      const srcPv = path.join(modDir, mod.previewFile);
      if (fs.existsSync(srcPv)) {
        const ext = path.extname(mod.previewFile).toLowerCase() || '.webp';
        const pvName = `${mod.id}${ext}`;
        fs.copyFileSync(srcPv, path.join(pvDir, pvName));
        previewRel = `previews/${pvName}`;
      }
    }

    const prefix = baseUrl ? baseUrl.replace(/\/+$/, '') + '/' : '';
    catalogMods.push({
      id: mod.id,
      name: mod.name,
      version: mod.version,
      author: mod.author,
      description: mod.description,
      kind: mod.kind,
      tier: mod.tier,
      tags: mod.tags,
      origin: mod.origin,
      channel: mod.channel,
      signed: mod.signed,
      keyId: mod.keyId,
      signedAt: mod.signedAt,
      nativeBaseline: mod.nativeBaseline,
      license: mod.license,
      homepage: mod.homepage,
      preview: previewRel ? `${prefix}${previewRel}` : '',
      previewGradient: mod.previewGradient,
      permissions: mod.permissions,
      downloadUrl: `${prefix}downloads/${zipName}`,
      mirrors: [],
      size: zipBuf.length,
      sha256: zipSha,
      digest: mod.digest,
    });
  }

  const awesomeEntries = (Array.isArray(awesomeData.entries) ? awesomeData.entries : []).map((it) => {
    const rel = releasesData?.releases?.[it.id] || null;
    return { ...it, releaseAsset: rel ? rel.asset || null : null };
  });

  const catalog = {
    schemaVersion: 1,
    registryName: 'Aria Compound 模组市场',
    updatedAt: indexObj.updatedAt,
    mods: catalogMods,
    awesome: awesomeEntries,
  };
  fs.writeFileSync(path.join(distDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');

  // 复制静态网页资源
  const siteDir = path.join(rootDir, 'site');
  const siteAssets = path.join(siteDir, 'assets');
  if (fs.existsSync(path.join(siteDir, 'index.html'))) {
    fs.copyFileSync(path.join(siteDir, 'index.html'), path.join(distDir, 'index.html'));
  }
  if (fs.existsSync(path.join(siteDir, '_headers'))) {
    fs.copyFileSync(path.join(siteDir, '_headers'), path.join(distDir, '_headers'));
  }
  if (fs.existsSync(siteAssets)) {
    for (const f of fs.readdirSync(siteAssets)) {
      fs.copyFileSync(path.join(siteAssets, f), path.join(assetsOut, f));
    }
  }
  return { catalog, distDir };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const requireSigned = process.argv.includes('--require-signed');
  const baseIdx = process.argv.indexOf('--base-url');
  const baseUrl = baseIdx >= 0 && process.argv[baseIdx + 1] ? process.argv[baseIdx + 1] : '';
  const { catalog } = buildSite(process.cwd(), { requireSigned, baseUrl });
  console.log(`已构建 dist/：${catalog.mods.length} 个模组，${catalog.awesome.length} 条外部索引。`);
}
