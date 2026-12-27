/* 冷柜与窗边夜宵的几何契约。单独校验印刷面：无 DOM 时普通场景构造会跳过 CanvasTexture。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { PrintSheet } from '../../web/src/core/visualizers/hakoniwa/assets/nightmartPrint.js';
import {
    drinkLabel, makeRetailPrint, paperGoods, shelfTag, snackLabel,
} from '../../web/src/core/visualizers/hakoniwa/assets/nightmartPackaging.js';
import { MartBatch } from '../../web/src/core/visualizers/hakoniwa/props/nightmartFixtures.js';
import { stockMart } from '../../web/src/core/visualizers/hakoniwa/props/nightmartStock.js';
import { buildWindowBar } from '../../web/src/core/visualizers/hakoniwa/props/nightmartWindow.js';

function retail(ultra) {
    const { sheet } = makeRetailPrint();
    const buckets = Object.fromEntries(['enamel', 'wood', 'steel', 'glass', 'goods', 'lights']
        .map(name => [name, new MartBatch()]));
    const ink = new PrintSheet();
    stockMart(buckets, ink, new PrintSheet(), ultra, sheet);
    buildWindowBar(buckets, ink, ultra, sheet);
    const faces = Object.values(buckets).reduce((sum, batch) => sum + batch.indices.length / 3, 0);
    return { sheet, faces };
}

function pointsFor(sheet, [x, y, w, h]) {
    const points = [];
    for (let i = 0; i < sheet.vertices.length / 3; i++) {
        const u = sheet.uv[i * 2] * 1024, v = (1 - sheet.uv[i * 2 + 1]) * 1024;
        if (u > x && u < x + w && v > y && v < y + h) {
            points.push(new THREE.Vector3().fromArray(sheet.vertices, 3 * i));
        }
    }
    return points;
}

test('夜泊 · 饮料、价签、点心与夜宵共享一张 1024 色版，区域不重叠且两档均使用', () => {
    const regions = Object.values(paperGoods);
    for (let i = 0; i < 8; i++) regions.push(drinkLabel(i), shelfTag(i), snackLabel(i));
    const sheets = [retail(false).sheet, retail(true).sheet];
    regions.forEach(([x, y, w, h], n) => {
        assert.ok(x >= 0 && y >= 0 && x + w <= 1024 && y + h <= 1024);
        for (const [r, s, a, b] of regions.slice(0, n)) {
            assert.ok(x + w <= r || y + h <= s || x >= r + a || y >= s + b, '标签不得串色');
        }
        for (const sheet of sheets) assert.ok(pointsFor(sheet, regions[n]).length >= 4, '缺少包装 ' + n);
    });
});

test('夜泊 · 标准和极致包装的 UV 与索引有效，精细化不超过原来的极致陈列几何预算', () => {
    const lean = retail(false), rich = retail(true);
    assert.ok(lean.faces < rich.faces && rich.faces <= 32300);
    const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
    for (const { sheet } of [lean, rich]) {
        const { indices, vertices, uv } = sheet;
        assert.equal(vertices.length / 3, uv.length / 2);
        assert.ok(uv.every(t => t > 0 && t < 1));
        assert.ok(vertices.every(Number.isFinite));
        assert.ok(indices.every(i => Number.isInteger(i) && i >= 0 && i < vertices.length / 3));
        assert.equal(indices.length % 3, 0);
        for (let i = 0; i < indices.length; i += 3) {
            a.fromArray(vertices, indices[i] * 3);
            b.fromArray(vertices, indices[i + 1] * 3);
            c.fromArray(vertices, indices[i + 2] * 3);
            assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20);
        }
    }
});

test('夜泊 · 面杯包纸随杯身收底，纸票和竹箸套在桌面或托盘上弯起，两档位置一致', () => {
    const full = retail(true).sheet, normal = retail(false).sheet;
    for (const area of [paperGoods.cup, paperGoods.sleeve, paperGoods.receipt, paperGoods.mat]) {
        assert.deepEqual(pointsFor(normal, area), pointsFor(full, area));
    }
    const cup = pointsFor(full, paperGoods.cup);
    const radius = p => Math.hypot(p.x + 3.121, p.z + 0.344);
    assert.ok(cup.length > 12);
    for (let i = 0; i < cup.length; i += 2) {
        assert.ok(radius(cup[i]) < radius(cup[i + 1]));
        assert.ok(cup[i].y < cup[i + 1].y);
    }
    const mat = pointsFor(full, paperGoods.mat)[0].y;
    for (const area of [paperGoods.sleeve, paperGoods.receipt]) {
        const heights = pointsFor(full, area).map(p => p.y);
        const low = Math.min(...heights);
        assert.ok(Math.max(...heights) > low + 0.005);
        assert.ok(low > 0.9495);
        assert.equal(low > mat, area === paperGoods.sleeve);
    }
});
