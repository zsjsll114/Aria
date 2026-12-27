// Shipped WebP previews from Aria's 23 captured modes (docs/screenshots).
export const MODE_PERF_TIER = Object.freeze({
    cover: { tier: 'light', label: '轻量' },
    lyrics: { tier: 'light', label: '轻量' },
    flyin: { tier: 'light', label: '轻量' },
    letterpress: { tier: 'light', label: '轻量' },
    jizura: { tier: 'standard', label: '标准' },
    linebreak: { tier: 'light', label: '轻量' },
    mist: { tier: 'standard', label: '标准' },
    tempera: { tier: 'standard', label: '标准' },
    vitrail: { tier: 'standard', label: '标准' },
    weave: { tier: 'standard', label: '标准' },
    echomap: { tier: 'standard', label: '标准' },
    sumi: { tier: 'standard', label: '标准' },
    shadowplay: { tier: 'standard', label: '标准' },
    pv: { tier: 'standard', label: '标准' },
    astrolabe: { tier: 'standard', label: '标准' },
    focalcut: { tier: 'standard', label: '标准' },
    automaton: { tier: 'standard', label: '标准' },
    wordcloud: { tier: 'gpu3d', label: 'GPU 3D' },
    tunnel: { tier: 'gpu3d', label: 'GPU 3D' },
    dimension: { tier: 'gpu3d', label: 'GPU 3D' },
    prism: { tier: 'gpu3d', label: 'GPU 3D' },
    hakoniwa: { tier: 'gpu3d', label: 'GPU 3D' },
    voxelium: { tier: 'gpu3d', label: 'GPU 3D' },
});

export const MODE_THUMBNAILS = Object.freeze(Object.fromEntries(
    Object.keys(MODE_PERF_TIER).map(id => [id, 'src/img/modes/previews/' + id + '.webp'])
));

export function getModeThumbnail(modeId) {
    return Object.hasOwn(MODE_THUMBNAILS, modeId) ? MODE_THUMBNAILS[modeId] : MODE_THUMBNAILS.cover;
}

export function getModePerfTier(modeId) {
    return MODE_PERF_TIER[modeId] || { tier: 'standard', label: '标准' };
}
