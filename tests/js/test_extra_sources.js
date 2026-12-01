import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
    ALL_PLATFORM_IDS,
    EXTRA_SOURCE_IDS,
    EXTRA_SOURCE_LABELS,
    isExtraSource,
    isPlatformEnabledCached,
} from '../../web/src/services/extraSourcesApi.js';
import {
    channelMeta,
    platformKeyOf,
    RESOLVE_SOURCES,
    resolveSourceOf,
} from '../../web/src/services/playSource.js';
import {
    platformIconSvg,
    resolveSongSource,
    songSourceIconHtml,
} from '../../web/src/utils/platformIcons.js';

test('extraSourcesApi exposes all 11 platforms and safe cache defaults', () => {
    assert.equal(ALL_PLATFORM_IDS.length, 11);
    assert.equal(EXTRA_SOURCE_IDS.length, 8);
    for (const id of EXTRA_SOURCE_IDS) {
        assert.equal(isExtraSource(id), true);
        assert.ok(EXTRA_SOURCE_LABELS[id], `missing label for ${id}`);
        assert.equal(isPlatformEnabledCached(id), false, `${id} should default disabled`);
    }
    assert.equal(isExtraSource('netease'), false);
    assert.equal(isExtraSource('qq'), false);
    assert.equal(isExtraSource('kugou'), false);
    assert.equal(isPlatformEnabledCached('netease'), true);
    assert.equal(isPlatformEnabledCached('tencent'), true);
    assert.equal(isPlatformEnabledCached('kugou'), true);
});

test('playSource maps aliases, channels, and RESOLVE_SOURCES for all 11 platforms', () => {
    const aliasPairs = [
        ['bd', 'bodian'],
        ['ytm', 'ytmusic'],
        ['youtube', 'ytmusic'],
        ['sp', 'spotify'],
        ['soda', 'qishui'],
        ['am', 'apple'],
        ['applemusic', 'apple'],
        ['fnos', 'feiniu'],
        ['luoxue', 'lx'],
        ['subsonic', 'navidrome'],
    ];
    for (const [alias, expected] of aliasPairs) {
        assert.equal(platformKeyOf(alias), expected);
        assert.equal(RESOLVE_SOURCES.has(expected), true);
        assert.equal(resolveSourceOf({ source: alias }, 'tencent'), expected);
        const meta = channelMeta(expected);
        assert.equal(meta.tier, 'selfhost');
        assert.ok(meta.name.length > 0);
    }
});

test('platformIcons renders inline SVG and resolves keys for all 11 platforms', () => {
    for (const id of ALL_PLATFORM_IDS) {
        const icon = platformIconSvg(id);
        assert.match(icon, /^<(?:svg|img) /, `expected inline SVG or brand img for ${id}`);
        assert.equal(resolveSongSource(`${id}:track-42`), id);
        assert.equal(resolveSongSource({ key: `${id}:track-42` }), id);
        const badge = songSourceIconHtml({ source: id }, 14);
        assert.match(badge, /aria-src-badge/);
    }
});

test('lx-source-host.mjs loads a user script in vm sandbox and resolves audio URL', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'aria-lx-test-'));
    const port = 39205 + Math.floor(Math.random() * 500);
    const scriptPath = resolve(process.cwd(), 'scripts', 'lx-source-host.mjs');
    const child = spawn(process.execPath, [scriptPath], {
        env: {
            ...process.env,
            PORT: String(port),
            HOST: '127.0.0.1',
            ARIA_USER_DATA_DIR: tempDir,
        },
        stdio: 'ignore',
    });

    const base = `http://127.0.0.1:${port}`;
    try {
        let healthy = null;
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
            try {
                const r = await fetch(`${base}/health`);
                if (r.ok) {
                    healthy = await r.json();
                    break;
                }
            } catch {
                // 等待子进程监听就绪
            }
            await new Promise((r) => setTimeout(r, 150));
        }
        assert.ok(healthy && healthy.ok, 'lx-source-host should report healthy');

        const demoScript = `
/**
 * @name Demo LX Source
 * @description Test sandboxed LX custom source
 * @version 1.2.3
 * @author UnitTest
 */
const { EVENT_NAMES, on, send } = globalThis.lx;
on(EVENT_NAMES.request, async ({ action, source, info }) => {
  if (action === 'musicUrl') {
    return 'https://cdn.example.invalid/' + source + '/' + info.musicInfo.songmid + '.flac';
  }
  throw new Error('unsupported');
});
send(EVENT_NAMES.inited, {
  status: true,
  sources: {
    tx: { type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac'] },
  },
});
`;
        const impRes = await fetch(`${base}/scripts/import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: 'demo-lx.js', code: demoScript }),
        }).then((r) => r.json());
        assert.equal(impRes.ok, true);
        assert.equal(impRes.script.name, 'Demo LX Source');

        const resolveRes = await fetch(`${base}/resolve?src=tx&id=song001&quality=320k`).then((r) => r.json());
        assert.equal(resolveRes.ok, true);
        assert.equal(resolveRes.url, 'https://cdn.example.invalid/tx/song001.flac');

        const delRes = await fetch(`${base}/scripts/delete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: impRes.script.id }),
        }).then((r) => r.json());
        assert.equal(delRes.ok, true);
    } finally {
        child.kill();
        await new Promise((r) => setTimeout(r, 150));
        rmSync(tempDir, { recursive: true, force: true });
    }
});
