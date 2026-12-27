/* ============================================================
 * voxelium/atlasLoader.js — 像素图集与生物贴图懒加载器
 *
 * 强制 NearestFilter + generateMipmaps=false + SRGBColorSpace，
 * 配合 18×18 边缘扩边瓦片槽，确保 16×16 像素贴图在任意视角下锐利无渗色。
 * ============================================================ */
import { THREE } from '../hakoniwa/threeRef.js';
import { ATLAS_REV, ATLAS_W, ATLAS_H, ATLAS_CELL, ATLAS_TILE, ATLAS_TILES } from './atlasMeta.js';
import { logCatch } from '../../../services/log.js';

const REV_Q = `?v=${encodeURIComponent(ATLAS_REV)}`;
const ATLAS_DIFFUSE_URL = new URL(`./assets/blocks_atlas.png${REV_Q}`, import.meta.url).href;
const ATLAS_EMISSIVE_URL = new URL(`./assets/blocks_emissive.png${REV_Q}`, import.meta.url).href;
const ATLAS_HEIGHT_URL = new URL(`./assets/blocks_height.png${REV_Q}`, import.meta.url).href;
const ATLAS_NORMAL_URL = new URL(`./assets/blocks_normal.png${REV_Q}`, import.meta.url).href;
const ATLAS_ORM_URL = new URL(`./assets/blocks_orm.png${REV_Q}`, import.meta.url).href;
const PARTICLE_LEAVES_URL = new URL(`./assets/particles/particles_leaves.png${REV_Q}`, import.meta.url).href;
const PARTICLE_FIRE_URL = new URL(`./assets/particles/fire_anim.png${REV_Q}`, import.meta.url).href;

/**
 * 计算某个瓦片名在像素图集中的 UV 矩形（精确落于 18×18 扩边槽内部的 16×16 区域）
 * @param {string} tileName
 * @returns {{ u0: number, v0: number, u1: number, v1: number }}
 */
export function getTileUV(tileName) {
    const slot = ATLAS_TILES[tileName] || ATLAS_TILES.stone || [0, 0];
    const gx = slot[0];
    const gy = slot[1];
    // 像素中心微缩 0.04px 彻底消除边缘浮点漂移
    const pad = 1.04;
    const x0 = gx * ATLAS_CELL + pad;
    const x1 = gx * ATLAS_CELL + 1 + ATLAS_TILE - 0.04;
    // Canvas/PNG 原点在左上，Three.js Texture flipY=true 后 V=1 在顶部
    const yTop = gy * ATLAS_CELL + pad;
    const yBot = gy * ATLAS_CELL + 1 + ATLAS_TILE - 0.04;
    return {
        u0: x0 / ATLAS_W,
        u1: x1 / ATLAS_W,
        v1: 1.0 - yTop / ATLAS_H,
        v0: 1.0 - yBot / ATLAS_H,
    };
}

function loadPixelTexture(url, isColor = true, smooth = false) {
    return new Promise((resolve) => {
        const loader = new THREE.TextureLoader();
        loader.load(
            url,
            (tex) => {
                tex.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
                tex.minFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
                tex.generateMipmaps = false;
                tex.wrapS = THREE.ClampToEdgeWrapping;
                tex.wrapT = THREE.ClampToEdgeWrapping;
                tex.anisotropy = smooth ? 4 : 1;
                tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
                tex.needsUpdate = true;
                resolve(tex);
            },
            undefined,
            (err) => {
                logCatch('voxelium.atlas', err);
                const fallbackData = isColor
                    ? new Uint8Array([200, 200, 200, 255])
                    : (smooth ? new Uint8Array([128, 128, 255, 255]) : new Uint8Array([255, 210, 0, 255]));
                const fallback = new THREE.DataTexture(fallbackData, 1, 1);
                fallback.needsUpdate = true;
                resolve(fallback);
            }
        );
    });
}

// 只在共享图集首次加载时补充细节。每个瓦片独立采样，保留原有砖缝和矿粒的大尺度高度。
function buildRelief(atlas) {
    const maps = [atlas.diffuse, atlas.height, atlas.normal, atlas.orm];
    if (maps.some(tex => tex.isDataTexture || !tex.image)) return;
    if (
        atlas.diffuse.image.width !== ATLAS_W || atlas.diffuse.image.height !== ATLAS_H
        || atlas.height.image.width !== ATLAS_W * 2 || atlas.height.image.height !== ATLAS_H * 2
        || atlas.normal.image.width !== ATLAS_W * 2 || atlas.normal.image.height !== ATLAS_H * 2
        || atlas.orm.image.width !== ATLAS_W || atlas.orm.image.height !== ATLAS_H
    ) {
        return;
    }
    const layers = maps.map(({ image }) => {
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height);
        return { ctx, pixels, data: pixels.data };
    });
    const [albedo, height, normal, orm] = layers.map(layer => layer.data);
    const STONE_RE = /stone|andesite|slate|basalt|tuff|calcite|bedrock|gravel|ore|amethyst_block/;
    const WOOD_RE = /log|planks|barrel|door|crafting_table/;
    const SOIL_RE = /dirt|grass_|podzol|sand|moss_block|farmland/;
    const field = new Float32Array(256);
    // 预分配 38×38（含 ±1 邻域边界）detail 采样网格，每个瓦片仅算 1 次而非每像素 5 次
    const detailGrid = new Float32Array(38 * 38);
    const atlasW1 = ATLAS_W;
    const atlasW2 = ATLAS_W * 2;
    for (const [name, [tx, ty]] of Object.entries(ATLAS_TILES)) {
        const stone = STONE_RE.test(name);
        const wood = WOOD_RE.test(name);
        const soil = SOIL_RE.test(name);
        const planks = name.endsWith('_planks');
        const masonry = name === 'bricks' || name.endsWith('_bricks');
        const shelf = name === 'bookshelf';
        if (!stone && !wood && !soil && !masonry && !shelf) continue;
        // 这些瓦片的原图已经画出了深色缝。压浅规则沟槽，保留细木纹和砖面起伏。
        const relief = planks ? 0.32 : masonry ? 0.44 : shelf ? 0.5 : 1;
        const sqrtRelief = Math.sqrt(relief);
        const invMeanDenom = 1 / (wood ? 36 : 25);
        const amp = stone ? 0.19 : 0.135;
        const baseX1 = tx * ATLAS_CELL + 1;
        const baseY1 = ty * ATLAS_CELL + 1;
        const baseX2 = baseX1 * 2;
        const baseY2 = baseY1 * 2;
        let mean = 0;
        for (let py = 0; py < 16; py++) {
            const rowOff = ((baseY1 + py) * atlasW1 + baseX1) * 4;
            const fOff = py * 16;
            for (let px = 0; px < 16; px++) {
                const k = rowOff + px * 4;
                const v = (albedo[k] + 2 * albedo[k + 1] + albedo[k + 2]) * 0.25;
                field[fOff + px] = v;
                mean += v;
            }
        }
        mean *= 1 / 256;
        // 在半像素间插值并一次性填满 [-3..34] 网格（索引 = y+3, x+3），避免把像素边界都凸成独立小方块。
        if (!shelf) {
            for (let y = -3; y <= 34; y++) {
                const v = (y - 0.5) * 0.5;
                const b = Math.floor(v);
                const t = v - b;
                const omt = 1 - t;
                const row0 = (b & 15) * 16;
                const row1 = ((b + 1) & 15) * 16;
                const dgRow = (y + 3) * 38;
                for (let x = -3; x <= 34; x++) {
                    const u = (x - 0.5) * 0.5;
                    const a = Math.floor(u);
                    const s = u - a;
                    const oms = 1 - s;
                    const ax = a & 15;
                    const ax1 = (a + 1) & 15;
                    const luma = omt * (oms * field[row0 + ax] + s * field[row0 + ax1])
                        + t * (oms * field[row1 + ax] + s * field[row1 + ax1]);
                    detailGrid[dgRow + (x + 3)] = Math.tanh((luma - mean) * invMeanDenom) * amp;
                }
            }
        }
        const slope = shelf ? 0 : 1.65 * sqrtRelief;
        const ormRoughBase = wood ? 166 : 201;
        const inv1275 = 1 / 127.5;
        for (let y = -2; y < 34; y++) {
            const row2Off = ((baseY2 + y) * atlasW2 + baseX2) * 4;
            const dgRow = (y + 3) * 38;
            const evenY = (y & 1) === 0;
            const row1Off = evenY ? ((baseY1 + (y >> 1)) * atlasW1 + baseX1) * 4 : 0;
            for (let x = -2; x < 34; x++) {
                const i = row2Off + x * 4;
                const dxi = dgRow + (x + 3);
                const dC = shelf ? 0 : detailGrid[dxi];
                const h = dC * sqrtRelief;
                height[i] = 216 + (height[i] - 216) * relief + 255 * h;
                // 纹理 Y 轴朝下，切线空间的 V 轴朝上。
                const nx = (normal[i] * inv1275 - 1) * relief + (shelf ? 0 : (detailGrid[dxi - 1] - detailGrid[dxi + 1]) * slope);
                const ny = (normal[i + 1] * inv1275 - 1) * relief + (shelf ? 0 : (detailGrid[dxi + 38] - detailGrid[dxi - 38]) * slope);
                const nz = normal[i + 2] * inv1275 - 1;
                const k = 127.5 / Math.sqrt(nx * nx + ny * ny + nz * nz);
                normal[i] = 127.5 + nx * k;
                normal[i + 1] = 127.5 + ny * k;
                normal[i + 2] = 127.5 + nz * k;
                if (evenY && (x & 1) === 0) {
                    const j = row1Off + (x >> 1) * 4;
                    orm[j] = 255 - (255 - orm[j]) * relief + Math.min(h, 0) * 235 * relief;
                    if (orm[j + 2] < 50) orm[j + 1] = Math.max(orm[j + 1], ormRoughBase - h * 160);
                }
            }
        }
    }
    for (let i = 1; i < maps.length; i++) {
        layers[i].ctx.putImageData(layers[i].pixels, 0, 0);
        maps[i].image = layers[i].ctx.canvas;
        maps[i].needsUpdate = true;
    }
}

const RELIEF_WORKER_SRC = `
self.onmessage = async (ev) => {
    const { urls, ATLAS_W, ATLAS_H, ATLAS_CELL, ATLAS_TILES } = ev.data;
    try {
        const blobs = await Promise.all(urls.map(u => fetch(u).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })));
        const bitmaps = await Promise.all(blobs.map(b => createImageBitmap(b, { colorSpaceConversion: 'none' })));
        const [dImg, hImg, nImg, oImg] = bitmaps;
        if (
            dImg.width !== ATLAS_W || dImg.height !== ATLAS_H
            || hImg.width !== ATLAS_W * 2 || hImg.height !== ATLAS_H * 2
            || nImg.width !== ATLAS_W * 2 || nImg.height !== ATLAS_H * 2
            || oImg.width !== ATLAS_W || oImg.height !== ATLAS_H
        ) {
            self.postMessage({ ok: true, bitmaps }, bitmaps);
            return;
        }
        const layers = bitmaps.map((bmp) => {
            const c = new OffscreenCanvas(bmp.width, bmp.height);
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(bmp, 0, 0);
            const pixels = ctx.getImageData(0, 0, bmp.width, bmp.height);
            return { c, ctx, pixels, data: pixels.data };
        });
        const [albedo, height, normal, orm] = layers.map(l => l.data);
        const STONE_RE = /stone|andesite|slate|basalt|tuff|calcite|bedrock|gravel|ore|amethyst_block/;
        const WOOD_RE = /log|planks|barrel|door|crafting_table/;
        const SOIL_RE = /dirt|grass_|podzol|sand|moss_block|farmland/;
        const field = new Float32Array(256);
        const detailGrid = new Float32Array(38 * 38);
        const atlasW1 = ATLAS_W;
        const atlasW2 = ATLAS_W * 2;
        const inv1275 = 1 / 127.5;
        for (const [name, [tx, ty]] of Object.entries(ATLAS_TILES)) {
            const stone = STONE_RE.test(name);
            const wood = WOOD_RE.test(name);
            const soil = SOIL_RE.test(name);
            const planks = name.endsWith('_planks');
            const masonry = name === 'bricks' || name.endsWith('_bricks');
            const shelf = name === 'bookshelf';
            if (!stone && !wood && !soil && !masonry && !shelf) continue;
            const relief = planks ? 0.32 : masonry ? 0.44 : shelf ? 0.5 : 1;
            const sqrtRelief = Math.sqrt(relief);
            const invMeanDenom = 1 / (wood ? 36 : 25);
            const amp = stone ? 0.19 : 0.135;
            const baseX1 = tx * ATLAS_CELL + 1;
            const baseY1 = ty * ATLAS_CELL + 1;
            const baseX2 = baseX1 * 2;
            const baseY2 = baseY1 * 2;
            let mean = 0;
            for (let py = 0; py < 16; py++) {
                const rowOff = ((baseY1 + py) * atlasW1 + baseX1) * 4;
                const fOff = py * 16;
                for (let px = 0; px < 16; px++) {
                    const k = rowOff + px * 4;
                    const v = (albedo[k] + 2 * albedo[k + 1] + albedo[k + 2]) * 0.25;
                    field[fOff + px] = v;
                    mean += v;
                }
            }
            mean *= 1 / 256;
            if (!shelf) {
                for (let y = -3; y <= 34; y++) {
                    const v = (y - 0.5) * 0.5;
                    const b = Math.floor(v);
                    const t = v - b;
                    const omt = 1 - t;
                    const row0 = (b & 15) * 16;
                    const row1 = ((b + 1) & 15) * 16;
                    const dgRow = (y + 3) * 38;
                    for (let x = -3; x <= 34; x++) {
                        const u = (x - 0.5) * 0.5;
                        const a = Math.floor(u);
                        const s = u - a;
                        const oms = 1 - s;
                        const ax = a & 15;
                        const ax1 = (a + 1) & 15;
                        const luma = omt * (oms * field[row0 + ax] + s * field[row0 + ax1])
                            + t * (oms * field[row1 + ax] + s * field[row1 + ax1]);
                        detailGrid[dgRow + (x + 3)] = Math.tanh((luma - mean) * invMeanDenom) * amp;
                    }
                }
            }
            const slope = shelf ? 0 : 1.65 * sqrtRelief;
            const ormRoughBase = wood ? 166 : 201;
            for (let y = -2; y < 34; y++) {
                const row2Off = ((baseY2 + y) * atlasW2 + baseX2) * 4;
                const dgRow = (y + 3) * 38;
                const evenY = (y & 1) === 0;
                const row1Off = evenY ? ((baseY1 + (y >> 1)) * atlasW1 + baseX1) * 4 : 0;
                for (let x = -2; x < 34; x++) {
                    const i = row2Off + x * 4;
                    const dxi = dgRow + (x + 3);
                    const dC = shelf ? 0 : detailGrid[dxi];
                    const h = dC * sqrtRelief;
                    height[i] = 216 + (height[i] - 216) * relief + 255 * h;
                    const nx = (normal[i] * inv1275 - 1) * relief + (shelf ? 0 : (detailGrid[dxi - 1] - detailGrid[dxi + 1]) * slope);
                    const ny = (normal[i + 1] * inv1275 - 1) * relief + (shelf ? 0 : (detailGrid[dxi + 38] - detailGrid[dxi - 38]) * slope);
                    const nz = normal[i + 2] * inv1275 - 1;
                    const k = 127.5 / Math.sqrt(nx * nx + ny * ny + nz * nz);
                    normal[i] = 127.5 + nx * k;
                    normal[i + 1] = 127.5 + ny * k;
                    normal[i + 2] = 127.5 + nz * k;
                    if (evenY && (x & 1) === 0) {
                        const j = row1Off + (x >> 1) * 4;
                        orm[j] = 255 - (255 - orm[j]) * relief + Math.min(h, 0) * 235 * relief;
                        if (orm[j + 2] < 50) orm[j + 1] = Math.max(orm[j + 1], ormRoughBase - h * 160);
                    }
                }
            }
        }
        const out = [dImg];
        for (let i = 1; i < layers.length; i++) {
            layers[i].ctx.putImageData(layers[i].pixels, 0, 0);
            out.push(layers[i].c.transferToImageBitmap());
            bitmaps[i].close();
        }
        self.postMessage({ ok: true, bitmaps: out }, out);
    } catch (err) {
        self.postMessage({ ok: false, err: String(err && err.message || err) });
    }
};
`;

function _wrapBitmapTexture(bmp, isColor, smooth) {
    const tex = new THREE.Texture(bmp);
    tex.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    tex.minFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = smooth ? 4 : 1;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _loadReliefViaWorker() {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined' || typeof Blob === 'undefined') {
        return Promise.resolve(null);
    }
    return new Promise((resolve) => {
        let url = '';
        let worker = null;
        const finish = (val) => {
            if (worker) { worker.terminate(); worker = null; }
            if (url) { URL.revokeObjectURL(url); url = ''; }
            resolve(val);
        };
        try {
            url = URL.createObjectURL(new Blob([RELIEF_WORKER_SRC], { type: 'text/javascript' }));
            worker = new Worker(url);
            worker.onmessage = (ev) => {
                const msg = ev.data;
                if (msg && msg.ok && Array.isArray(msg.bitmaps) && msg.bitmaps.length === 4) {
                    const [d, h, n, o] = msg.bitmaps;
                    finish({
                        diffuse: _wrapBitmapTexture(d, true, false),
                        height: _wrapBitmapTexture(h, false, true),
                        normal: _wrapBitmapTexture(n, false, true),
                        orm: _wrapBitmapTexture(o, false, false),
                    });
                } else {
                    finish(null);
                }
            };
            worker.onerror = () => finish(null);
            worker.postMessage({
                urls: [ATLAS_DIFFUSE_URL, ATLAS_HEIGHT_URL, ATLAS_NORMAL_URL, ATLAS_ORM_URL],
                ATLAS_W,
                ATLAS_H,
                ATLAS_CELL,
                ATLAS_TILES,
            });
        } catch (err) {
            logCatch('voxelium.atlas.worker', err);
            finish(null);
        }
    });
}

let _sharedAtlasPromise = null;
const _entityTexCache = new Map();
const _particleTexCache = new Map();

/**
 * 加载共享 LabPBR 五通道像素图集（Complementary × Photon Fresh 结构视差光影包）：
 *   - diffuse ：纯净清新原版 16×16 像素漫反射（NearestFilter）
 *   - emissive：暖焰/紫晶/矿脉选择性 HDR 自发光（NearestFilter）
 *   - height  ：2× 去噪结构视差高度图（LinearFilter，驱动真 10 步 POM 砖缝/木纹/矿石深度视差）
 *   - normal  ：2× 结构倒角切线空间法线图集（LinearFilter，零颗粒噪点）
 *   - orm     ：线性 PBR 贴图（R=微腔体AO, G=逐像素粗糙度, B=逐像素金属度）
 *   - particlesLeaves：原版樱花花瓣（cherry_0..3）与落叶（leaf_0..3）像素精灵图集
 */
export function loadBlockAtlases() {
    if (!_sharedAtlasPromise) {
        _sharedAtlasPromise = Promise.all([
            _loadReliefViaWorker(),
            loadPixelTexture(ATLAS_EMISSIVE_URL, true, false),
            loadPixelTexture(PARTICLE_LEAVES_URL, true, false),
            loadPixelTexture(PARTICLE_FIRE_URL, true, false),
        ]).then(async ([workerMaps, emissive, particlesLeaves, fireAnim]) => {
            if (workerMaps) {
                return { ...workerMaps, emissive, particlesLeaves, fireAnim };
            }
            const [diffuse, height, normal, orm] = await Promise.all([
                loadPixelTexture(ATLAS_DIFFUSE_URL, true, false),
                loadPixelTexture(ATLAS_HEIGHT_URL, false, true),
                loadPixelTexture(ATLAS_NORMAL_URL, false, true),
                loadPixelTexture(ATLAS_ORM_URL, false, false),
            ]);
            const atlas = { diffuse, emissive, height, normal, orm, particlesLeaves, fireAnim };
            try {
                buildRelief(atlas);
            } catch (err) {
                logCatch('voxelium.atlas', err);
            }
            return atlas;
        });
    }
    return _sharedAtlasPromise;
}

/**
 * 按文件名懒加载原版像素粒子精灵图（如 'campfire_smoke.png'）
 * @param {string} filename
 */
export function loadParticleTexture(filename) {
    if (_particleTexCache.has(filename)) {
        return _particleTexCache.get(filename);
    }
    const url = new URL(`./assets/particles/${filename}${REV_Q}`, import.meta.url).href;
    const p = loadPixelTexture(url, true, false);
    _particleTexCache.set(filename, p);
    return p;
}

/**
 * 按文件名懒加载实体 64×64 / 64×32 像素贴图
 * @param {string} filename 如 'chicken_temperate.png'
 */
export function loadEntityTexture(filename) {
    if (_entityTexCache.has(filename)) {
        return _entityTexCache.get(filename);
    }
    const url = new URL(`./assets/entities/${filename}${REV_Q}`, import.meta.url).href;
    const p = loadPixelTexture(url, true);
    _entityTexCache.set(filename, p);
    return p;
}
