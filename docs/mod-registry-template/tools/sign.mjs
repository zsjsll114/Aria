#!/usr/bin/env node
/* tools/sign.mjs — 对单个模组目录签发 aria.sig.json */
import fs from 'node:fs';
import path from 'node:path';
import { signModDirectory } from './lib/signing.mjs';

const targetDir = process.argv[2];
const keyEnvName = process.argv[3] || 'ARIA_SIGNING_KEY_JSON';

if (!targetDir) {
  console.error('用法: node tools/sign.mjs <mod-dir> [KEY_ENV_NAME]');
  process.exit(1);
}
const rawKey = process.env[keyEnvName];
if (!rawKey) {
  console.error(`缺少环境变量 ${keyEnvName}`);
  process.exit(1);
}
const keyJson = JSON.parse(rawKey);
const absDir = path.resolve(targetDir);
const manifest = JSON.parse(fs.readFileSync(path.join(absDir, 'manifest.json'), 'utf8'));
const sig = signModDirectory(absDir, {
  modId: manifest.id,
  modVersion: manifest.version || '1.0.0',
  keyJson,
});
console.log(`已签发 ${path.join(targetDir, 'aria.sig.json')} (${sig.keyId}, ${sig.digest.slice(0, 20)}…)`);
