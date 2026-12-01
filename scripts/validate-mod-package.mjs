#!/usr/bin/env node
/**
 * scripts/validate-mod-package.mjs — 本地模组目录静态安全检查工具（模组作者 & CI 共用）
 *
 * 用法：node scripts/validate-mod-package.mjs mods/obsidian-window-chrome
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateModCss } from '../web/src/core/modRuntime.js';

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,48}$/;
const targetDir = process.argv[2];

if (!targetDir) {
    console.error('Usage: node scripts/validate-mod-package.mjs <mod-dir>');
    process.exit(1);
}

const absDir = resolve(process.cwd(), targetDir);
const manifestPath = resolve(absDir, 'manifest.json');
if (!existsSync(manifestPath)) {
    console.error(`FAIL missing manifest.json in ${absDir}`);
    process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const errors = [];
if (!ID_RE.test(String(manifest.id || ''))) errors.push('manifest.id must match ^[a-z0-9][a-z0-9_-]{1,48}$');
if (!manifest.name) errors.push('manifest.name is required');

for (const rel of (manifest.styles || [])) {
    const cssPath = resolve(absDir, rel);
    if (!existsSync(cssPath)) {
        errors.push(`Missing style file: ${rel}`);
        continue;
    }
    const res = validateModCss(readFileSync(cssPath, 'utf8'));
    if (!res.ok) errors.push(...res.errors.map((e) => `${rel}: ${e}`));
}

if (manifest.script) {
    const scriptPath = resolve(absDir, manifest.script);
    if (!existsSync(scriptPath)) {
        errors.push(`Missing script file: ${manifest.script}`);
    } else if (statSync(scriptPath).size > 256 * 1024) {
        errors.push(`Script file exceeds 256KB: ${manifest.script}`);
    }
}

if (manifest.visualizer && manifest.visualizer.entry) {
    const entryPath = resolve(absDir, manifest.visualizer.entry);
    if (!existsSync(entryPath)) {
        errors.push(`Missing visualizer entry: ${manifest.visualizer.entry}`);
    } else if (statSync(entryPath).size > 2 * 1024 * 1024) {
        errors.push(`Visualizer entry exceeds 2MB: ${manifest.visualizer.entry}`);
    }
}

if (errors.length) {
    console.error(`FAIL ${manifest.id || targetDir}`);
    for (const e of errors) console.error('  ✗ ' + e);
    process.exit(1);
}
console.log(`OK   ${manifest.id} (${manifest.kind || 'appearance'}) passed manifest & security validation`);
