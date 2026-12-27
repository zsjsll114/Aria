import assert from 'node:assert/strict';
import {
    createPresetStore,
    makeArtistScopeKey,
    makeGlobalScopeKey,
    makePlaylistScopeKey,
    makeTrackScopeKey,
} from '../../web/src/core/studio/presetStore.js';
import { createWorkspaceRouter, HUB_OVERLAY_IDS, ROUTE_META } from '../../web/src/core/workspaceRouter.js';

function makeMemStorage() {
    const m = new Map();
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
    };
}

// 1. Scoped Preset Store: priority Temporary > Track > Playlist > Artist > Global
{
    const store = createPresetStore(makeMemStorage());
    const pGlobal = store.savePreset({ name: '全局默认', mode: 'cover', fontWeight: 500 });
    const pArtist = store.savePreset({ name: '方大同画册', mode: 'astrolabe', fontWeight: 600 });
    const pPlaylist = store.savePreset({ name: '日系箱庭', mode: 'hakoniwa', modeParams: { hakoniwaScene: 'nightstop' } });
    const pTrack = store.savePreset({ name: '三人游方庭', mode: 'voxelium', modeParams: { voxeliumScene: 'geode' } });

    const song = { source: 'qq', mid: '0039MnYb0qxYhV', title: '三人游', artist: '方大同' };
    store.bindPreset({ scopeKey: makeGlobalScopeKey(), scopeType: 'global', scopeLabel: '全局', presetId: pGlobal.id });
    assert.equal(store.resolveForContext({ song }).reason, 'global');
    assert.equal(store.resolveForContext({ song }).preset?.mode, 'cover');

    store.bindPreset({ scopeKey: makeArtistScopeKey('方大同'), scopeType: 'artist', scopeLabel: '方大同', presetId: pArtist.id });
    assert.equal(store.resolveForContext({ song }).reason, 'artist');
    assert.equal(store.resolveForContext({ song }).preset?.mode, 'astrolabe');

    store.bindPreset({ scopeKey: makePlaylistScopeKey('pl_jp'), scopeType: 'playlist', scopeLabel: '日系歌单', presetId: pPlaylist.id });
    assert.equal(store.resolveForContext({ song, playlistId: 'pl_jp' }).reason, 'playlist');
    assert.equal(store.resolveForContext({ song, playlistId: 'pl_jp' }).preset?.mode, 'hakoniwa');

    store.bindPreset({ scopeKey: makeTrackScopeKey(song), scopeType: 'track', scopeLabel: '三人游', presetId: pTrack.id });
    const hitTrack = store.resolveForContext({ song, playlistId: 'pl_jp' });
    assert.equal(hitTrack.reason, 'track');
    assert.equal(hitTrack.preset?.mode, 'voxelium');
    assert.equal(hitTrack.preset?.modeParams.voxeliumScene, 'geode');

    // Temporary override supersedes everything for the active song
    store.markTemporaryOverride(song);
    assert.equal(store.resolveForContext({ song, playlistId: 'pl_jp' }).reason, 'temporary');
    assert.equal(store.resolveForContext({ song, playlistId: 'pl_jp' }).preset, null);

    // Next song is NOT suppressed by previous song's temporary override
    const otherSong = { source: 'qq', mid: 'OTHER', title: '爱爱爱', artist: '方大同' };
    assert.equal(store.resolveForContext({ song: otherSong }).reason, 'artist');
    assert.equal(store.resolveForContext({ song: otherSong }).preset?.mode, 'astrolabe');

    // Recent modes & Resume session
    store.recordRecentMode('voxelium');
    store.recordRecentMode('hakoniwa');
    store.recordRecentMode('voxelium');
    assert.deepEqual(store.getRecentModes(), ['voxelium', 'hakoniwa']);

    store.saveResumeSession({ title: '三人游', artist: '方大同', currentTimeSec: 102, durationSec: 237, viewMode: 'voxelium' });
    const res = store.loadResumeSession();
    assert.equal(res?.title, '三人游');
    assert.equal(res?.currentTimeSec, 102);
    store.saveResumeSession({
        title: 'Resume', source: 'netease', id: '23',
        queuePreview: [
            {title: 'Online', source: 'qq', mid: 'abc', url: 'https://example.invalid/media?temp=1'},
            {title: 'Transient', source: 'local', url: 'blob:temporary'},
            {title: 'File', source: 'local', url: '/local_music/demo/a.flac'},
        ],
    });
    const restored = store.loadResumeSession().queuePreview;
    assert.deepEqual(restored.map(item => item.title), ['Online', 'File']);
    assert.equal(restored[0].url, '');
    assert.equal(restored[0].mid, 'abc');
    assert.equal(restored[1].url, '/local_music/demo/a.flac');

    // Deleting preset cleans up bindings referencing it
    store.deletePreset(pTrack.id);
    assert.equal(store.resolveForContext({ song, playlistId: 'pl_jp', ignoreTemporary: true }).reason, 'playlist');
}

// 2. Aria 4.0 Router routes (home / studio / localMusic + back/forward)
{
    assert.ok(HUB_OVERLAY_IDS.includes('ariaHomeOverlay'));
    assert.ok(HUB_OVERLAY_IDS.includes('ariaStudioOverlay'));
    assert.equal(ROUTE_META.home.overlayId, 'ariaHomeOverlay');
    assert.equal(ROUTE_META.studio.overlayId, 'ariaStudioOverlay');
    assert.equal(ROUTE_META.localMusic.workspace, 'library');

    const r = createWorkspaceRouter();
    r.navigate('home');
    assert.equal(r.snapshot().route, 'home');
    r.navigate('studio');
    assert.equal(r.snapshot().route, 'studio');
    r.back();
    assert.equal(r.snapshot().route, 'home');
    r.forward();
    assert.equal(r.snapshot().route, 'studio');
}

console.log('test_aria4_preset_store: OK');
