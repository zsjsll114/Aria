#!/usr/bin/env node
/* tools/should-build.mjs — 部署前置熔断检查：验签或清单失败时中止发布 */
import { buildIndex } from './build-index.mjs';

try {
  buildIndex(process.cwd(), { requireSigned: process.argv.includes('--require-signed'), writeFiles: false });
  process.exit(0);
} catch (err) {
  console.error('[should-build] 跳过部署：', err.message);
  process.exit(1);
}
