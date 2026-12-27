import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web/src/app/180-boot-config.js', import.meta.url), 'utf8');
const startup = source.slice(source.indexOf('async function tryPreloadFromQueue('),
    source.indexOf('globalThis.previewEngineInstance = null;'));

function harness() {
    const calls = [];
    const context = vm.createContext({
        IS_WALLPAPER_MIRROR: false, initSongStarted: false, audio: null,
        playlist: [], currentTrackIndex: 0, calls,
        pickPlatformStartQueue: async () => ({ playlist: [1,2,3,4,5], trackIndex: 3 }),
        loadPlaylistTrack: async idx => calls.push(idx),
        pickInitialTrackSelection: () => ({ isDefault: true }),
        DEFAULT_SONG: { source: 'test' }, loadOnlineSong: async () => calls.push('fallback'),
        logInfo() {}, logWarn() {}, logError(...args) { throw new Error(String(args)); },
    });
    vm.runInContext(startup, context);
    return context;
}

for (const entry of ['initDefaultSong', 'preloadDefaultSong']) {
    test(entry + ' retries up to four tracks with wraparound before fallback', async () => {
        const boot = harness();
        await boot[entry]();
        assert.deepEqual(boot.calls, [3,4,0,1,'fallback']);
    });
    test(entry + ' preserves a queue installed while daily data is pending', async () => {
        const boot = harness();
        const task = boot[entry]();
        const replacement = ['selected'];
        boot.playlist = replacement;
        await task;
        assert.equal(boot.playlist, replacement);
        assert.deepEqual(boot.calls, []);
    });
    test(entry + ' stops retrying when the user changes tracks during loading', async () => {
        const boot = harness();
        boot.loadPlaylistTrack = async idx => {
            boot.calls.push(idx);
            boot.currentTrackIndex = 2;
            throw new Error('fixture timeout');
        };
        await boot[entry]();
        assert.equal(boot.currentTrackIndex, 2);
        assert.deepEqual(boot.calls, [3]);
    });
}
