import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    VOXELIUM_SCENE_META,
    VOXELIUM_SCENE_IDS,
    resolveVoxeliumScene,
    voxeliumTrackKey,
    resolveDynamicEmotionScene,
    resolveVoxeliumWeather,
    resolveVoxeliumLighting,
    pickVoxeliumShot,
    buildVoxeliumLyricUnits,
} from '../../web/src/core/visualizers/voxelium/sceneResolver.js';
import { compileVoxelWorldBuffers } from '../../web/src/core/visualizers/voxelium/voxelMesher.js';
import { createWaterMaterial } from '../../web/src/core/visualizers/voxelium/water.js';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { createPlinth, updateInscription } from '../../web/src/core/visualizers/voxelium/displayCase.js';
import { buildCottageWorld } from '../../web/src/core/visualizers/voxelium/scenes/cottage.js';
import { buildMineshaftWorld } from '../../web/src/core/visualizers/voxelium/scenes/mineshaft.js';
import { buildGeodeWorld } from '../../web/src/core/visualizers/voxelium/scenes/geode.js';
import { buildCoopWorld } from '../../web/src/core/visualizers/voxelium/scenes/coop.js';
import { buildVillageWorld } from '../../web/src/core/visualizers/voxelium/scenes/village.js';
import { buildForestWorld } from '../../web/src/core/visualizers/voxelium/scenes/forest.js';
import { buildValleyWorld } from '../../web/src/core/visualizers/voxelium/scenes/valley.js';
import { buildRiverWorld } from '../../web/src/core/visualizers/voxelium/scenes/river.js';
import { buildNetherPortalWorld } from '../../web/src/core/visualizers/voxelium/scenes/nether_portal.js';
import { buildEndPortalWorld } from '../../web/src/core/visualizers/voxelium/scenes/end_portal.js';
import { buildEndIslandWorld } from '../../web/src/core/visualizers/voxelium/scenes/end_island.js';
import { buildEndCityWorld } from '../../web/src/core/visualizers/voxelium/scenes/end_city.js';
import { buildBastionWorld } from '../../web/src/core/visualizers/voxelium/scenes/bastion.js';
import { buildStrongholdWorld } from '../../web/src/core/visualizers/voxelium/scenes/stronghold.js';
import { buildGhostForestWorld } from '../../web/src/core/visualizers/voxelium/scenes/ghost_forest.js';
import { GroundWanderBrain, FlyingWanderBrain, RailCartBrain, isAirPointClear } from '../../web/src/core/visualizers/voxelium/mobActors.js';
import { DEFAULT_SETTINGS } from '../../web/src/config/defaults.js';
import { collectSchemaModeVars, APPEARANCE_MODE_MAP } from '../../web/src/config/appearanceSchema.js';
import { MODE_FIELDS_BY_MODE, VIEW_MODES, encodeRecipe, decodeRecipe } from '../../web/src/core/vfxRecipe.js';

// 直接检查居中后的渲染网格，避免场景里设置了 level 但网格仍然水平。
function waterProfile(world) {
    const { water: { positions, normals }, size } = compileVoxelWorldBuffers(world);
    return (x, z, y, side = false) => {
        const heights = new Set();
        for (let i = 0; i < positions.length; i += 3) {
            if (positions[i] + size[0] / 2 !== x || positions[i + 2] + size[2] / 2 !== z) continue;
            if (side ? normals[i + 1] !== 0 : normals[i + 1] <= 0) continue;
            const h = positions[i + 1] - y;
            if (h > 0 && h <= 1) heights.add(h);
        }
        assert.equal(heights.size, 1, `水面缺失或接缝高度不一致 (${x},${y},${z})`);
        return [...heights][0];
    };
}

test('村庄喷泉四向对称下倾，斜面外沿与水帘相接', () => {
    const height = waterProfile(buildVillageWorld());
    const center = height(15.5, 16, 7);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const sample = (r, side) => height(15.5 + r * dx, 16.5 + r * dz, 7, side);
        assert.equal(sample(0.5), center);
        const edge = sample(1.5);
        assert.ok(center > sample(1) && sample(1) > edge && center - edge > 0.3);
        assert.equal(edge, sample(1.5, true));
        assert.equal(height(15.5 + 1.5 * dx, 16.5 + 1.5 * dz, 6, true), 1);
    }
});

test('喷泉内角两侧水帘共边，并在石柱共边处优先通过深度测试', () => {
    const compiled = compileVoxelWorldBuffers(buildVillageWorld());
    const { positions, normals } = compiled.water;
    const { size } = compiled;
    for (const x of [15, 16]) {
        for (const z of [16, 17]) {
            const faces = new Set();
            for (let i = 0; i < positions.length; i += 3) {
                if (positions[i] + size[0] / 2 !== x || positions[i + 2] + size[2] / 2 !== z) continue;
                if (positions[i + 1] !== 6 && positions[i + 1] !== 7) continue;
                if (normals[i + 1] === 0) faces.add([positions[i + 1], normals[i], normals[i + 2]].join(','));
            }
            assert.equal(faces.size, 4, `内角 ${x},${z} 的上下端应各有两个侧面`);
        }
    }
    const material = createWaterMaterial(THREE, compiled, { diffuse: null }, {}, true);
    try {
        assert.ok(material.polygonOffset && material.polygonOffsetFactor < 0);
        assert.equal(material.depthTest, true);
        assert.equal(material.depthWrite, false);
    } finally {
        material.dispose();
    }
});

test('喷泉侧壁仅入水边带水花，水帘中间接缝保持连续', () => {
    const { water: { positions, normals, uvs } } = compileVoxelWorldBuffers(buildVillageWorld());
    const directions = new Set();
    for (let i = 0; i < positions.length / 3; i++) {
        const y = positions[i * 3 + 1];
        if (normals[i * 3 + 1] !== 0 || y < 6 || uvs[i * 2] >= 0) continue;
        assert.equal(uvs[i * 2], y === 6 ? -2 : -1);
        if (y === 6) directions.add([normals[i * 3], normals[i * 3 + 2]].join(','));
    }
    assert.equal(directions.size, 4);
});

test('山谷静水保持水平，山谷和晶洞的水面向崖外逐级降低', () => {
    const valley = waterProfile(buildValleyWorld());
    assert.equal(valley(12, 1, 9), valley(12, 2, 9));
    for (let z = 2; z < 6; z++) assert.ok(valley(12, z, 9) > valley(12, z + 1, 9));
    const geode = waterProfile(buildGeodeWorld());
    assert.ok(geode(14.5, 7, 5) > geode(14.5, 8, 5));
    assert.ok(geode(14.5, 8, 5) > geode(14.5, 9, 5));
});

test('V1 全维度十五套生态龛均通过 MC 结构合法性与水体边界校验（无浮空物/未围合水体/未知方块）', () => {
    const builders = {
        cottage: buildCottageWorld,
        mineshaft: buildMineshaftWorld,
        geode: buildGeodeWorld,
        coop: buildCoopWorld,
        village: buildVillageWorld,
        forest: buildForestWorld,
        valley: buildValleyWorld,
        river: buildRiverWorld,
        nether_portal: buildNetherPortalWorld,
        end_portal: buildEndPortalWorld,
        end_island: buildEndIslandWorld,
        end_city: buildEndCityWorld,
        bastion: buildBastionWorld,
        stronghold: buildStrongholdWorld,
        ghost_forest: buildGhostForestWorld,
    };
    for (const [id, build] of Object.entries(builders)) {
        const world = build();
        const check = world.validate();
        assert.equal(check.ok, true, `${id} 结构校验失败: ${check.issues.join('; ')}`);
        assert.ok(check.stats.blockCount >= 450, `${id} 方块体量过小: ${check.stats.blockCount}`);
        assert.ok(check.stats.lightSources >= 2, `${id} 缺少真实方块光源`);
    }
});

test('V2 体素编译输出有限几何、启用隐藏面剔除与 4 角平滑 AO 色阶且面数在预算内（且针叶林无空中针叶）', () => {
    const worlds = [
        ['cottage', buildCottageWorld(), false],
        ['mineshaft', buildMineshaftWorld(), true],
        ['geode', buildGeodeWorld(), true],
        ['coop', buildCoopWorld(), false],
        ['village', buildVillageWorld(), false],
        ['forest', buildForestWorld(), false],
        ['valley', buildValleyWorld(), false],
        ['river', buildRiverWorld(), false],
        ['nether_portal', buildNetherPortalWorld(), false],
        ['end_portal', buildEndPortalWorld(), true],
        ['end_island', buildEndIslandWorld(), false],
        ['end_city', buildEndCityWorld(), false],
        ['bastion', buildBastionWorld(), true],
        ['stronghold', buildStrongholdWorld(), true],
        ['ghost_forest', buildGhostForestWorld(), false],
    ];
    for (const [id, world, underground] of worlds) {
        const compiled = compileVoxelWorldBuffers(world, { underground });
        const totalTris = compiled.opaque.triangleCount + compiled.cutout.triangleCount + compiled.translucent.triangleCount;
        assert.ok(totalTris > 800 && totalTris < 38000, `${id} 三角面数越界: ${totalTris}`);

        for (const bucket of [compiled.opaque, compiled.cutout, compiled.translucent, compiled.flame]) {
            for (let i = 0; i < bucket.positions.length; i++) {
                assert.ok(Number.isFinite(bucket.positions[i]), `${id} 含非法坐标 NaN/Inf`);
            }
            for (let i = 0; i < bucket.colors.length; i++) {
                assert.ok(Number.isFinite(bucket.colors[i]), `${id} 含非法顶点色`);
            }
        }
        if (['cottage', 'river', 'forest', 'nether_portal', 'bastion', 'ghost_forest'].includes(id)) {
            assert.ok(compiled.flame.triangleCount >= 4, `${id} 篝火/火焰未编译到动态火焰通道`);
        }
        // 验证 4 角 AO 与体素光照产生了明暗层次变化
        let minC = Infinity; let maxC = -Infinity;
        for (let i = 0; i < compiled.opaque.colors.length; i++) {
            const v = compiled.opaque.colors[i];
            if (v < minC) minC = v;
            if (v > maxC) maxC = v;
        }
        assert.ok(maxC - minC > 0.25, `${id} AO/光照对比度过平: ${minC}..${maxC}`);

        // 确认针叶林绝不产生空中飘落针叶
        for (const lp of (compiled.leafPaths || [])) {
            assert.notEqual(lp.species?.id, 'spruce_leaves');
        }
    }
});

// 静态方块只按共面连接，避免把斜对角接触当成支撑。末地船独立悬浮。
function connectedParts(w) {
    const remaining = new Set();
    const key = (x, y, z) => x + w.sizeX * (z + y * w.sizeZ);
    for (let y = 0; y < w.sizeY; y++) {
        for (let z = 0; z < w.sizeZ; z++) {
            for (let x = 0; x < w.sizeX; x++) {
                if (w.get(x, y, z)) remaining.add(key(x, y, z));
            }
        }
    }
    const parts = [];
    for (const start of remaining) {
        const pending = [start];
        remaining.delete(start);
        const part = new Map();
        while (pending.length) {
            const i = pending.pop();
            const x = i % w.sizeX;
            const z = Math.floor(i / w.sizeX) % w.sizeZ;
            const y = Math.floor(i / (w.sizeX * w.sizeZ));
            const id = w.get(x, y, z).id;
            part.set(id, (part.get(id) || 0) + 1);
            for (const [a, b, c] of [[x-1,y,z], [x+1,y,z], [x,y-1,z], [x,y+1,z], [x,y,z-1], [x,y,z+1]]) {
                if (w.inBounds(a, b, c) && remaining.delete(key(a, b, c))) pending.push(key(a, b, c));
            }
        }
        parts.push(part);
    }
    return parts;
}

test('末地门框四边朝内，眼睛齐全，门框四角和两侧留空', () => {
    const world = buildEndPortalWorld();
    for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
            const cell = world.get(8 + dx, 6, 7 + dz);
            const edgeX = Math.abs(dx) === 2;
            const edgeZ = Math.abs(dz) === 2;
            if (edgeX === edgeZ) {
                assert.ok(!cell);
                continue;
            }
            const facing = edgeX ? (dx < 0 ? 'east' : 'west') : (dz < 0 ? 'south' : 'north');
            assert.equal(cell.id, 'end_portal_frame');
            assert.equal(cell.p.facing, facing);
            assert.equal(cell.p.eye, true);
        }
    }
    for (const x of [5, 11]) assert.ok(!world.get(x, 6, 7));
});

test('八个场景中只有末地船独立悬空，塔楼、路灯、化石与地形相连', () => {
    for (const build of [buildVillageWorld, buildBastionWorld, buildNetherPortalWorld, buildEndPortalWorld,
        buildStrongholdWorld, buildEndIslandWorld, buildGhostForestWorld]) {
        assert.equal(connectedParts(build()).length, 1, build.name);
    }
    const city = connectedParts(buildEndCityWorld());
    assert.equal(city.length, 2);
    const ship = city.find(part => part.has('obsidian'));
    assert.equal(ship.get('chest'), 2);
    assert.ok(!ship.has('end_stone'));
});

test('搭桥与布置火焰保留宝藏、废墟宝箱和平滑石半砖', () => {
    const [treasure] = connectedParts(buildBastionWorld());
    assert.equal(treasure.get('gold_block'), 19);
    assert.equal(treasure.get('chest'), 1);
    const ruins = buildNetherPortalWorld();
    assert.equal(ruins.get(8, 5, 13)?.id, 'chest');
    assert.ok(connectedParts(ruins)[0].has('smooth_stone_slab'));
    assert.ok(connectedParts(buildVillageWorld())[0].has('smooth_stone_slab'));
    assert.equal(connectedParts(buildEndPortalWorld())[0].get('end_portal_frame'), 12);
});

test('铭牌凸字保留内孔，螺钉槽底低于弧面', () => {
    const base = createPlinth();
    const data = new Uint8ClampedArray(64 * 64 * 4);
    for (let y = 8; y < 56; y++) {
        for (let x = 8; x < 56; x++) {
            if (x < 20 || x >= 44 || y < 20 || y >= 44) data[(y * 64 + x) * 4 + 3] = 255;
        }
    }
    updateInscription(base, { data, width: 64, height: 64 });
    base.updateMatrixWorld();
    const hit = (mesh, x, y) => {
        const start = mesh.localToWorld(new THREE.Vector3(x, y, 1));
        return new THREE.Raycaster(start, new THREE.Vector3(0, 0, -1)).intersectObject(mesh)[0];
    };
    const letters = base.userData.letters;
    assert.equal(hit(letters, 0, 0), undefined);
    assert.ok(hit(letters, 0.7, 0).distance < 1);
    const screws = [];
    base.traverse(obj => { if (obj.name === 'voxelium_slotted_screw') screws.push(obj); });
    assert.equal(screws.length, 2);
    for (const screw of screws) {
        assert.ok(hit(screw, 0, 0).distance > hit(screw, 0, 0.014).distance + 0.01);
    }
});

test('矿井水体可穿透水格并命中河床和灯笼', () => {
    const world = buildMineshaftWorld();
    const { waterCells } = compileVoxelWorldBuffers(world, { underground: true });
    const index = (x, y, z) => 4 * (x + world.sizeX * (y + world.sizeY * z));
    assert.equal(waterCells[index(12, 2, 16)], 0);
    assert.ok(waterCells[index(12, 0, 16)] > 0);
    assert.equal(waterCells[index(6, 4, 14) + 3], 255);
});

test('V3 情绪选景、动态曲中转场冷却与天气/昼夜解析规则稳定覆盖全部场景', () => {
    assert.equal(resolveVoxeliumScene('geode', { title: 'sunny' }), 'geode');
    assert.equal(resolveVoxeliumScene('auto', { title: '星河与紫水晶梦境' }), 'geode');
    assert.equal(resolveVoxeliumScene('auto', { title: '深渊摇滚隧道' }), 'mineshaft');
    assert.equal(resolveVoxeliumScene('auto', { title: '晴朗田园牧歌' }), 'coop');
    assert.equal(resolveVoxeliumScene('auto', { title: '黄昏木屋归途' }), 'cottage');
    assert.equal(resolveVoxeliumScene('auto', { title: '小镇广场喷泉集市' }), 'village');
    assert.equal(resolveVoxeliumScene('auto', { title: '白桦森林萤火露营' }), 'forest');
    assert.equal(resolveVoxeliumScene('auto', { title: '雪山樱花峡谷' }), 'valley');
    assert.equal(resolveVoxeliumScene('auto', { title: '石桥小河渡口远航' }), 'river');
    assert.equal(resolveVoxeliumScene('auto', { title: '地狱传送门烈火' }), 'nether_portal');
    assert.equal(resolveVoxeliumScene('auto', { title: '末地传送门仪式' }), 'end_portal');
    assert.equal(resolveVoxeliumScene('auto', { title: '黑洞吸积盘末地主岛' }), 'end_island');
    assert.equal(resolveVoxeliumScene('auto', { title: '末地城悬浮飞船' }), 'end_city');
    assert.equal(resolveVoxeliumScene('auto', { title: '猪灵堡垒熔岩宝库' }), 'bastion');
    assert.equal(resolveVoxeliumScene('auto', { title: '末地要塞古老图书馆' }), 'stronghold');
    assert.equal(resolveVoxeliumScene('auto', { title: '幽魂森林灵魂鬼火' }), 'ghost_forest');

    // 无关键词歌曲应经确定性哈希覆盖全部 15 个场景
    const seen = new Set();
    for (let i = 0; i < 160; i++) {
        seen.add(resolveVoxeliumScene('auto', { title: `Track-${i}`, artist: `Art-${i}` }));
    }
    for (const id of VOXELIUM_SCENE_IDS) {
        assert.ok(seen.has(id), `哈希抽签未覆盖场景 ${id}`);
    }

    // 动态情绪切景：手动指定或冷却期内不触发，满足冷却且意象/能量切换才触发
    assert.equal(resolveDynamicEmotionScene({
        currentSceneId: 'cottage', preferredScene: 'cottage', emotionSwitchEnabled: true,
        timeSec: 45, lastSwitchSec: -999, lineText: '星河与水晶闪耀', sectionRole: 'chorus', energy: 0.8,
    }), null);
    assert.equal(resolveDynamicEmotionScene({
        currentSceneId: 'cottage', preferredScene: 'auto', emotionSwitchEnabled: true,
        timeSec: 35, lastSwitchSec: 20, lineText: '星河与水晶闪耀', sectionRole: 'chorus', energy: 0.8,
    }), null);
    assert.equal(resolveDynamicEmotionScene({
        currentSceneId: 'cottage', preferredScene: 'auto', emotionSwitchEnabled: true,
        timeSec: 50, lastSwitchSec: 10, lineText: '星河与水晶闪耀', sectionRole: 'chorus', energy: 0.8,
    }), 'geode');

    // 天气与昼夜：地下/下界/末地场景绝不下主世界雨雪
    assert.equal(resolveVoxeliumWeather('auto', 'mineshaft', { title: '暴雨倾盆' }), VOXELIUM_SCENE_META.mineshaft.defaultWeather);
    assert.equal(resolveVoxeliumWeather('auto', 'end_island', { title: '暴雨倾盆' }), VOXELIUM_SCENE_META.end_island.defaultWeather);
    assert.equal(resolveVoxeliumWeather('auto', 'bastion', { title: '冬日飘雪' }), VOXELIUM_SCENE_META.bastion.defaultWeather);
    assert.equal(resolveVoxeliumWeather('auto', 'cottage', { title: '雨夜离别' }), 'rain');
    assert.equal(resolveVoxeliumWeather('auto', 'coop', { title: '冬日飘雪' }), 'snow');
    assert.equal(resolveVoxeliumLighting('auto', 'coop', { title: '午夜月光' }), 'night');
    assert.equal(resolveVoxeliumLighting('auto', 'end_island', { title: '晴朗正午' }), 'end');
    assert.equal(resolveVoxeliumLighting('auto', 'bastion', { title: '晴朗正午' }), 'nether');
    assert.equal(pickVoxeliumShot('chorus', true), 2);
    assert.equal(pickVoxeliumShot('intro', false), 0);
});

test('V4 defaults / appearanceSchema / vfxRecipe 三方键完整同步且往返无损', () => {
    assert.ok(VIEW_MODES.includes('voxelium'));
    assert.ok(APPEARANCE_MODE_MAP.voxelium);
    const defKeys = Object.keys(DEFAULT_SETTINGS.modeSettings.voxelium);
    const recipeKeys = new Set(MODE_FIELDS_BY_MODE.voxelium);
    for (const k of defKeys) {
        assert.ok(recipeKeys.has(k), `vfxRecipe 缺少 defaults 键: ${k}`);
    }
    for (const k of collectSchemaModeVars('voxelium')) {
        assert.ok(recipeKeys.has(k), `vfxRecipe 缺少 appearanceSchema 键: ${k}`);
    }

    const code = encodeRecipe({
        sv: 1,
        mode: 'voxelium',
        modeSettings: {
            voxelium: {
                voxeliumScene: 'end_island',
                voxeliumFrame: 'glass',
                voxeliumWeather: 'fireflies',
                voxeliumLighting: 'end',
                voxeliumEmotionSwitch: true,
                voxeliumTransition: 'lift',
                voxeliumCamera: 'narrative',
                voxeliumDiegetic: true,
                voxeliumLyricPos: 'top-left',
                fontSize: 1.1,
                emotionGlow: 14,
            },
        },
    });
    const decoded = decodeRecipe(code);
    assert.equal(decoded.ok, true, `配方往返失败: ${JSON.stringify(decoded.errors)}`);
    assert.equal(decoded.recipe.mode, 'voxelium');
    assert.equal(decoded.recipe.modeSettings.voxelium.voxeliumScene, 'end_island');
    assert.equal(decoded.recipe.modeSettings.voxelium.voxeliumLighting, 'end');
});

test('V5 双语分词保留英文空格且零时长防除零 NaN', () => {
    const units = buildVoxeliumLyricUnits({
        original: 'Hold on tight',
        words: [
            { text: 'Hold', start: 1000, end: 1000 },
            { text: 'on', start: 1300, end: 1600 },
            { text: 'tight', start: 1600, end: 2100 },
        ],
    }, 1000, 2100);
    assert.equal(units.map((u) => u.text).join(''), 'Hold on tight');
    assert.ok(units.every((u) => Number.isFinite(u.start) && Number.isFinite(u.end) && u.end > u.start));
});

test('V6 轻量自主 AI 实体 60 秒长程模拟严守边界、零穿墙且轨迹非固定循环', () => {
    const coopWorld = buildCoopWorld();
    const chicken = new GroundWanderBrain({
        world: coopWorld,
        bx: 6.5,
        by: 5.0,
        bz: 10.5,
        bounds: { minX: 3.3, maxX: 11.4, minZ: 7.4, maxZ: 13.4 },
        allowedPred: (bx, bz) => !(bx < 7.8 && bz < 8.1) && !(bx > 9.4 && bz > 9.3 && bz < 11.6) && !(bx > 9.3 && bz < 8.5),
        walkSpeed: 0.88,
        seed: 1337,
    });
    const bee = new FlyingWanderBrain({
        world: coopWorld,
        bx: 14.2,
        by: 7.6,
        bz: 10.4,
        bounds: { minX: 8.0, maxX: 16.0, minY: 6.4, maxY: 9.6, minZ: 6.8, maxZ: 15.8 },
        pois: [[14.5, 7.6, 7.2], [14.0, 6.7, 11.2], [12.2, 6.8, 15.2]],
        clearance: 0.56,
        seed: 2026,
    });
    const cart = new RailCartBrain({ minCoord: 5.2, maxCoord: 14.8, startCoord: 9.4, seed: 42 });

    const seenStates = new Set();
    const cartStops = new Set();
    for (let step = 1; step <= 1800; step++) {
        const t = step * (1 / 30);
        chicken.step(t, 1 / 30);
        bee.step(t, 1 / 30);
        cart.step(t, 1 / 30);

        seenStates.add(chicken.state);
        assert.ok(chicken.bx >= 3.25 && chicken.bx <= 11.45, `小鸡越界 X=${chicken.bx}`);
        assert.ok(chicken.bz >= 7.35 && chicken.bz <= 13.45, `小鸡越界 Z=${chicken.bz}`);
        assert.ok(Number.isFinite(chicken.bx) && Number.isFinite(chicken.by) && Number.isFinite(chicken.bz));

        assert.ok(bee.by >= 6.35 && bee.by <= 9.65, `蜜蜂高度越界 Y=${bee.by}`);
        assert.ok(isAirPointClear(coopWorld, bee.bx, bee.by, bee.bz, 0.3), `蜜蜂穿模 (${bee.bx},${bee.by},${bee.bz})`);

        assert.ok(cart.pos >= 5.19 && cart.pos <= 14.81, `矿车脱轨 X=${cart.pos}`);
        if (cart.state === 'wait') cartStops.add(Math.round(cart.pos));
    }
    assert.ok(seenStates.has('walk') && seenStates.has('idle'), '小鸡未呈现停走自主状态切换');
    assert.ok(cartStops.size >= 2, '矿车未在两端/站点平稳停靠');
});

test('auto routing uses the recording, not the spelling of an AI mood', () => {
    const tracks = Array.from({length: 48}, (_, i) => ({ source: 'local', id: i + 1, name: 'Opus', singer: 'A' }));
    for (const mood of ['classical', 'neutral', 'romantic']) {
        const scenes = tracks.map(track => resolveVoxeliumScene('auto', track, {mood}));
        assert.ok(new Set(scenes).size >= 4, mood);
        assert.deepEqual(scenes, tracks.map(track => resolveVoxeliumScene('auto', track, {mood})));
    }
    assert.notEqual(voxeliumTrackKey({ name: 'a', singer: 'x' }), voxeliumTrackKey({ name: 'b', singer: 'y' }));
    assert.notEqual(voxeliumTrackKey(null, [{original:'a'}]), voxeliumTrackKey(null, [{original:'b'}]));
});

test('unmapped mood holds; section cuts avoid recent scenes and cannot repeat inside a section', () => {
    const common = {currentSceneId: 'stronghold', timeSec: 62, lastSwitchSec: 28, sectionId: 3, trackKey: 'track A'};
    const ai = mood => ({emotionSegments:[{start:50,end:90,mood}]});
    assert.equal(resolveDynamicEmotionScene({...common, aiData:ai('neutral')}), null);
    const romance = resolveDynamicEmotionScene({...common, aiData:ai('romantic')});
    assert.ok(['cottage','river','forest','geode','valley'].includes(romance));
    assert.equal(resolveDynamicEmotionScene({...common, aiData:ai('romantic'),sectionAvailable:false}), null);
    const chorus = {...common, sectionRole:'chorus', energy:0.9, previousScenes:['valley','village','river']};
    const cut = resolveDynamicEmotionScene(chorus);
    assert.ok(cut && !['end_portal','stronghold',...chorus.previousScenes].includes(cut));
    assert.equal(cut,resolveDynamicEmotionScene(chorus));
    assert.equal(resolveDynamicEmotionScene({...chorus, emotionSwitchEnabled:false}),null);
    assert.equal(resolveDynamicEmotionScene({...chorus, preferredScene:'end_portal'}),null);
    assert.equal(resolveDynamicEmotionScene({...chorus, lastSwitchSec:50}),null);
    assert.equal(resolveDynamicEmotionScene({...chorus, sectionAvailable:false}),null);
    assert.equal(resolveDynamicEmotionScene({...chorus, lineText:'末地传送门'}),'end_portal');
    assert.equal(resolveDynamicEmotionScene({...chorus, lineText:'暮色中的小船'}),'river');
});
