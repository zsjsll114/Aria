/* ============================================================
 * tests/js/test_hakoniwa.js — 「箱庭 · Hakoniwa」核心逻辑与接入契约回归测试
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
    HAKONIWA_SCENE_IDS,
    HAKONIWA_SCENE_META,
    resolveHakoniwaScene,
    pickNarrativeShot,
    buildHakoniwaLyricUnits,
    tokenizeBilingualText,
} = await import('../../web/src/core/visualizers/hakoniwa/sceneResolver.js');
const { VisualizerManager } = await import('../../web/src/core/visualizers/VisualizerManager.js');
const { DEFAULT_SETTINGS } = await import('../../web/src/config/defaults.js');
const { APPEARANCE_SECTIONS, collectSchemaModeVars } = await import('../../web/src/config/appearanceSchema.js');
const R = await import('../../web/src/core/vfxRecipe.js');

test('H1 手动场景覆盖与 AI/曲风自动匹配覆盖全部十套微缩世界', () => {
    assert.equal(HAKONIWA_SCENE_IDS.length, 10);
    assert.equal(resolveHakoniwaScene('auto', { title: '月下的天文台' }), 'observatory');
    assert.equal(resolveHakoniwaScene('auto', { title: 'Old boatyard' }), 'slipway');
    assert.equal(resolveHakoniwaScene('auto', { title: '石窟里的漏刻' }), 'waterclock');
    assert.equal(resolveHakoniwaScene('auto', { title: '雨夜的便利店' }), 'nightmart');
    assert.equal(resolveHakoniwaScene('auto', { title: '雨夜的海崖灯塔' }), 'lighthouse');
    assert.equal(resolveHakoniwaScene('auto', { title: '雪山缆车' }), 'cablecar');
    for (const id of HAKONIWA_SCENE_IDS) {
        assert.equal(resolveHakoniwaScene(id, { title: '任意曲名' }), id);
        assert.ok(HAKONIWA_SCENE_META[id].zh && HAKONIWA_SCENE_META[id].en);
    }
    assert.equal(resolveHakoniwaScene('auto', { title: 'Rainy Midnight' }, { mood: '深夜 伤感' }), 'nightstop');
    assert.equal(resolveHakoniwaScene('auto', { title: 'Tokyo Metro' }, { genre: 'CityPop 电子' }), 'subway');
    assert.equal(resolveHakoniwaScene('auto', { title: 'Retro Arcade' }, { style: '复古 动漫 元气' }), 'corner');
    assert.equal(resolveHakoniwaScene('auto', { title: 'Spring Garden' }, { mood: '治愈 民谣 晴天' }), 'greenhouse');
    assert.equal(resolveHakoniwaScene('auto', { title: '星河漫游' }), 'observatory');
    assert.equal(resolveHakoniwaScene('auto', { title: '初雪的告白' }), 'cablecar');
    assert.equal(resolveHakoniwaScene('auto', { title: '海风吹过' }), 'lighthouse');
    assert.equal(resolveHakoniwaScene('auto', { title: '潮汐与码头' }), 'slipway');
    assert.equal(resolveHakoniwaScene('auto', { title: '空灵古风', artist: '无名' }, { genre: '古风' }), 'waterclock');
    assert.equal(resolveHakoniwaScene('auto', { title: '3AM Lo-Fi' }), 'nightmart');
    // 无关键词时确定性散列必须覆盖全部十套场景，不再锁死在前四个
    const fallback = resolveHakoniwaScene('auto', { title: 'Untitled Track #42' }, null);
    assert.ok(HAKONIWA_SCENE_IDS.includes(fallback));
    assert.equal(resolveHakoniwaScene('auto', { title: 'Untitled Track #42' }, null), fallback);
    const seen = new Set();
    for (let i = 0; i < 120; i++) {
        seen.add(resolveHakoniwaScene('auto', { title: `Untitled Track #${i}` }, null));
    }
    assert.equal(seen.size, HAKONIWA_SCENE_IDS.length, `兜底哈希应覆盖全部 10 个场景，实际仅覆盖 ${seen.size} 个`);
});

test('H2 叙事运镜机位：副歌直入特写机位(2)，前奏归位全景(0)', () => {
    assert.equal(pickNarrativeShot(-1, 10, false), 0);
    assert.equal(pickNarrativeShot(0, 10, false), 0);
    assert.equal(pickNarrativeShot(5, 20, true), 2);
    assert.equal(pickNarrativeShot(5, 20, false), 1);
    assert.equal(pickNarrativeShot(13, 20, false), 3);
});

test('H3 双语分词保留英文空格且零时长防除零 NaN', () => {
    const enUnits = buildHakoniwaLyricUnits(
        { original: 'Stay with me tonight' },
        1000,
        5000,
        new Set(['tonight'])
    );
    const joined = enUnits.map((u) => u.text).join('');
    assert.equal(joined, 'Stay with me tonight', '英文分词不得吞掉空格');
    assert.ok(enUnits.some((u) => u.isSpace), '应显式产出空格单元');
    assert.ok(enUnits.some((u) => u.text === 'tonight' && u.isEmotion), '情感词需正确标记');

    // 零时长单字防御（end 必须严格大于 start）
    const zeroUnits = buildHakoniwaLyricUnits(
        { original: '风', words: [{ text: '风', start: 2000, end: 2000 }] },
        2000,
        2000,
        new Set()
    );
    assert.equal(zeroUnits.length, 1);
    assert.ok(zeroUnits[0].end > zeroUnits[0].start, '单字时长需钳位防止除零 NaN');

    // 中英混排：汉字逐字、英文整词、空格显式保留
    const mixed = tokenizeBilingualText('在 Midnight 听见 Rain');
    assert.deepEqual(mixed.filter((t) => !t.isSpace).map((t) => t.text), ['在', 'Midnight', '听', '见', 'Rain']);
    assert.equal(mixed.filter((t) => t.isSpace).length, 3);

    // VisualizerManager 懒加载注册校验
    const mgr = new VisualizerManager();
    assert.equal(mgr.has('hakoniwa'), true);
});

test('H4 defaults / appearanceSchema / vfxRecipe 三方键完整同步且往返无损', () => {
    assert.ok(DEFAULT_SETTINGS.modeSettings.hakoniwa, 'defaults.js 应含 hakoniwa 默认配置');
    assert.ok(APPEARANCE_SECTIONS.hakoniwa, 'appearanceSchema 应含 hakoniwa 视觉工坊区块');
    const schemaVars = collectSchemaModeVars('hakoniwa');
    for (const k of ['hakoniwaScene', 'hakoniwaCamera', 'hakoniwaStyle', 'hakoniwaDensity', 'hakoniwaDiegetic', 'hakoniwaLyricPos']) {
        assert.ok(schemaVars.includes(k), `appearanceSchema 缺少 ${k}`);
        assert.ok(R.MODE_FIELDS_BY_MODE.hakoniwa.includes(k), `vfxRecipe 缺少 ${k}`);
    }
    const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    settings.modeSettings.hakoniwa.hakoniwaScene = 'subway';
    settings.modeSettings.hakoniwa.hakoniwaCamera = 'orbit';
    settings.modeSettings.hakoniwa.hakoniwaDiegetic = false;
    const recipe = R.collectRecipe(settings, 'hakoniwa');
    const back = R.decodeRecipe(R.encodeRecipe(recipe));
    assert.equal(back.ok, true, JSON.stringify(back.errors));
    assert.equal(back.recipe.mode, 'hakoniwa');
    assert.equal(back.recipe.modeSettings.hakoniwa.hakoniwaScene, 'subway');
    assert.equal(back.recipe.modeSettings.hakoniwa.hakoniwaCamera, 'orbit');
    assert.equal(back.recipe.modeSettings.hakoniwa.hakoniwaDiegetic, false);
});

const { THREE } = await import('../../web/src/core/visualizers/hakoniwa/threeRef.js');
const { HakoniwaEngine, isCompactHakoniwa, optimizeStaticDrawCalls } = await import('../../web/src/core/visualizers/hakoniwa/engine.js');
const {
    buildShopLanterns, buildTaxiTrim, buildHydrangeaHeads, buildWisteria,
    buildShelterKeepsakes, foldedUmbrellaGeometry, buildTrainDetails,
} = await import('../../web/src/core/visualizers/hakoniwa/props/miniatureDetails.js');

test('H5 微缩件合批不丢顶点色，有限坐标和非退化表面在预算内', () => {
    const puffs = [[0, 0.435, 0, 1.04], [-0.082, 0.385, 0.052, 0.84], [0.082, 0.39, -0.048, 0.86]];
    const flowers = () => buildHydrangeaHeads(puffs, new THREE.Color(0x9278d4));
    const head = flowers();
    assert.deepEqual(head.geometry.attributes.position.array, flowers().geometry.attributes.position.array);
    const root = new THREE.Group();
    const budgets = [
        [buildShopLanterns(), 4800], [buildTaxiTrim(), 1500], [head, 1800],
        [buildWisteria(), 3200], [buildShelterKeepsakes(), 1800],
    ];
    for (const [mesh] of budgets) root.add(mesh);
    optimizeStaticDrawCalls(root);
    assert.equal(root.children.length, budgets.length);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const [mesh, max] of budgets) {
        assert.equal(mesh.parent, root);
        assert.equal(mesh.material.vertexColors, true);
        const { index, attributes: { position, color, normal } } = mesh.geometry;
        assert.ok(index.count > 0 && index.count <= max * 3, mesh.name);
        assert.equal(position.count, color.count);
        assert.equal(position.count, normal.count);
        assert.ok(color.array.every(Number.isFinite));
        assert.ok(normal.array.every(Number.isFinite));
        for (let i = 0; i < index.count; i += 3) {
            a.fromBufferAttribute(position, index.getX(i));
            b.fromBufferAttribute(position, index.getX(i + 1));
            c.fromBufferAttribute(position, index.getX(i + 2));
            const area = b.sub(a).cross(c.sub(a)).lengthSq();
            assert.ok(Number.isFinite(area) && area > 1e-20, mesh.name);
        }
    }
});

test('H6 收拢伞尖朝下、束带收腰，离散伞骨围成闭合截面', () => {
    const g = foldedUmbrellaGeometry();
    const p = g.attributes.position;
    const radiusAt = (y) => {
        const radii = [];
        for (let i = 0; i < p.count; i++) {
            if (Math.abs(p.getY(i) - y) < 0.001) radii.push(Math.hypot(p.getX(i), p.getZ(i)));
        }
        return Math.max(...radii);
    };
    assert.ok(radiusAt(0.036) < 0.01);
    assert.ok(radiusAt(0.623) < radiusAt(0.57));
    assert.ok(radiusAt(0.73) > radiusAt(0.655));
    assert.equal(g.index.count, (p.count - 32) * 6, '每层环要连接回第一根伞骨');
});

test('H7 三节车共用一批附属件，随列车移动、受同一裁切面限制且让出滑门空腔', () => {
    const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 5.8)];
    const train = new THREE.Group();
    const cars = [2.94, -2.94, -8.82].map((x, i) => {
        const car = new THREE.Group();
        car.position.x = x;
        car.userData.hvacX = i === 0 ? 0.78 : -0.58;
        train.add(car);
        return car;
    });
    const detail = buildTrainDetails(cars, planes);
    train.add(detail);
    optimizeStaticDrawCalls(train);
    assert.equal(detail.material.clippingPlanes, planes);
    assert.ok(detail.geometry.index.count <= 10000 * 3);
    train.position.x = 4.85;
    assert.equal(detail.getWorldPosition(new THREE.Vector3()).x, train.position.x);
    const p = detail.geometry.attributes.position;
    assert.ok(p.array.every(Number.isFinite));
    for (let i = 0; i < p.count; i++) {
        if (p.getY(i) >= 2.92) continue;
        assert.ok(Math.abs(p.getZ(i)) > 1.309, '门框侵入了滑门的移动路径');
    }
});

test('New dioramas: geometry, density budgets, seek determinism, poster motion and idempotent disposal', async () => {
    const { buildSlipwayScene } = await import('../../web/src/core/visualizers/hakoniwa/scenes/slipway.js');
    const { buildObservatoryScene } = await import('../../web/src/core/visualizers/hakoniwa/scenes/observatory.js');
    for (const [build, moving] of [[buildSlipwayScene, 'slipway_float'], [buildObservatoryScene, 'observatory_equatorial']]) {
        let lean, rich;
        for (const [density, isPreview] of [['standard', false], ['ultra', false], ['ultra', true]]) {
            const scene = build({ density, isPreview });
            const freed = new Map();
            const watch = obj => {
                if (!obj || freed.has(obj)) return;
                freed.set(obj, 0);
                obj.addEventListener('dispose', () => freed.set(obj, freed.get(obj) + 1));
            };
            let triangles = 0, batches = 0;
            scene.root.traverse(o => {
                if (!o.geometry) return;
                batches++;
                triangles += o.geometry.index.count / 3;
                assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), o.name);
                assert.ok(o.geometry.attributes.normal.array.every(Number.isFinite), o.name);
                watch(o.geometry); watch(o.material);
            });
            assert.equal(scene.shots.length, 4);
            assert.ok(batches <= 13 && triangles > 1000 && triangles < 40000);
            if (!isPreview && density === 'standard') lean = triangles;
            if (!isPreview && density === 'ultra') rich = triangles;
            if (isPreview) assert.equal(triangles, lean);
            const active = scene.root.getObjectByName(moving);
            const snap = (time, reducedMotion = false) => {
                scene.update({ time, reducedMotion });
                return [...active.position.toArray(), ...active.quaternion.toArray()];
            };
            const before = snap(7);
            if (isPreview) assert.deepEqual(before, snap(17));
            else assert.notDeepEqual(before, snap(17));
            assert.deepEqual(before, snap(7));
            assert.deepEqual(snap(63, true), snap(0));
            scene.dispose(); scene.dispose(); scene.update({ time: 12 });scene.updateDiegetic({});
            assert.equal(scene.root.children.length, 0);
            for (const times of freed.values()) assert.equal(times, 1);
        }
        assert.ok(rich > lean);
    }
});

test('H compact: narrow and taller viewports match the shared layout breakpoint', () => {
    assert.equal(isCompactHakoniwa(759, 520), true);
    assert.equal(isCompactHakoniwa(760, 850), true);
    assert.equal(isCompactHakoniwa(760, 600), false);
    assert.equal(isCompactHakoniwa(900, 750), false);
    assert.equal(isCompactHakoniwa(900, 751), true);
});

test('H compact: fit the model between actual subtitles and controls in both vertical layouts', () => {
    const engine = new HakoniwaEngine(null);
    engine._width = 390;
    engine._height = 740;
    engine.camera = new THREE.PerspectiveCamera(30, 390 / 740, 0.15, 160);
    engine.camera.position.set(-12, 8, 14);
    engine.camera.lookAt(0, 2, 0);
    for (const x of [-5, 5]) {
        for (const y of [-1, 4]) {
            for (const z of [-4, 4]) engine._compactCorners.push(new THREE.Vector3(x, y, z));
        }
    }
    for (const layout of ['top-left', 'top-center', 'minimal']) {
        engine._lyricPos = layout;
        engine.setCompactInsets({ captionTop: layout === 'minimal' ? 490 : 90,
            captionBottom: layout === 'minimal' ? 605 : 260, controlsTop: 630, header: 48 });
        assert.equal(engine._fitCompactPose(), true);
        for (const corner of engine._compactCorners) {
            const point = corner.clone().project(engine.camera);
            const y = (1 - point.y) * 370;
            assert.ok(Math.abs(point.x) <= 0.875);
            assert.ok(y > (layout === 'minimal' ? 48 : 260), layout);
            assert.ok(y < (layout === 'minimal' ? 490 : 630), layout);
        }
    }
});
