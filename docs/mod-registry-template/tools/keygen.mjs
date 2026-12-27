#!/usr/bin/env node
/* tools/keygen.mjs — 生成 Ed25519 通道签名密钥对 */
import { generateSigningKeyPair } from './lib/signing.mjs';

const args = process.argv.slice(2);
const readArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};

const channel = readArg('--channel', 'release');
const keyId = readArg('--id', `aria-${channel}-${new Date().getFullYear()}-1`);
const pair = generateSigningKeyPair({ keyId, channel });

console.log('=== 填入 keys/trusted-keys.json 的 publicEntry ===');
console.log(JSON.stringify(pair.publicEntry, null, 2));
console.log('\n=== 填入 GitHub Environment Secret 的私钥 JSON（严禁提交进仓库！） ===');
console.log(JSON.stringify(pair.secretJson));
