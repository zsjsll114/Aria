#!/usr/bin/env node
/* tools/validate-mod.mjs — 校验单个模组目录或 mods/ 下全部模组（零第三方依赖） */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateCssSafety } from './lib/css-safety.mjs';

export const MOD_ID_RE = /^[a-z0-9][a-z0-9_-]{1,48}$/;
export const ALLOWED_KINDS = new Set(['appearance', 'visualizer', 'recipe', 'bundle']);
export const ALLOWED_EXTS = new Set([
  '.json', '.css', '.html', '.htm', '.js', '.svg',
  '.png', '.jpg', '.jpeg', '.webp', '.woff2', '.txt', '.md',
]);
export const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
export const MAX_FILE_COUNT = 64;

function isInside(baseDir, candidate) {
  const rel = path.relative(path.resolve(baseDir), path.resolve(candidate));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function validateModDir(modDir) {
  const errors = [];
  const absDir = path.resolve(modDir);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    return { ok: false, errors: [`目录不存在: ${modDir}`], manifest: null, stats: null };
  }

  let fileCount = 0;
  let totalBytes = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) {
        errors.push(`禁止符号链接: ${ent.name}`);
        continue;
      }
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        if (['.ds_store', 'thumbs.db', 'desktop.ini'].includes(ent.name.toLowerCase())) continue;
        fileCount += 1;
        const size = fs.statSync(full).size;
        totalBytes += size;
        const ext = path.extname(ent.name).toLowerCase();
        if (!ALLOWED_EXTS.has(ext)) {
          errors.push(`不允许的文件类型: ${path.relative(absDir, full)}`);
        }
      }
    }
  };
  walk(absDir);

  if (fileCount > MAX_FILE_COUNT) errors.push(`文件数超过上限 (${fileCount}/${MAX_FILE_COUNT})`);
  if (totalBytes > MAX_TOTAL_BYTES) errors.push(`解压体积超过上限 (${(totalBytes / 1048576).toFixed(2)}MB / 8MB)`);

  const manifestPath = path.join(absDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, errors: [...errors, '缺少 manifest.json'], manifest: null, stats: { fileCount, totalBytes } };
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return { ok: false, errors: [...errors, 'manifest.json 不是合法 JSON'], manifest: null, stats: { fileCount, totalBytes } };
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { ok: false, errors: [...errors, 'manifest.json 顶层必须是对象'], manifest: null, stats: { fileCount, totalBytes } };
  }
  if (manifest.ariaMod !== 1) errors.push('manifest.ariaMod 必须为 1');
  if (!MOD_ID_RE.test(String(manifest.id || ''))) errors.push('manifest.id 格式无效（需 2~49 位小写字母/数字/短横线）');
  if (!manifest.name || typeof manifest.name !== 'string') errors.push('manifest.name 不能为空');
  if (!manifest.version || typeof manifest.version !== 'string') errors.push('manifest.version 不能为空');
  if (!ALLOWED_KINDS.has(String(manifest.kind || 'appearance'))) {
    errors.push(`manifest.kind 无效: ${manifest.kind}`);
  }

  for (const rel of (Array.isArray(manifest.styles) ? manifest.styles : [])) {
    const cleanRel = String(rel || '').replace(/^\.\//, '');
    const full = path.join(absDir, cleanRel);
    if (!isInside(absDir, full) || !fs.existsSync(full)) {
      errors.push(`样式文件不存在或越界: ${rel}`);
      continue;
    }
    const cssRes = validateCssSafety(fs.readFileSync(full, 'utf8'));
    if (!cssRes.ok) errors.push(...cssRes.errors.map((e) => `${cleanRel}: ${e}`));
  }

  if (manifest.script) {
    const cleanSc = String(manifest.script).replace(/^\.\//, '');
    const full = path.join(absDir, cleanSc);
    if (!cleanSc.toLowerCase().endsWith('.js') || !isInside(absDir, full) || !fs.existsSync(full)) {
      errors.push(`script 路径无效或不存在: ${manifest.script}`);
    } else if (fs.statSync(full).size > 256 * 1024) {
      errors.push(`script 超过 256KB 上限: ${cleanSc}`);
    }
  }

  if (manifest.visualizer && typeof manifest.visualizer === 'object' && manifest.visualizer.entry) {
    const cleanEnt = String(manifest.visualizer.entry).replace(/^\.\//, '');
    const full = path.join(absDir, cleanEnt);
    if (!isInside(absDir, full) || !fs.existsSync(full)) {
      errors.push(`visualizer.entry 不存在或越界: ${manifest.visualizer.entry}`);
    }
  }

  if (manifest.preview) {
    const prev = String(manifest.preview).trim();
    if (/^https?:\/\//i.test(prev)) {
      errors.push('preview 必须是包内相对图片路径（推荐 preview.webp），禁止外链');
    } else {
      const cleanPrev = prev.replace(/^\.\//, '');
      const full = path.join(absDir, cleanPrev);
      if (!isInside(absDir, full) || !fs.existsSync(full)) {
        errors.push(`preview 图片不存在或越界: ${prev}`);
      }
    }
  }

  return { ok: errors.length === 0, errors, manifest, stats: { fileCount, totalBytes } };
}

function listAllModDirs(rootDir) {
  const out = [];
  for (const ch of ['official', 'community', 'beta']) {
    const chDir = path.join(rootDir, 'mods', ch);
    if (!fs.existsSync(chDir)) continue;
    for (const ent of fs.readdirSync(chDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.isDirectory()) out.push({ channel: ch, dir: path.join(chDir, ent.name) });
    }
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = process.argv[2];
  if (!arg || arg === '--all') {
    const dirs = listAllModDirs(process.cwd());
    let failed = 0;
    for (const { channel, dir } of dirs) {
      const res = validateModDir(dir);
      if (!res.ok) {
        failed += 1;
        console.error(`✗ [${channel}] ${path.basename(dir)}:\n  - ${res.errors.join('\n  - ')}`);
      } else {
        console.log(`✓ [${channel}] ${res.manifest.id}@${res.manifest.version} (${res.stats.fileCount} files, ${res.stats.totalBytes} bytes)`);
      }
    }
    if (failed > 0) process.exit(1);
    console.log(`校验完成：共 ${dirs.length} 个模组全部通过。`);
  } else {
    const res = validateModDir(arg);
    if (!res.ok) {
      console.error(`✗ ${arg}:\n  - ${res.errors.join('\n  - ')}`);
      process.exit(1);
    }
    console.log(`✓ ${res.manifest.id}@${res.manifest.version} (${res.stats.fileCount} files, ${res.stats.totalBytes} bytes)`);
  }
}
