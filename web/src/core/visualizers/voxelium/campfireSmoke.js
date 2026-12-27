/* ============================================================
 * voxelium/campfireSmoke.js — 原版 Minecraft 篝火/烟囱像素炊烟精灵
 *
 * 采样自原版 `big_smoke_0.png .. big_smoke_11.png` 拼合的 192×16 像素条带，
 * 随炊烟袅袅上升依次演进 0→11 帧（从紧实白烟渐散为蓬松像素云雾），
 * 严控在玻璃生态龛顶盖下方自然消散，绝不穿顶。
 * ============================================================ */
import { THREE } from '../hakoniwa/threeRef.js';
import { loadParticleTexture } from './atlasLoader.js';

const FRAME_COUNT = 12;

/**
 * 在指定世界坐标处构建一组原版像素篝火炊烟精灵
 * @param {[number, number, number]} origin 世界坐标起点 [x, y, z]
 * @param {object} [opts]
 * @returns {Promise<{ group: any, update: (t: number) => void }>}
 */
export async function createCampfireSmoke(origin, opts = {}) {
    const baseTex = await loadParticleTexture('campfire_smoke.png');
    const count = opts.count ?? 6;
    const rise = opts.rise ?? 0.62;
    const speed = opts.speed ?? 0.22;
    const baseScale = opts.scale ?? 0.22;
    const maxOpacity = opts.opacity ?? 0.72;
    const windX = opts.windX ?? 0.14;
    const windZ = opts.windZ ?? -0.05;

    const group = new THREE.Group();
    group.name = 'voxel_campfire_smoke';
    const puffs = [];

    for (let i = 0; i < count; i++) {
        // 每缕烟雾独立 UV 偏移切片（复用同一张 GPU 纹理 image，零额外显存）
        const frameTex = baseTex.clone();
        frameTex.repeat.set(1 / FRAME_COUNT, 1);
        frameTex.offset.set(0, 0);
        frameTex.needsUpdate = true;

        const mat = new THREE.SpriteMaterial({
            map: frameTex,
            color: new THREE.Color(0xf2eee7),
            transparent: true,
            opacity: maxOpacity,
            depthWrite: false,
            alphaTest: 0.05,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.renderOrder = 5;
        sprite.position.set(origin[0], origin[1] + (i / count) * rise, origin[2]);
        group.add(sprite);
        puffs.push({ sprite, mat, tex: frameTex, phase: i / count, lastFrame: -1 });
    }

    return {
        group,
        update(t) {
            for (let i = 0; i < puffs.length; i++) {
                const p = puffs[i];
                const prog = (t * speed + p.phase) % 1;
                const frame = Math.min(FRAME_COUNT - 1, Math.floor(prog * FRAME_COUNT));
                if (frame !== p.lastFrame) {
                    p.lastFrame = frame;
                    p.tex.offset.x = frame / FRAME_COUNT;
                }
                p.sprite.position.set(
                    origin[0] + Math.sin(t * 1.05 + i * 1.4) * 0.045 + prog * windX,
                    origin[1] + prog * rise,
                    origin[2] + Math.cos(t * 0.88 + i * 1.1) * 0.035 + prog * windZ
                );
                const sc = baseScale * (0.72 + prog * 0.85);
                p.sprite.scale.set(sc, sc, 1);
                p.mat.opacity = Math.sin(Math.min(1, prog * 1.15) * Math.PI) * (1 - prog * 0.35) * maxOpacity;
            }
        },
    };
}
