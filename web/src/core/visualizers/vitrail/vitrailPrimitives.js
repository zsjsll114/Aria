/**
 * web/src/core/visualizers/vitrail/vitrailPrimitives.js
 * 「琉璃龛 · Vitrail」精细雕刻建筑原语库（车削线脚、扫掠拱肋、聚束柱、花窗石棂、旋转栏杆、灯笼星仪）
 *
 * 严格约束：
 * - 所有石材倒角与雕花均使用 MAT_STONE / MAT_TRIM，金属 MAT_METAL 仅用于铜棂、星仪刻度、腰箍与灯笼骨架；
 * - 所有回转体与扫掠体保留精确解析曲面法线并校验绕序，禁止低模棱面锯齿与退化零面积面。
 */

import {
    MAT_STONE,
    MAT_TRIM,
    MAT_METAL,
    MAT_GLASS,
    MAT_CRYSTAL,
    MeshBuilder,
    transformPoint,
    rotateVec,
    ptToObj,
    addChamferedBox,
} from './vitrailMeshCore.js';

function norm3(x, y, z) {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
}

/**
 * 解析法线旋转车削原语（Attic 柱础、花瓶栏杆、华盖冠帽、壁柱基座、石灯笼底座）
 * @param {MeshBuilder} mb
 * @param {{
 *   cx?: number, cy?: number, cz?: number,
 *   rx?: number, ry?: number, rz?: number,
 *   profile: Array<[number, number, boolean?, number?]>,
 *   segs?: number,
 *   matId?: number,
 *   uvScaleV?: number,
 *   flutes?: number,
 *   fluteAmp?: number,
 * }} opts
 */
export function addLathe(mb, {
    cx = 0, cy = 0, cz = 0,
    rx = 0, ry = 0, rz = 0,
    profile,
    segs = 24,
    matId = MAT_STONE,
    uvScaleV = 1,
    flutes = 0,
    fluteAmp = 0,
} = {}) {
    if (!profile || profile.length < 2) return;
    const T = (lx, ly, lz) => transformPoint([lx, ly, lz], cx, cy, cz, rx, ry, rz);
    const R = (lx, ly, lz) => rotateVec([lx, ly, lz], rx, ry, rz);

    // 按 sharp 标记切分平滑区间，使相邻阶梯折角保留锐利刀口，圆弧滚线保持光滑曲面
    const spans = [];
    let cur = [profile[0]];
    for (let i = 1; i < profile.length; i++) {
        cur.push(profile[i]);
        if (profile[i][2] && i < profile.length - 1) {
            spans.push(cur);
            cur = [profile[i]];
        }
    }
    if (cur.length >= 2) spans.push(cur);

    const evalFlute = (ang) => {
        if (flutes <= 0 || fluteAmp <= 0) return { scale: 1, dScale: 0 };
        const phase = flutes * ang;
        const c = Math.cos(phase);
        if (c <= 0.02) return { scale: 1, dScale: 0 };
        const s = Math.sin(phase);
        const shape = Math.pow(c, 1.35);
        const dShape = -1.35 * flutes * Math.pow(c, 0.35) * s;
        return { scale: 1 - fluteAmp * shape, dScale: -fluteAmp * dShape };
    };

    for (const segProfile of spans) {
        // 为该平滑段各节点计算轮廓切向 (dr, dy)
        const nNodes = segProfile.length;
        const nrArr = new Float64Array(nNodes);
        const nyArr = new Float64Array(nNodes);
        for (let k = 0; k < nNodes; k++) {
            const pPrev = segProfile[Math.max(0, k - 1)];
            const pNext = segProfile[Math.min(nNodes - 1, k + 1)];
            const dr = pNext[0] - pPrev[0];
            const dy = pNext[1] - pPrev[1];
            const dLen = Math.hypot(dr, dy) || 1;
            nrArr[k] = dy / dLen;
            nyArr[k] = -dr / dLen;
        }

        for (let k = 0; k < nNodes - 1; k++) {
            const [r0, y0, , m0] = segProfile[k];
            const [r1, y1] = segProfile[k + 1];
            const segMat = m0 ?? matId;
            if (Math.hypot(r1 - r0, y1 - y0) < 1e-4) continue;
            const v0 = k * uvScaleV * 0.25;
            const v1 = (k + 1) * uvScaleV * 0.25;

            for (let i = 0; i < segs; i++) {
                const a0 = (i / segs) * Math.PI * 2;
                const a1 = ((i + 1) / segs) * Math.PI * 2;
                const c0 = Math.cos(a0), s0 = Math.sin(a0);
                const c1 = Math.cos(a1), s1 = Math.sin(a1);
                const f0 = evalFlute(a0);
                const f1 = evalFlute(a1);

                const rr00 = r0 * f0.scale;
                const rr01 = r0 * f1.scale;
                const rr10 = r1 * f0.scale;
                const rr11 = r1 * f1.scale;

                const normAt = (angCos, angSin, nrVal, nyVal, rVal, fObj) => {
                    if (fObj.dScale === 0 || rVal < 0.02) {
                        return R(angCos * nrVal, nyVal, angSin * nrVal);
                    }
                    // 计入凹槽斜率对水平法向的切向偏转，形成真实多里克凹槽高光
                    const slant = Math.max(-0.55, Math.min(0.55, fObj.dScale));
                    const lx = angCos * nrVal + angSin * slant * nrVal;
                    const lz = angSin * nrVal - angCos * slant * nrVal;
                    return norm3(...R(lx, nyVal, lz));
                };

                const n00 = normAt(c0, s0, nrArr[k], nyArr[k], r0, f0);
                const n01 = normAt(c1, s1, nrArr[k], nyArr[k], r0, f1);
                const n10 = normAt(c0, s0, nrArr[k + 1], nyArr[k + 1], r1, f0);
                const n11 = normAt(c1, s1, nrArr[k + 1], nyArr[k + 1], r1, f1);

                const u0 = i / segs;
                const u1 = (i + 1) / segs;

                if (r0 < 0.005 && r1 >= 0.008) {
                    const pTop = T(0, y0, 0);
                    const pB = T(c1 * rr11, y1, s1 * rr11);
                    const pA = T(c0 * rr10, y1, s0 * rr10);
                    const iTop = mb.addVertex(pTop[0], pTop[1], pTop[2], n00[0], n00[1], n00[2], (u0 + u1) * 0.5, v0, segMat);
                    const iA = mb.addVertex(pA[0], pA[1], pA[2], n10[0], n10[1], n10[2], u0, v1, segMat);
                    const iB = mb.addVertex(pB[0], pB[1], pB[2], n11[0], n11[1], n11[2], u1, v1, segMat);
                    const e1 = [pA[0] - pTop[0], pA[1] - pTop[1], pA[2] - pTop[2]];
                    const e2 = [pB[0] - pTop[0], pB[1] - pTop[1], pB[2] - pTop[2]];
                    const cxp = e1[1] * e2[2] - e1[2] * e2[1];
                    const cyp = e1[2] * e2[0] - e1[0] * e2[2];
                    const czp = e1[0] * e2[1] - e1[1] * e2[0];
                    if (cxp * n10[0] + cyp * n10[1] + czp * n10[2] >= 0) {
                        mb.addTri(iTop, iA, iB);
                    } else {
                        mb.addTri(iTop, iB, iA);
                    }
                } else if (r1 < 0.005 && r0 >= 0.008) {
                    const pTop = T(0, y1, 0);
                    const pA = T(c0 * rr00, y0, s0 * rr00);
                    const pB = T(c1 * rr01, y0, s1 * rr01);
                    const iTop = mb.addVertex(pTop[0], pTop[1], pTop[2], n10[0], n10[1], n10[2], (u0 + u1) * 0.5, v1, segMat);
                    const iA = mb.addVertex(pA[0], pA[1], pA[2], n00[0], n00[1], n00[2], u0, v0, segMat);
                    const iB = mb.addVertex(pB[0], pB[1], pB[2], n01[0], n01[1], n01[2], u1, v0, segMat);
                    const e1 = [pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]];
                    const e2 = [pTop[0] - pA[0], pTop[1] - pA[1], pTop[2] - pA[2]];
                    const cxp = e1[1] * e2[2] - e1[2] * e2[1];
                    const cyp = e1[2] * e2[0] - e1[0] * e2[2];
                    const czp = e1[0] * e2[1] - e1[1] * e2[0];
                    if (cxp * n00[0] + cyp * n00[1] + czp * n00[2] >= 0) {
                        mb.addTri(iA, iB, iTop);
                    } else {
                        mb.addTri(iA, iTop, iB);
                    }
                } else if (r0 >= 0.005 && r1 >= 0.005) {
                    const p00 = T(c0 * rr00, y0, s0 * rr00);
                    const p01 = T(c1 * rr01, y0, s1 * rr01);
                    const p11 = T(c1 * rr11, y1, s1 * rr11);
                    const p10 = T(c0 * rr10, y1, s0 * rr10);
                    mb.addSmoothQuad(p00, n00, p10, n10, p11, n11, p01, n01, u0, v0, u1, v1, segMat);
                }
            }
        }
    }
}

/**
 * 沿 3D 路径扫掠任意闭合 2D 线脚截面（多层级拱券肋、玫瑰窗石圈、窗楣线条、细铜棂筋）
 * @param {MeshBuilder} mb
 * @param {{
 *   points: Array<[number, number, number]>,
 *   section: Array<[number, number, boolean?, number?]>,
 *   closedPath?: boolean,
 *   matId?: number,
 *   uvScaleU?: number,
 *   planeNormal?: [number, number, number],
 *   capEnds?: boolean,
 * }} opts
 */
export function addSweptProfile(mb, {
    points,
    section,
    closedPath = false,
    matId = MAT_STONE,
    uvScaleU = 0.35,
    planeNormal = null,
    capEnds = false,
} = {}) {
    if (!points || points.length < 2 || !section || section.length < 3) return;
    const count = points.length;
    const frames = [];
    let prevB = planeNormal ? norm3(planeNormal[0], planeNormal[1], planeNormal[2]) : null;

    for (let i = 0; i < count; i++) {
        const prev = points[closedPath ? (i - 1 + count) % count : Math.max(0, i - 1)];
        const next = points[closedPath ? (i + 1) % count : Math.min(count - 1, i + 1)];
        const t = norm3(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
        let b;
        if (planeNormal) {
            b = prevB;
        } else {
            const ref = Math.abs(t[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
            if (prevB) {
                // 平行输运消除急转处扭曲
                const dot = prevB[0] * t[0] + prevB[1] * t[1] + prevB[2] * t[2];
                const proj = [prevB[0] - t[0] * dot, prevB[1] - t[1] * dot, prevB[2] - t[2] * dot];
                b = Math.hypot(...proj) > 1e-4 ? norm3(...proj) : norm3(
                    t[1] * ref[2] - t[2] * ref[1],
                    t[2] * ref[0] - t[0] * ref[2],
                    t[0] * ref[1] - t[1] * ref[0],
                );
            } else {
                b = norm3(
                    t[1] * ref[2] - t[2] * ref[1],
                    t[2] * ref[0] - t[0] * ref[2],
                    t[0] * ref[1] - t[1] * ref[0],
                );
            }
            prevB = b;
        }
        // n = t x b（当 t=(tx,ty,0), b=(0,0,1) 时 n=(ty,-tx,0)，保持截面 (u,v) 一致性）
        const n = norm3(
            t[1] * b[2] - t[2] * b[1],
            t[2] * b[0] - t[0] * b[2],
            t[0] * b[1] - t[1] * b[0],
        );
        frames.push({ p: points[i], n, b });
    }

    const secLen = section.length;
    const evalPos = (fr, u, v) => [
        fr.p[0] + fr.n[0] * u + fr.b[0] * v,
        fr.p[1] + fr.n[1] * u + fr.b[1] * v,
        fr.p[2] + fr.n[2] * u + fr.b[2] * v,
    ];
    const evalNorm = (fr, nu, nv) => norm3(
        fr.n[0] * nu + fr.b[0] * nv,
        fr.n[1] * nu + fr.b[1] * nv,
        fr.n[2] * nu + fr.b[2] * nv,
    );

    // 预计算截面各边外法线 (假设截面围绕中心顺/逆时针有序，用相对截面质心外积确认朝外)
    let cu = 0, cv = 0;
    for (const s of section) { cu += s[0]; cv += s[1]; }
    cu /= secLen; cv /= secLen;

    const segCount = closedPath ? count : count - 1;
    for (let i = 0; i < segCount; i++) {
        const f0 = frames[i];
        const f1 = frames[(i + 1) % count];
        const uTex0 = i * uvScaleU;
        const uTex1 = (i + 1) * uvScaleU;

        for (let k = 0; k < secLen; k++) {
            const kNext = (k + 1) % secLen;
            const [su0, sv0, , sMat] = section[k];
            const [su1, sv1] = section[kNext];
            const du = su1 - su0, dv = sv1 - sv0;
            if (Math.hypot(du, dv) < 1e-4) continue;
            // 候选外法线 (dv, -du)，与中点相对于质心矢量点乘判定正负
            let enu = dv, env = -du;
            const midU = (su0 + su1) * 0.5 - cu;
            const midV = (sv0 + sv1) * 0.5 - cv;
            if (enu * midU + env * midV < 0) {
                enu = -enu; env = -env;
            }
            const eLen = Math.hypot(enu, env) || 1;
            enu /= eLen; env /= eLen;

            const n0 = evalNorm(f0, enu, env);
            const n1 = evalNorm(f1, enu, env);
            const p0 = evalPos(f0, su0, sv0);
            const p1 = evalPos(f0, su1, sv1);
            const p2 = evalPos(f1, su1, sv1);
            const p3 = evalPos(f1, su0, sv0);

            mb.addSmoothQuad(p0, n0, p1, n0, p2, n1, p3, n1, uTex0, k / secLen, uTex1, (k + 1) / secLen, sMat ?? matId);
        }
    }

    if (capEnds && !closedPath && secLen >= 3) {
        const capFace = (fr, rev) => {
            const center = [
                fr.p[0] + fr.n[0] * cu + fr.b[0] * cv,
                fr.p[1] + fr.n[1] * cu + fr.b[1] * cv,
                fr.p[2] + fr.n[2] * cu + fr.b[2] * cv,
            ];
            for (let k = 0; k < secLen; k++) {
                const s0 = section[k];
                const s1 = section[(k + 1) % secLen];
                const a = evalPos(fr, s0[0], s0[1]);
                const b = evalPos(fr, s1[0], s1[1]);
                if (rev) {
                    mb.addFlatTri(center, b, a, 0.5, 0.5, 0, 1, 1, 1, matId);
                } else {
                    mb.addFlatTri(center, a, b, 0.5, 0.5, 0, 1, 1, 1, matId);
                }
            }
        };
        capFace(frames[0], false);
        capFace(frames[count - 1], true);
    }
}

/**
 * 构建高精度古典/哥特/禅院雕刻立柱（真 Attic 车削基座、光滑凹槽柱身、聚束子柱、斗拱或叶饰钟形柱头）
 * 彻底移除石柱倒角上的亮金属描边，金属仅保留在精细颈环与腰箍中
 */
export function addSculptedColumn(mb, {
    x = 0, baseY = 0, z = 0,
    radius = 0.42,
    height = 7.2,
    flutes = 16,
    style = 'classical',
} = {}) {
    if (style === 'timber_stone') {
        // 禅意青石斗拱柱墩：多阶斜切基石 + 车削铜水磐箍 + 凹槽雕纹四面石木柱 + 传统三层斗拱托架
        const bH = 0.44;
        addChamferedBox(mb, { cx: x, cy: baseY + bH * 0.45, cz: z, sx: radius * 2.75, sy: bH * 0.90, sz: radius * 2.75, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
        addChamferedBox(mb, { cx: x, cy: baseY + bH + 0.05, cz: z, sx: radius * 2.15, sy: 0.14, sz: radius * 2.15, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addLathe(mb, {
            cx: x, cy: baseY + bH + 0.12, cz: z,
            segs: 24,
            matId: MAT_METAL,
            profile: [
                [radius * 1.08, 0.00, true, MAT_METAL],
                [radius * 1.12, 0.05, false, MAT_METAL],
                [radius * 0.94, 0.11, true, MAT_METAL],
            ],
        });
        const capBaseY = baseY + height - 0.88;
        const postY0 = baseY + bH + 0.20;
        const postH = Math.max(1.2, capBaseY - postY0);
        const postCy = postY0 + postH * 0.5;
        // 主柱身 + 四向垂直阴刻木石贴面筋线（消除平板方块感）
        addChamferedBox(mb, { cx: x, cy: postCy, cz: z, sx: radius * 1.46, sy: postH, sz: radius * 1.46, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
        for (const [dx, dz, sxRib, szRib] of [
            [radius * 0.72, 0, 0.06, radius * 0.62],
            [-radius * 0.72, 0, 0.06, radius * 0.62],
            [0, radius * 0.72, radius * 0.62, 0.06],
            [0, -radius * 0.72, radius * 0.62, 0.06],
        ]) {
            addChamferedBox(mb, { cx: x + dx, cy: postCy, cz: z + dz, sx: sxRib, sy: postH * 0.92, sz: szRib, bevel: 0.015, matId: MAT_TRIM });
        }
        // 中段细铜榫箍
        addChamferedBox(mb, { cx: x, cy: postY0 + postH * 0.68, cz: z, sx: radius * 1.56, sy: 0.075, sz: radius * 1.56, bevel: 0.014, matId: MAT_METAL });
        // 三层渐出斗拱托臂（皿斗 -> X向肘木+端斗 -> Z向大斗+昂托）
        addChamferedBox(mb, { cx: x, cy: capBaseY + 0.12, cz: z, sx: radius * 1.82, sy: 0.22, sz: radius * 1.82, bevel: 0.03, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addChamferedBox(mb, { cx: x, cy: capBaseY + 0.36, cz: z, sx: radius * 3.15, sy: 0.22, sz: radius * 1.35, bevel: 0.03, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addChamferedBox(mb, { cx: x, cy: capBaseY + 0.36, cz: z, sx: radius * 1.35, sy: 0.22, sz: radius * 3.15, bevel: 0.03, matId: MAT_TRIM, matBevelId: MAT_STONE });
        for (const endOff of [-radius * 1.28, radius * 1.28]) {
            addChamferedBox(mb, { cx: x + endOff, cy: capBaseY + 0.56, cz: z, sx: radius * 0.62, sy: 0.18, sz: radius * 0.88, bevel: 0.025, matId: MAT_STONE, matBevelId: MAT_TRIM });
            addChamferedBox(mb, { cx: x, cy: capBaseY + 0.56, cz: z + endOff, sx: radius * 0.88, sy: 0.18, sz: radius * 0.62, bevel: 0.025, matId: MAT_STONE, matBevelId: MAT_TRIM });
        }
        addChamferedBox(mb, { cx: x, cy: baseY + height - 0.14, cz: z, sx: radius * 3.35, sy: 0.24, sz: radius * 3.35, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
        return;
    }

    const plinthH = 0.30;
    const subH = 0.20;
    const atticH = 0.34;
    const capH = 0.54;
    const abacusH = 0.22;
    const shaftY0 = baseY + plinthH + subH + atticH;
    const shaftH = Math.max(1.2, height - plinthH - subH - atticH - capH - abacusH);
    const shaftY1 = shaftY0 + shaftH;

    // 1. 双层切角石 plinth 台基（MAT_STONE / MAT_TRIM 自然微倒角，绝无亮金属线框）
    addChamferedBox(mb, {
        cx: x, cy: baseY + plinthH * 0.5, cz: z,
        sx: radius * 3.15, sy: plinthH, sz: radius * 3.15,
        bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM,
    });
    addChamferedBox(mb, {
        cx: x, cy: baseY + plinthH + subH * 0.5, cz: z,
        sx: radius * 2.66, sy: subH, sz: radius * 2.66,
        bevel: 0.035, matId: MAT_TRIM,
    });

    // 2. Attic 车削基座线脚（圆环凸线 -> 深凹槽 scotia -> 上圆线 -> 细铜束腰箍）
    const atticY = baseY + plinthH + subH;
    addLathe(mb, {
        cx: x, cy: atticY, cz: z,
        segs: 28,
        matId: MAT_TRIM,
        profile: [
            [radius * 1.32, 0.00, true, MAT_TRIM],
            [radius * 1.38, 0.06, false, MAT_TRIM],
            [radius * 1.34, 0.12, true, MAT_TRIM],
            [radius * 1.14, 0.17, false, MAT_STONE],
            [radius * 1.24, 0.24, true, MAT_TRIM],
            [radius * 1.07, 0.31, true, MAT_TRIM],
            [radius * 1.08, 0.34, true, MAT_METAL],
            [radius * 1.02, 0.38, true, MAT_METAL],
        ],
    });

    if (style === 'gothic_cluster') {
        // 哥特八束聚束石柱：28面中心核心 + 4主斜向半嵌石柱 + 4细正交附壁小柱 + 双道铜边束腰箍
        addLathe(mb, {
            cx: x, cy: shaftY0, cz: z,
            segs: 28,
            matId: MAT_STONE,
            profile: [
                [radius * 0.86, 0.0, false],
                [radius * 0.84, shaftH * 0.5, false],
                [radius * 0.80, shaftH, true],
            ],
        });
        for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2;
            const isMajor = k % 2 === 1;
            const shaftR = radius * (isMajor ? 0.28 : 0.19);
            const offsetR = radius * (isMajor ? 0.78 : 0.82);
            addLathe(mb, {
                cx: x + Math.cos(ang) * offsetR,
                cy: shaftY0,
                cz: z + Math.sin(ang) * offsetR,
                segs: isMajor ? 18 : 14,
                matId: isMajor ? MAT_TRIM : MAT_STONE,
                profile: [
                    [shaftR * 1.08, 0.0, false],
                    [shaftR, shaftH * 0.5, false],
                    [shaftR * 0.94, shaftH, false],
                ],
            });
        }
        // 双道精巧哥特石质束腰线脚环 (Delicate Profiled Gothic Shaft Annulets: fillet-roll-fillet)
        for (const frac of [0.35, 0.68]) {
            addLathe(mb, {
                cx: x, cy: shaftY0 + shaftH * frac, cz: z,
                segs: 36,
                matId: MAT_TRIM,
                profile: [
                    [radius * 1.01, -0.055, true, MAT_TRIM],
                    [radius * 1.09, -0.032, true, MAT_TRIM],
                    [radius * 1.13, 0.00, false, MAT_TRIM],
                    [radius * 1.14, 0.015, true, MAT_METAL],
                    [radius * 1.09, 0.036, true, MAT_TRIM],
                    [radius * 1.01, 0.058, true, MAT_TRIM],
                ],
            });
        }
        // 全部 8 根附壁子柱独立 Attic 小柱础与雕花柱头颈环 + 八角阶梯石 plinth 底座
        addLathe(mb, {
            cx: x, cy: baseY + plinthH + subH - 0.02, cz: z,
            segs: 8,
            matId: MAT_TRIM,
            profile: [
                [radius * 1.50, 0.00, true, MAT_STONE],
                [radius * 1.44, 0.06, true, MAT_TRIM],
                [radius * 1.38, 0.10, false, MAT_STONE],
                [radius * 1.30, 0.14, true, MAT_TRIM],
            ],
        });
        for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2;
            const isMajor = k % 2 === 1;
            const bx = x + Math.cos(ang) * radius * (isMajor ? 0.78 : 0.82);
            const bz = z + Math.sin(ang) * radius * (isMajor ? 0.78 : 0.82);
            const br = radius * (isMajor ? 0.36 : 0.25);
            addLathe(mb, {
                cx: bx, cy: shaftY0 - 0.04, cz: bz,
                segs: 14,
                matId: MAT_TRIM,
                profile: [
                    [br * 1.06, 0.00, true, MAT_TRIM],
                    [br * 1.12, 0.04, false, MAT_TRIM],
                    [br * 0.94, 0.08, false, MAT_STONE],
                    [br * 1.04, 0.12, false, MAT_TRIM],
                    [br * 0.84, 0.16, true, MAT_STONE],
                ],
            });
            addLathe(mb, {
                cx: bx, cy: shaftY1 - 0.16, cz: bz,
                segs: 14,
                matId: MAT_TRIM,
                profile: [
                    [br * 0.82, 0.00, true, MAT_STONE],
                    [br * 1.02, 0.05, true, MAT_TRIM],
                    [br * 1.12, 0.11, false, MAT_TRIM],
                    [br * 1.24, 0.17, true, MAT_TRIM],
                ],
            });
        }
    } else if (style === 'cast_iron') {
        // 博物花房铸铁细棱肋柱（32面修长凹槽柱 + 三段铆接饰环 + 维多利亚四向铁艺卷草柱头托臂）
        addLathe(mb, {
            cx: x, cy: shaftY0, cz: z,
            segs: 32,
            matId: MAT_METAL,
            flutes: 16,
            fluteAmp: 0.055,
            profile: [
                [radius * 0.86, 0.0, false],
                [radius * 0.81, shaftH * 0.5, false],
                [radius * 0.75, shaftH, true],
            ],
        });
        for (const frac of [0.24, 0.54, 0.82]) {
            addLathe(mb, {
                cx: x, cy: shaftY0 + shaftH * frac, cz: z,
                segs: 24,
                matId: MAT_TRIM,
                profile: [
                    [radius * 0.80, -0.055, true, MAT_TRIM],
                    [radius * 1.02, 0.0, false, MAT_METAL],
                    [radius * 0.80, 0.055, true, MAT_TRIM],
                ],
            });
        }
        const scrollSec = [[-0.022, 0.024], [0.022, 0.024], [0.022, -0.024], [-0.022, -0.024]];
        for (let k = 0; k < 4; k++) {
            const ang = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            addSweptProfile(mb, {
                points: [
                    [x + ca * radius * 0.78, shaftY1 - 0.42, z + sa * radius * 0.78],
                    [x + ca * radius * 1.26, shaftY1 - 0.14, z + sa * radius * 1.26],
                    [x + ca * radius * 1.62, shaftY1 + capH * 0.62, z + sa * radius * 1.62],
                    [x + ca * radius * 1.38, shaftY1 + capH * 0.96, z + sa * radius * 1.38],
                ],
                section: scrollSec,
                matId: MAT_METAL,
                capEnds: true,
            });
        }
    } else {
        // 古典高精度 24 凹槽收分柱 (entasis + 24 smooth concave Doric/Corinthian flutes)
        const useFlutes = Math.max(24, flutes);
        const shaftNodes = [];
        const stacks = 12;
        for (let s = 0; s <= stacks; s++) {
            const t = s / stacks;
            const ent = 1.0 - 0.085 * t * t * 0.6 - 0.055 * t;
            shaftNodes.push([radius * ent, t * shaftH, false, MAT_STONE]);
        }
        addLathe(mb, {
            cx: x, cy: shaftY0, cz: z,
            segs: Math.max(48, useFlutes * 2),
            matId: MAT_STONE,
            flutes: useFlutes,
            fluteAmp: 0.044,
            profile: shaftNodes,
        });
    }

    // 3. 精雕颈部 astragal 圆线 + 钟形柱头 kalathos + 双层交错 16 向卷叶 + 4 支对角科林斯涡卷 (Diagonal Corner Volutes)
    addLathe(mb, {
        cx: x, cy: shaftY1 - 0.02, cz: z,
        segs: 36,
        matId: MAT_TRIM,
        profile: [
            [radius * 0.92, -0.055, true, MAT_TRIM],
            [radius * 1.06, 0.00, true, MAT_METAL],
            [radius * 0.95, 0.055, true, MAT_TRIM],
            [radius * 0.94, 0.14, false, MAT_STONE],
            [radius * 1.09, 0.28, false, MAT_TRIM],
            [radius * 1.28, 0.43, false, MAT_TRIM],
            [radius * 1.44, capH, true, MAT_TRIM],
        ],
    });

    const leafSec = [
        [-radius * 0.105, radius * 0.068, true, MAT_TRIM],
        [radius * 0.105, radius * 0.068, true, MAT_TRIM],
        [radius * 0.075, -radius * 0.058, true, MAT_STONE],
        [-radius * 0.075, -radius * 0.058, true, MAT_STONE],
    ];
    for (let tier = 0; tier < 2; tier++) {
        const yOff = tier === 0 ? 0.04 : 0.14;
        const hMul = tier === 0 ? 0.62 : 0.96;
        const rBase = tier === 0 ? 0.94 : 0.88;
        const angShift = tier === 0 ? 0 : Math.PI / 8;
        for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2 + angShift;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const reach = tier === 1 && k % 2 === 0 ? 1.42 : (tier === 1 ? 1.24 : 1.18);
            const pts = [
                [x + ca * radius * rBase, shaftY1 + yOff, z + sa * radius * rBase],
                [x + ca * radius * (0.98 * reach), shaftY1 + capH * hMul * 0.48, z + sa * radius * (0.98 * reach)],
                [x + ca * radius * (1.18 * reach), shaftY1 + capH * hMul * 0.86, z + sa * radius * (1.18 * reach)],
                [x + ca * radius * (0.96 * reach), shaftY1 + capH * hMul, z + sa * radius * (0.96 * reach)],
            ];
            addSweptProfile(mb, {
                points: pts,
                section: leafSec,
                matId: MAT_TRIM,
                capEnds: true,
            });
        }
    }
    // 4 支对角立体涡卷（斜托冠板四角）+ 冠板四面中央雕石花饰 (Abacus Corner Volutes & Fleurons)
    if (radius >= 0.24 && style !== 'cast_iron') {
        const volSec = [[-radius * 0.065, radius * 0.065], [radius * 0.065, radius * 0.065], [radius * 0.055, -radius * 0.055], [-radius * 0.055, -radius * 0.055]];
        for (let k = 0; k < 4; k++) {
            const ang = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            addSweptProfile(mb, {
                points: [
                    [x + ca * radius * 0.96, shaftY1 + capH * 0.44, z + sa * radius * 0.96],
                    [x + ca * radius * 1.44, shaftY1 + capH * 0.74, z + sa * radius * 1.44],
                    [x + ca * radius * 1.66, shaftY1 + capH * 0.96, z + sa * radius * 1.66],
                    [x + ca * radius * 1.54, shaftY1 + capH * 0.84, z + sa * radius * 1.54],
                ],
                section: volSec,
                matId: MAT_TRIM,
                capEnds: true,
            });
            const fAng = (k / 4) * Math.PI * 2;
            addLathe(mb, {
                cx: x + Math.cos(fAng) * (radius * 1.48),
                cy: shaftY1 + capH + abacusH * 0.56,
                cz: z + Math.sin(fAng) * (radius * 1.48),
                rx: k % 2 === 1 ? Math.PI * 0.5 : 0,
                rz: k % 2 === 0 ? Math.PI * 0.5 : 0,
                segs: 10,
                matId: MAT_TRIM,
                profile: [
                    [radius * 0.20, -0.02, true, MAT_TRIM],
                    [radius * 0.15, 0.04, false, MAT_TRIM],
                    [radius * 0.04, 0.07, true, MAT_METAL],
                ],
            });
        }
    }
    // 顶部三阶线脚挑檐 abacus 冠板（颈线 -> 下倾凹槽 -> 上冠平板）
    addChamferedBox(mb, {
        cx: x, cy: shaftY1 + capH + abacusH * 0.26, cz: z,
        sx: radius * 2.84, sy: abacusH * 0.46, sz: radius * 2.84,
        bevel: 0.030, matId: MAT_TRIM, matBevelId: MAT_STONE,
    });
    addChamferedBox(mb, {
        cx: x, cy: shaftY1 + capH + abacusH * 0.76, cz: z,
        sx: radius * 3.22, sy: abacusH * 0.54, sz: radius * 3.22,
        bevel: 0.036, matId: MAT_STONE, matBevelId: MAT_TRIM,
    });
}

/**
 * 构建多阶石质线脚拱券 + 可选三角拱肩石墙填充 + 雕刻拱心石悬垂
 */
export function addMultiOrderArch(mb, {
    span = 11.2,
    springY = 6.8,
    apexY = 10.6,
    z = 0,
    ribWidth = 0.52,
    ribDepth = 0.62,
    pointed = true,
    stepsPerHalf = 30,
    matId = MAT_STONE,
    matTrim = MAT_TRIM,
    withSpandrel = false,
    withPendant = true,
} = {}) {
    const half = span * 0.5;
    const rise = Math.max(0.8, apexY - springY);
    const pts = [];

    const evalSide = (t, sign) => {
        if (pointed) {
            const y = springY + rise * Math.pow(Math.sin(t * Math.PI * 0.5), 0.78);
            const xBase = sign * half * (1 - t);
            const xCurve = sign * half * Math.cos(t * Math.PI * 0.44);
            return [xBase * 0.32 + xCurve * 0.68, y, z];
        }
        const ang = t * Math.PI * 0.5;
        return [sign * half * Math.cos(ang), springY + rise * Math.sin(ang), z];
    };

    for (let i = 0; i <= stepsPerHalf; i++) {
        pts.push(evalSide(i / stepsPerHalf, -1));
    }
    for (let i = stepsPerHalf - 1; i >= 0; i--) {
        pts.push(evalSide(i / stepsPerHalf, 1));
    }

    // 三层叠级石作拱肋截面（外冠 dripstone / 内嵌凹凸槽 / 内弧腹卷 —— 无斑马铜边）
    const hw = ribWidth * 0.5;
    const hd = ribDepth * 0.5;
    const section = [
        [-hw * 1.15, hd * 1.05, true, matTrim],
        [hw * 0.40, hd * 1.05, true, matTrim],
        [hw * 0.40, hd * 0.68, true, matId],
        [hw * 1.00, hd * 0.68, true, matId],
        [hw * 1.00, hd * 0.25, true, matTrim],
        [hw * 1.16, hd * 0.14, false, matTrim],
        [hw * 1.16, -hd * 0.14, true, matTrim],
        [hw * 1.00, -hd * 0.25, true, matId],
        [hw * 1.00, -hd * 0.68, true, matId],
        [hw * 0.40, -hd * 0.68, true, matTrim],
        [hw * 0.40, -hd * 1.05, true, matTrim],
        [-hw * 1.15, -hd * 1.05, true, matId],
    ];

    addSweptProfile(mb, {
        points: pts,
        section,
        closedPath: false,
        matId,
        planeNormal: [0, 0, 1],
    });

    // 若需要与两侧墙壁或上方挑檐咬合，生成高精度砖石拱肩壁片（位于 y > springY >= 6.0，远离阅读区）
    if (withSpandrel) {
        const wallTopY = apexY + 0.55;
        const zFace = z + hd * 0.38;
        const zBack = z - hd * 0.38;
        const outerX = half + ribWidth * 0.55;
        const stepIndices = Math.floor(pts.length * 0.5);
        for (let side = 0; side < 2; side++) {
            const start = side === 0 ? 0 : stepIndices;
            const end = side === 0 ? stepIndices : pts.length - 1;
            const xEdge = side === 0 ? -outerX : outerX;
            for (let i = start; i < end; i++) {
                const pA = pts[i];
                const pB = pts[i + 1];
                const minY = Math.min(pA[1], pB[1]) + 0.08;
                if (wallTopY - minY < 0.08) continue;
                // 前面与背面石墙三角拱肩填充，封堵“浮空细黑框”
                if (side === 0) {
                    mb.addFlatQuad(
                        [pA[0], pA[1], zFace], [pB[0], pB[1], zFace],
                        [pB[0], wallTopY, zFace], [pA[0], wallTopY, zFace],
                        i * 0.18, 0, (i + 1) * 0.18, 1, matId,
                    );
                    mb.addFlatQuad(
                        [pB[0], pB[1], zBack], [pA[0], pA[1], zBack],
                        [pA[0], wallTopY, zBack], [pB[0], wallTopY, zBack],
                        i * 0.18, 0, (i + 1) * 0.18, 1, matId,
                    );
                } else {
                    mb.addFlatQuad(
                        [pA[0], pA[1], zFace], [pB[0], pB[1], zFace],
                        [pB[0], wallTopY, zFace], [pA[0], wallTopY, zFace],
                        i * 0.18, 0, (i + 1) * 0.18, 1, matId,
                    );
                    mb.addFlatQuad(
                        [pB[0], pB[1], zBack], [pA[0], pA[1], zBack],
                        [pA[0], wallTopY, zBack], [pB[0], wallTopY, zBack],
                        i * 0.18, 0, (i + 1) * 0.18, 1, matId,
                    );
                }
            }
            // 外翼垂直封边补齐拱肩到柱头处矩形角落
            const cornerX = side === 0 ? -half * 0.96 : half * 0.96;
            addChamferedBox(mb, {
                cx: (xEdge + cornerX) * 0.5,
                cy: (springY + wallTopY) * 0.5,
                cz: z,
                sx: Math.max(0.24, Math.abs(xEdge - cornerX) + 0.25),
                sy: Math.max(0.4, wallTopY - springY),
                sz: ribDepth * 0.78,
                bevel: 0.025,
                matId,
                matBevelId: matTrim,
            });
        }
    }

    // 精雕阶梯楔形拱心石 + 双面浮雕花瓣饰牌 + 拱肩镂雕圆花徽章 + 哥特内弧十对卷瓣石齿饰
    if (withSpandrel && span >= 7.5) {
        // 左右拱肩正背双面雕石四叶圆花徽章 (Carved Quatrefoil Spandrel Medallions，严格在 y > springY + 1.2)
        const spR = Math.min(0.62, rise * 0.17);
        const spY = springY + rise * 0.72;
        const spX = half * 0.78;
        for (const sgn of [-1, 1]) {
            for (const fSign of [-1, 1]) {
                const fz = z + fSign * (hd * 0.42);
                const mPts = [];
                for (let k = 0; k < 20; k++) {
                    const a = (k / 20) * Math.PI * 2;
                    mPts.push([sgn * spX + Math.cos(a) * spR, spY + Math.sin(a) * spR, fz]);
                }
                addSweptProfile(mb, {
                    points: mPts,
                    section: [[-0.048, 0.06], [0.048, 0.06], [0.040, -0.04], [-0.040, -0.04]],
                    closedPath: true,
                    matId: matTrim,
                    planeNormal: [0, 0, 1],
                });
                addLathe(mb, {
                    cx: sgn * spX, cy: spY, cz: fz + fSign * 0.02,
                    rx: Math.PI * 0.5,
                    segs: 12,
                    matId: matTrim,
                    profile: [
                        [spR * 0.42, -0.02, true, matTrim],
                        [spR * 0.28, 0.05, false, matTrim],
                        [0.015, 0.09, true, MAT_METAL],
                    ],
                });
            }
        }
    }
    addChamferedBox(mb, {
        cx: 0, cy: apexY + 0.08, cz: z,
        sx: ribWidth * 1.65, sy: ribWidth * 1.48, sz: ribDepth * 1.38,
        bevel: 0.045, matId: matTrim, matBevelId: matId,
    });
    for (const faceSign of [-1, 1]) {
        addLathe(mb, {
            cx: 0, cy: apexY + 0.06, cz: z + faceSign * (ribDepth * 0.70),
            rx: Math.PI * 0.5,
            segs: 18,
            matId: matTrim,
            profile: [
                [ribWidth * 0.56, -0.02, true, matTrim],
                [ribWidth * 0.46, 0.05, false, matTrim],
                [ribWidth * 0.24, 0.10, false, MAT_METAL],
                [0.015, 0.13, true, MAT_METAL],
            ],
        });
    }
    if (pointed && span >= 7.0) {
        // 哥特尖拱内腹对称 10 对卷瓣石齿饰 (Gothic Intrados Foliate Cusps / Dogtooth Moulding)
        const cuspCount = 10;
        for (let c = 1; c < cuspCount; c++) {
            const t = 0.12 + (c / cuspCount) * 0.78;
            for (const side of [-1, 1]) {
                const [px, py] = evalSide(t, side);
                const [px2, py2] = evalSide(Math.min(0.99, t + 0.03), side);
                const tx = px2 - px;
                const ty = py2 - py;
                const tl = Math.hypot(tx, ty) || 1;
                let inX = -ty / tl;
                let inY = tx / tl;
                if (inX * (-px) + inY * (springY - py) < 0) {
                    inX = -inX;
                    inY = -inY;
                }
                const ang = Math.atan2(inY, inX);
                addChamferedBox(mb, {
                    cx: px + inX * (hw * 0.94),
                    cy: py + inY * (hw * 0.94),
                    cz: z,
                    sx: ribWidth * 0.36,
                    sy: ribWidth * 0.20,
                    sz: ribDepth * 0.36,
                    bevel: 0.02,
                    rz: ang,
                    matId: matTrim,
                    matBevelId: matId,
                });
            }
        }
    }
    if (withPendant) {
        addLathe(mb, {
            cx: 0, cy: apexY - ribWidth * 0.65, cz: z,
            segs: 16,
            matId: MAT_TRIM,
            profile: [
                [0.015, -0.34, true, MAT_METAL],
                [0.075, -0.22, false, MAT_METAL],
                [0.18, -0.06, false, MAT_TRIM],
                [0.24, 0.08, true, MAT_TRIM],
            ],
        });
    }
}

/**
 * 构建深槽石雕花窗边框与分叉花瓣石棂玫瑰窗（含哥特外圈三叶圆花瓣、内圈尖拱花瓣与外雕卷叶花饰）
 */
export function addTraceryRoseWindow(mb, {
    cx = 0, cy = 4.6, cz = -13.2,
    radius = 4.2,
    spokes = 12,
} = {}) {
    // 1. 深斜切四阶石雕圆拱壁龛套筒 (72-Seg Multi-Order Carved Stone Embrasure Drum + 外滴水石冠环)
    addLathe(mb, {
        cx, cy, cz: cz + 0.16,
        rx: Math.PI * 0.5,
        segs: Math.max(64, spokes * 6),
        matId: MAT_STONE,
        profile: [
            [radius * 0.99, -0.30, true, MAT_TRIM],
            [radius * 1.03, -0.16, false, MAT_TRIM],
            [radius * 1.08, -0.04, true, MAT_STONE],
            [radius * 1.14, 0.09, false, MAT_TRIM],
            [radius * 1.20, 0.19, true, MAT_STONE],
            [radius * 1.27, 0.30, false, MAT_TRIM],
            [radius * 1.34, 0.36, true, MAT_TRIM],
            [radius * 1.34, -0.32, true, MAT_STONE],
        ],
    });

    // 1b. 外圈精雕 36 枚哥特卷叶石花结 (Carved Archivolt Rosette Bosses around the stone surround)
    const bossCount = spokes * 3;
    const bossRingR = radius * 1.18;
    for (let b = 0; b < bossCount; b++) {
        const a = ((b + 0.5) / bossCount) * Math.PI * 2;
        addLathe(mb, {
            cx: cx + Math.cos(a) * bossRingR,
            cy: cy + Math.sin(a) * bossRingR,
            cz: cz + 0.31,
            rx: Math.PI * 0.5,
            segs: 12,
            matId: MAT_TRIM,
            profile: [
                [radius * 0.042, -0.04, true, MAT_TRIM],
                [radius * 0.036, 0.03, false, MAT_TRIM],
                [radius * 0.018, 0.08, false, MAT_STONE],
                [0.008, 0.10, true, MAT_TRIM],
            ],
        });
    }

    // 2. 退凹彩绘琉璃圆盘（多环极坐标高细分拼片）
    const rings = 4;
    const segs = Math.max(48, spokes * 4);
    const ringRadii = [0.05, radius * 0.24, radius * 0.48, radius * 0.74, radius * 0.99];
    const zGlass = cz - 0.08;
    for (let r = 0; r < rings; r++) {
        const rIn = ringRadii[r];
        const rOut = ringRadii[r + 1];
        for (let i = 0; i < segs; i++) {
            const a0 = (i / segs) * Math.PI * 2;
            const a1 = ((i + 1) / segs) * Math.PI * 2;
            const p0 = [cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn, zGlass];
            const p1 = [cx + Math.cos(a1) * rIn, cy + Math.sin(a1) * rIn, zGlass];
            const p2 = [cx + Math.cos(a1) * rOut, cy + Math.sin(a1) * rOut, zGlass];
            const p3 = [cx + Math.cos(a0) * rOut, cy + Math.sin(a0) * rOut, zGlass];
            const rUv = (0.30 + (r + 1) / rings) * 1.15;
            const u0 = 1.1 + Math.cos(a0) * rUv;
            const v0 = 1.1 + Math.sin(a0) * rUv;
            const u1 = 1.1 + Math.cos(a1) * rUv;
            const v1 = 1.1 + Math.sin(a1) * rUv;
            mb.addFlatQuad(p0, p3, p2, p1, u0, v0, u1, v1, MAT_GLASS);
        }
    }

    // 3. 光滑扫掠同心石棂圈 + 纤细铜铅条环
    const addRingTrace = (r, halfW, halfD, matRing) => {
        const ringPts = [];
        const rSeg = Math.max(52, spokes * 4);
        for (let i = 0; i < rSeg; i++) {
            const a = (i / rSeg) * Math.PI * 2;
            ringPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz + 0.03]);
        }
        const sec = [
            [-halfW, halfD * 0.65],
            [0, halfD],
            [halfW, halfD * 0.65],
            [halfW * 0.85, -halfD * 0.8],
            [-halfW * 0.85, -halfD * 0.8],
        ];
        addSweptProfile(mb, {
            points: ringPts,
            section: sec,
            closedPath: true,
            matId: matRing,
            planeNormal: [0, 0, 1],
        });
    };

    addRingTrace(radius * 0.25, 0.048, 0.14, MAT_TRIM);
    addRingTrace(radius * 0.56, 0.058, 0.16, MAT_TRIM);
    addRingTrace(radius * 0.72, 0.036, 0.11, MAT_TRIM);
    addRingTrace(radius * 0.88, 0.034, 0.10, MAT_METAL);
    addRingTrace(radius * 0.97, 0.135, 0.25, MAT_TRIM);

    // 4. 放射雕石小柱 + 内层哥特尖瓣小拱 + 外层 Y 型尖拱与十二瓣四叶圆花窗眼 (Rose Petals & Quatrefoils)
    const stepAng = (Math.PI * 2) / spokes;
    const petalR = Math.min(radius * 0.105, radius * 0.79 * Math.sin(stepAng * 0.5) * 0.72);
    for (let s = 0; s < spokes; s++) {
        const ang = s * stepAng;
        const nextSpokeAng = (s + 1) * stepAng;
        const midAng = (s + 0.5) * stepAng;
        const spokeMid = radius * 0.58;

        // 内段雕石辐射主肋 + 微雕小柱头柱础圆箍
        addChamferedBox(mb, {
            cx: cx + Math.cos(ang) * (spokeMid * 0.54),
            cy: cy + Math.sin(ang) * (spokeMid * 0.54),
            cz: cz + 0.035,
            sx: spokeMid * 0.72, sy: 0.072, sz: 0.175,
            bevel: 0.018, rz: ang, matId: MAT_TRIM, matBevelId: MAT_STONE,
        });
        // 放射肋中段微雕束腰小石环（模拟巴黎圣母院玫瑰窗细小柱头）
        addChamferedBox(mb, {
            cx: cx + Math.cos(ang) * (radius * 0.54),
            cy: cy + Math.sin(ang) * (radius * 0.54),
            cz: cz + 0.045,
            sx: 0.09, sy: 0.14, sz: 0.20,
            bevel: 0.02, rz: ang, matId: MAT_TRIM,
        });

        // 内层哥特三叶尖瓣小拱连接相邻两辐（r = 0.42 -> 0.56，带真 3D 内扣叶尖）
        const innerArchPts = [];
        for (let k = 0; k <= 10; k++) {
            const tt = k / 10;
            const aLerp = ang + tt * stepAng;
            const mainBump = Math.pow(Math.sin(tt * Math.PI), 0.76);
            const trefoilNotch = -0.022 * Math.pow(Math.sin(tt * Math.PI * 3.0), 2.0) * Math.sin(tt * Math.PI);
            const rCur = radius * (0.42 + 0.135 * mainBump + trefoilNotch);
            innerArchPts.push([cx + Math.cos(aLerp) * rCur, cy + Math.sin(aLerp) * rCur, cz + 0.048]);
        }
        addSweptProfile(mb, {
            points: innerArchPts,
            section: [[-0.028, 0.078], [0.028, 0.078], [0.024, -0.078], [-0.024, -0.078]],
            matId: MAT_TRIM,
            planeNormal: [0, 0, 1],
            capEnds: true,
        });

        // 外段 6 点顺滑哥特尖花叶双拱叉 (Curved Y-fork Tracery Petals)
        for (const targetAng of [midAng, (s - 0.5) * stepAng]) {
            const forkPts = [];
            for (let k = 0; k <= 5; k++) {
                const tt = k / 5;
                const aCur = ang + (targetAng - ang) * Math.pow(tt, 0.85);
                const rCur = spokeMid + (radius * 0.95 - spokeMid) * tt + Math.sin(tt * Math.PI) * radius * 0.034;
                forkPts.push([cx + Math.cos(aCur) * rCur, cy + Math.sin(aCur) * rCur, cz + 0.045]);
            }
            addSweptProfile(mb, {
                points: forkPts,
                section: [[-0.036, 0.095], [0.036, 0.095], [0.030, -0.095], [-0.030, -0.095]],
                matId: MAT_TRIM,
                planeNormal: [0, 0, 1],
                capEnds: true,
            });
        }

        // 中层辐射式倍频 24 格哥特小拱廊 (Rayonnant 24-bay middle arcade: slender sub-mullions + 24 miniature pointed arches!)
        for (let subIdx = 0; subIdx < 2; subIdx++) {
            const subAng0 = ang + subIdx * stepAng * 0.5;
            const subAng1 = ang + (subIdx + 1) * stepAng * 0.5;
            const subMid = (subAng0 + subAng1) * 0.5;
            addChamferedBox(mb, {
                cx: cx + Math.cos(subMid) * (radius * 0.635),
                cy: cy + Math.sin(subMid) * (radius * 0.635),
                cz: cz + 0.042,
                sx: radius * 0.155, sy: 0.034, sz: 0.11,
                bevel: 0.007, rz: subMid, matId: MAT_TRIM, matBevelId: MAT_STONE,
            });
            const midArchPts = [];
            for (let k = 0; k <= 6; k++) {
                const tt = k / 6;
                const aLerp = subAng0 + tt * (subAng1 - subAng0);
                const rArch = radius * (0.665 + 0.055 * Math.pow(Math.sin(tt * Math.PI), 0.78));
                midArchPts.push([cx + Math.cos(aLerp) * rArch, cy + Math.sin(aLerp) * rArch, cz + 0.046]);
            }
            addSweptProfile(mb, {
                points: midArchPts,
                section: [[-0.020, 0.058], [0.020, 0.058], [0.017, -0.058], [-0.017, -0.058]],
                matId: MAT_TRIM,
                planeNormal: [0, 0, 1],
                capEnds: true,
            });
        }

        // 外花瓣湾内嵌雕石四叶圆花孔（True Gothic Quatrefoil Medallion Oculus + 四向雕石内扣尖瓣 + 十字铜棱）
        if (petalR >= 0.11) {
            const ocCx = cx + Math.cos(midAng) * (radius * 0.80);
            const ocCy = cy + Math.sin(midAng) * (radius * 0.80);
            const ocPts = [];
            const ocSegs = 20;
            for (let j = 0; j < ocSegs; j++) {
                const aJ = (j / ocSegs) * Math.PI * 2;
                // 四叶瓣状微收束曲线（True Quatrefoil silhouette）
                const foilWave = 1.0 - 0.12 * Math.pow(Math.abs(Math.sin((aJ - midAng) * 2.0)), 3.0);
                ocPts.push([ocCx + Math.cos(aJ) * petalR * foilWave, ocCy + Math.sin(aJ) * petalR * foilWave, cz + 0.05]);
            }
            addSweptProfile(mb, {
                points: ocPts,
                section: [[-0.025, 0.072], [0.025, 0.072], [0.020, -0.072], [-0.020, -0.072]],
                closedPath: true,
                matId: MAT_TRIM,
                planeNormal: [0, 0, 1],
            });
            // 四向内扣小石尖瓣 + 中心铜嵌细十字
            for (let q = 0; q < 4; q++) {
                const qAng = midAng + (q + 0.5) * Math.PI * 0.5;
                addChamferedBox(mb, {
                    cx: ocCx + Math.cos(qAng) * (petalR * 0.68),
                    cy: ocCy + Math.sin(qAng) * (petalR * 0.68),
                    cz: cz + 0.055,
                    sx: petalR * 0.34, sy: 0.032, sz: 0.072,
                    bevel: 0.006, rz: qAng, matId: MAT_TRIM,
                });
            }
            addChamferedBox(mb, {
                cx: ocCx, cy: ocCy, cz: cz + 0.02,
                sx: petalR * 1.75, sy: 0.022, sz: 0.055,
                bevel: 0.004, rz: midAng, matId: MAT_METAL,
            });
            addChamferedBox(mb, {
                cx: ocCx, cy: ocCy, cz: cz + 0.02,
                sx: petalR * 1.75, sy: 0.022, sz: 0.055,
                bevel: 0.004, rz: midAng + Math.PI * 0.5, matId: MAT_METAL,
            });
        }
        // 主辐外缘间隙精雕三叶小圆眼 (Interstitial Spandrel Trefoil Oculi at r = 0.89R along main spokes)
        if (radius >= 2.2) {
            const spR = radius * 0.052;
            const spCx = cx + Math.cos(ang) * (radius * 0.89);
            const spCy = cy + Math.sin(ang) * (radius * 0.89);
            const spPts = [];
            for (let j = 0; j < 12; j++) {
                const aJ = (j / 12) * Math.PI * 2;
                spPts.push([spCx + Math.cos(aJ) * spR, spCy + Math.sin(aJ) * spR, cz + 0.048]);
            }
            addSweptProfile(mb, {
                points: spPts,
                section: [[-0.018, 0.055], [0.018, 0.055], [0.015, -0.055], [-0.015, -0.055]],
                closedPath: true,
                matId: MAT_TRIM,
                planeNormal: [0, 0, 1],
            });
        }

        // 后层纤细铜嵌丝拉杆（质感点缀）
        addChamferedBox(mb, {
            cx: cx + Math.cos(ang) * (radius * 0.48),
            cy: cy + Math.sin(ang) * (radius * 0.48),
            cz: cz - 0.02,
            sx: radius * 0.94, sy: 0.022, sz: 0.048,
            bevel: 0.005, rz: ang, matId: MAT_METAL,
        });
        // 外环辅助次辐（位于相邻主辐中线外缘 0.88R->0.96R）
        if (nextSpokeAng > ang) {
            addChamferedBox(mb, {
                cx: cx + Math.cos(midAng) * (radius * 0.915),
                cy: cy + Math.sin(midAng) * (radius * 0.915),
                cz: cz + 0.03,
                sx: radius * 0.11, sy: 0.044, sz: 0.12,
                bevel: 0.01, rz: midAng, matId: MAT_TRIM,
            });
        }
    }

    // 5. 精致车削中央花冠芯饰 + 十二瓣放射石雕小花萼
    addLathe(mb, {
        cx, cy, cz: cz + 0.06,
        rx: Math.PI * 0.5,
        segs: 24,
        matId: MAT_TRIM,
        profile: [
            [0.015, 0.18, true, MAT_METAL],
            [radius * 0.075, 0.14, false, MAT_METAL],
            [radius * 0.125, 0.08, true, MAT_TRIM],
            [radius * 0.175, 0.02, false, MAT_TRIM],
            [radius * 0.195, -0.09, true, MAT_TRIM],
        ],
    });
    for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        addChamferedBox(mb, {
            cx: cx + Math.cos(a) * (radius * 0.16),
            cy: cy + Math.sin(a) * (radius * 0.16),
            cz: cz + 0.09,
            sx: radius * 0.11, sy: radius * 0.042, sz: 0.09,
            bevel: 0.01, rz: a, matId: MAT_TRIM, matBevelId: MAT_METAL,
        });
    }
}

/**
 * 构建带深槽石框窗套、坡面窗台、细石棂格与哥特/半圆拱窗头的立体花窗 (Lancet / Palladian / Shoji)
 */
export function addRecessedWindowBay(mb, {
    cx = 0, cy = 4.0, cz = -12.0,
    width = 1.8, height = 6.2,
    depth = 0.52,
    ry = 0, rz = 0,
    cols = 2, rows = 4,
    headType = 'pointed',
    frameMat = MAT_TRIM,
} = {}) {
    const T = (lx, ly, lz) => transformPoint([lx, ly, lz], cx, cy, cz, 0, ry, rz);
    const hw = width * 0.5;
    const hh = height * 0.5;
    const zGlass = -depth * 0.22;

    // 1. 退凹彩绘玻璃本体（世界尺度归一化 UV 避免拉扁马赛克）
    const glassTopY = headType === 'flat' ? hh : hh - hw * 0.35;
    mb.addFlatQuad(
        T(-hw, -hh, zGlass), T(hw, -hh, zGlass),
        T(hw, glassTopY, zGlass), T(-hw, glassTopY, zGlass),
        0, 0, Math.max(1, width * 0.7), Math.max(1, height * 0.4), MAT_GLASS,
    );

    if (headType !== 'flat') {
        // 拱头部分填满高细分弧形玻璃扇面，消除多边形折角
        const archSteps = 22;
        const topApex = hh + (headType === 'pointed' ? hw * 0.52 : hw * 0.28);
        const centerTop = T(0, glassTopY, zGlass);
        for (let i = 0; i < archSteps; i++) {
            const t0 = i / archSteps;
            const t1 = (i + 1) / archSteps;
            const evalArch = (t) => {
                const ang = t * Math.PI;
                const ax = -hw * Math.cos(ang);
                const s = Math.sin(ang);
                const lift = headType === 'pointed' ? Math.pow(s, 0.75) : s;
                const ay = glassTopY + (topApex - glassTopY) * lift;
                return [ax, ay];
            };
            const [x0, y0] = evalArch(t0);
            const [x1, y1] = evalArch(t1);
            mb.addFlatTri(centerTop, T(x1, y1, zGlass), T(x0, y0, zGlass), 0.5, 0.7, t1, 1.0, t0, 1.0, MAT_GLASS);
        }
    }

    // 2. 深窗框侧壁拥墙 + 左右附壁圆柱线脚窗柱 (Jamb Colonnettes) + 多阶窗台
    const jt = 0.17;
    const jd = depth;
    const rectH = headType === 'flat' ? height : (glassTopY - (-hh));
    const rectCy = -hh + rectH * 0.5;
    for (const sxSign of [-1, 1]) {
        addChamferedBox(mb, {
            ...ptToObj(T(sxSign * (hw + jt * 0.45), rectCy, 0)),
            sx: jt, sy: rectH + 0.08, sz: jd, bevel: 0.032, ry, rz, matId: frameMat, matBevelId: MAT_STONE,
        });
        // 窗框内缘精致细圆柱与上下微雕柱头柱础（非平面条窗直接升格为实体石刻窗龛）
        if (width >= 1.35) {
            const [cxJ, cyJ, czJ] = T(sxSign * (hw + 0.02), -hh + 0.04, jd * 0.34);
            addLathe(mb, {
                cx: cxJ, cy: cyJ, cz: czJ,
                segs: 14,
                rz,
                matId: frameMat,
                profile: [
                    [0.068, 0.00, true, frameMat],
                    [0.042, 0.14, true, frameMat],
                    [0.038, rectH - 0.20, true, frameMat],
                    [0.066, rectH - 0.04, true, MAT_TRIM],
                    [0.072, rectH + 0.02, true, frameMat],
                ],
            });
        }
    }
    // 外挑窗台线脚 + 下沿一对雕石托檐托块 (Sill Corbel Brackets)
    addChamferedBox(mb, {
        ...ptToObj(T(0, -hh - 0.08, 0.08)),
        sx: width + jt * 2.5, sy: 0.18, sz: jd + 0.26, bevel: 0.038, ry, rz, matId: MAT_TRIM, matBevelId: MAT_STONE,
    });
    if (width >= 1.35) {
        for (const cSign of [-1, 1]) {
            addChamferedBox(mb, {
                ...ptToObj(T(cSign * hw * 0.72, -hh - 0.24, 0.12)),
                sx: 0.22, sy: 0.18, sz: jd * 0.62, bevel: 0.025, ry, rz, matId: frameMat, matBevelId: MAT_STONE,
            });
        }
    }

    if (headType === 'flat') {
        addChamferedBox(mb, {
            ...ptToObj(T(0, hh + 0.08, 0.06)),
            sx: width + jt * 2.3, sy: 0.20, sz: jd + 0.20, bevel: 0.038, ry, rz, matId: frameMat, matBevelId: MAT_STONE,
        });
    } else {
        // 顶部高细分双阶拱楣与滴水檐线 (Hoodmould Arch) + 哥特尖顶山花尖饰 (Gablet Finial)
        const archPts = [];
        const steps = 26;
        const topApex = hh + (headType === 'pointed' ? hw * 0.54 : hw * 0.30);
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const ang = t * Math.PI;
            const ax = -hw * 1.06 * Math.cos(ang);
            const lift = headType === 'pointed' ? Math.pow(Math.sin(ang), 0.75) : Math.sin(ang);
            const ay = glassTopY + (topApex - glassTopY) * lift;
            archPts.push(T(ax, ay, 0.05));
        }
        const bNorm = rotateVec([0, 0, 1], 0, ry, rz);
        addSweptProfile(mb, {
            points: archPts,
            section: [
                [-0.125, jd * 0.50],
                [0.105, jd * 0.58],
                [0.145, 0.0],
                [0.095, -jd * 0.48],
                [-0.105, -jd * 0.48],
            ],
            matId: frameMat,
            planeNormal: bNorm,
            capEnds: true,
        });
        if (headType === 'pointed' && width >= 1.35) {
            const [fx, fy, fz] = T(0, topApex + 0.08, 0.14);
            addLathe(mb, {
                cx: fx, cy: fy, cz: fz,
                segs: 12,
                rz,
                matId: frameMat,
                profile: [
                    [0.11, 0.00, true, frameMat],
                    [0.065, 0.14, false, MAT_TRIM],
                    [0.095, 0.24, false, MAT_TRIM],
                    [0.02, 0.40, true, MAT_METAL],
                ],
            });
        }

        // 拱头内高细分哥特四叶圆花窗眼 + 两侧叶尖拱肩小圆眼 + 每联子窗独立三叶小拱头 (Rayonnant Bar Tracery / Palladian Fanlight)
        if (width >= 1.35) {
            const ocPts = [];
            const ocR = Math.min(hw * 0.31, (topApex - glassTopY) * 0.43);
            const ocY = glassTopY + ocR * 1.18;
            for (let i = 0; i < 32; i++) {
                const a = (i / 32) * Math.PI * 2;
                const foil = headType === 'pointed' ? (1.0 - 0.10 * Math.pow(Math.abs(Math.sin(a * 3.0)), 2.5)) : 1.0;
                ocPts.push(T(Math.cos(a) * ocR * foil, ocY + Math.sin(a) * ocR * foil, zGlass + 0.085));
            }
            addSweptProfile(mb, {
                points: ocPts,
                section: [[-0.034, 0.078], [0.034, 0.078], [0.028, -0.078], [-0.028, -0.078]],
                closedPath: true,
                matId: frameMat,
                planeNormal: bNorm,
            });
            // 窗拱内侧六向/四向放射细辐
            const spokeN = headType === 'pointed' ? 6 : 8;
            for (let k = 0; k < spokeN; k++) {
                const ang = (k / spokeN) * Math.PI * 2 + Math.PI / spokeN;
                addChamferedBox(mb, {
                    ...ptToObj(T(Math.cos(ang) * ocR * 0.46, ocY + Math.sin(ang) * ocR * 0.46, zGlass + 0.085)),
                    sx: ocR * 0.88, sy: 0.024, sz: 0.056, bevel: 0.005, ry, rz: rz + ang, matId: frameMat,
                });
            }
            // 每一联子窗顶部的独立哥特尖瓣小拱 (Individual Sub-Lancet Pointed Cusped Heads)
            if (cols >= 2) {
                const lightW = width / cols;
                for (let cIdx = 0; cIdx < cols; cIdx++) {
                    const subCx = -hw + (cIdx + 0.5) * lightW;
                    const subR = lightW * 0.47;
                    const subPts = [];
                    for (let i = 0; i <= 10; i++) {
                        const tt = i / 10;
                        const ang = tt * Math.PI;
                        const lift = headType === 'pointed'
                            ? Math.pow(Math.sin(ang), 0.74) * (1.0 - 0.10 * Math.pow(Math.sin(tt * Math.PI * 3.0), 2.0))
                            : Math.sin(ang);
                        subPts.push(T(subCx - subR * Math.cos(ang), glassTopY - 0.02 + lift * Math.min(ocR * 0.86, lightW * 0.52), zGlass + 0.078));
                    }
                    addSweptProfile(mb, {
                        points: subPts,
                        section: [[-0.026, 0.062], [0.026, 0.062], [0.022, -0.062], [-0.022, -0.062]],
                        matId: frameMat,
                        planeNormal: bNorm,
                        capEnds: true,
                    });
                }
            }
            // 大跨度半圆窗帕拉第奥放射扇形窗棂 + 雕石拱心石 (Palladian Sunburst Mullions & Keystone)
            if (headType === 'arched' && width >= 2.2) {
                addChamferedBox(mb, {
                    ...ptToObj(T(0, topApex + 0.02, 0.14)),
                    sx: 0.24, sy: 0.34, sz: jd * 0.55, bevel: 0.025, ry, rz, matId: MAT_TRIM, matBevelId: MAT_STONE,
                });
                for (let k = 1; k <= 5; k++) {
                    const aFan = (k / 6) * Math.PI;
                    const fx = -Math.cos(aFan) * hw * 0.92;
                    const fy = glassTopY + Math.sin(aFan) * (topApex - glassTopY) * 0.92;
                    addSweptProfile(mb, {
                        points: [T(0, glassTopY, zGlass + 0.07), T(fx, fy, zGlass + 0.07)],
                        section: [[-0.020, 0.048], [0.020, 0.048], [0.018, -0.048], [-0.018, -0.048]],
                        matId: frameMat,
                        planeNormal: bNorm,
                        capEnds: true,
                    });
                }
            }
        }
    }

    // 3. 垂直雕石小柱中梃 + 细铜水平嵌条
    for (let c = 1; c < cols; c++) {
        const lx = -hw + (width * c) / cols;
        const isCenter = c === Math.floor(cols * 0.5) && cols >= 2;
        addChamferedBox(mb, {
            ...ptToObj(T(lx, rectCy, zGlass + 0.08)),
            sx: isCenter ? 0.078 : 0.042,
            sy: rectH,
            sz: isCenter ? 0.18 : 0.09,
            bevel: isCenter ? 0.018 : 0.009,
            ry, rz,
            matId: isCenter ? frameMat : MAT_METAL,
        });
    }
    for (let r = 1; r < rows; r++) {
        const ly = -hh + (rectH * r) / rows;
        addChamferedBox(mb, {
            ...ptToObj(T(0, ly, zGlass + 0.05)),
            sx: width, sy: 0.038, sz: 0.08, bevel: 0.008, ry, rz, matId: MAT_METAL,
        });
    }
}

/**
 * 构建车削古典花瓶栏杆柱廊（取代粗糙光板长栏墙，适用于威尼斯水廊、圣坛隔栏、藏书阁二层走道）
 */
export function addTurnedBalustrade(mb, {
    x0, z0, x1, z1,
    y = 0.1,
    height = 0.94,
    spacing = 0.44,
    newelInterval = 3.2,
    matRail = MAT_TRIM,
    matBaluster = MAT_STONE,
    style = 'turned',
} = {}) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.4) return;
    const ux = dx / len;
    const uz = dz / len;
    const yaw = -Math.atan2(dz, dx);
    const pNorm = [-uz, 0, ux];

    // 1. 双阶雕花地袱条石与三阶外挑线脚扶手压顶
    const baseH = 0.14;
    const topH = 0.13;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    addChamferedBox(mb, {
        cx, cy: y + baseH * 0.5, cz,
        sx: len, sy: baseH, sz: 0.28, bevel: 0.025, ry: yaw, matId: matRail, matBevelId: matBaluster,
    });
    addChamferedBox(mb, {
        cx, cy: y + height - topH * 0.78, cz,
        sx: len, sy: topH * 0.42, sz: 0.26, bevel: 0.018, ry: yaw, matId: matBaluster, matBevelId: matRail,
    });
    addChamferedBox(mb, {
        cx, cy: y + height - topH * 0.34, cz,
        sx: len + 0.06, sy: topH * 0.68, sz: 0.34, bevel: 0.032, ry: yaw, matId: matRail, matBevelId: matBaluster,
    });

    // 2. 分段方墩望柱 (Newels) + 哥特镂空三叶尖拱雕石栏板 OR 车削双腹花瓶状石栏柱
    const balH = Math.max(0.32, height - baseH - topH);
    const balY = y + baseH;
    const totalCount = Math.max(2, Math.round(len / spacing));
    const newelEvery = Math.max(4, Math.round(newelInterval / spacing));

    for (let i = 0; i <= totalCount; i++) {
        const dist = (i / totalCount) * len;
        const bx = x0 + ux * dist;
        const bz = z0 + uz * dist;
        const isNewel = i === 0 || i === totalCount || (i % newelEvery === 0);
        if (isNewel) {
            addChamferedBox(mb, {
                cx: bx, cy: y + height * 0.5, cz: bz,
                sx: 0.30, sy: height + 0.08, sz: 0.30,
                bevel: 0.030, ry: yaw, matId: matRail, matBevelId: matBaluster,
            });
            addLathe(mb, {
                cx: bx, cy: y + height + 0.04, cz: bz,
                segs: style === 'gothic_tracery' ? 8 : 16,
                matId: matRail,
                profile: [
                    [0.105, 0.0, true, matRail],
                    [0.078, 0.06, false, matRail],
                    [0.092, 0.12, false, matRail],
                    [0.052, 0.18, false, MAT_METAL],
                    [0.014, 0.26, true, MAT_METAL],
                ],
            });
        } else if (style === 'gothic_tracery') {
            // 哥特纤细八角小立柱（带微雕柱础与小柱头）
            addLathe(mb, {
                cx: bx, cy: balY, cz: bz,
                segs: 8,
                matId: matRail,
                profile: [
                    [0.064, 0.00, true, matRail],
                    [0.042, 0.06, true, matBaluster],
                    [0.036, balH * 0.68, false, matBaluster],
                    [0.058, balH * 0.78, true, matRail],
                    [0.046, balH * 1.00, true, matRail],
                ],
            });
        } else {
            addLathe(mb, {
                cx: bx, cy: balY, cz: bz,
                segs: 16,
                matId: matBaluster,
                profile: [
                    [0.080, 0.00, true, matRail],
                    [0.076, balH * 0.10, true, matRail],
                    [0.042, balH * 0.22, false, matBaluster],
                    [0.094, balH * 0.42, false, matBaluster],
                    [0.076, balH * 0.62, false, matBaluster],
                    [0.040, balH * 0.78, false, matBaluster],
                    [0.072, balH * 0.90, true, matRail],
                    [0.080, balH * 1.00, true, matRail],
                ],
            });
        }
        // 哥特镂空护栏相邻立柱间架设真 3D 尖拱券 + 镂空小圆花孔
        if (style === 'gothic_tracery' && i < totalCount) {
            const distNext = ((i + 1) / totalCount) * len;
            const dSpan = distNext - dist;
            if (dSpan >= 0.24) {
                const archPts = [];
                for (let k = 0; k <= 8; k++) {
                    const tt = k / 8;
                    const dd = dist + tt * dSpan;
                    const archY = balY + balH * 0.56 + Math.pow(Math.sin(tt * Math.PI), 0.76) * (balH * 0.36);
                    archPts.push([x0 + ux * dd, archY, z0 + uz * dd]);
                }
                addSweptProfile(mb, {
                    points: archPts,
                    section: [[-0.022, 0.052], [0.022, 0.052], [0.018, -0.052], [-0.018, -0.052]],
                    matId: matRail,
                    planeNormal: pNorm,
                    capEnds: true,
                });
            }
        }
    }
}

/**
 * 构建高细节外围围合墙龛（消除侧廊大面积黑色虚空，支持盲拱壁龛或秘阁精装书柜架）
 */
export function addEnclosureWallBay(mb, {
    cx = 0, cy = 4.2, cz = 0,
    width = 3.8, height = 8.4,
    ry = 0,
    bookshelf = false,
} = {}) {
    const T = (lx, ly, lz) => transformPoint([lx, ly, lz], cx, cy - height * 0.5, cz, 0, ry, 0);
    const bNorm = rotateVec([0, 0, 1], 0, ry, 0);
    const hw = width * 0.5;
    const pilW = 0.42;

    // 1. 实体背墙（退后 0.42m，留出厚实阴影凹槽）
    addChamferedBox(mb, {
        ...ptToObj(T(0, height * 0.5, -0.34)),
        sx: width + 0.1, sy: height, sz: 0.34, bevel: 0.025, ry, matId: MAT_STONE,
    });
    // 2. 底部腰墙台座与真 3D 哥特尖拱盲窗镶板浮雕 + 上部齿饰檐口线脚
    addChamferedBox(mb, {
        ...ptToObj(T(0, 0.55, -0.06)),
        sx: width, sy: 1.1, sz: 0.52, bevel: 0.035, ry, matId: MAT_TRIM, matBevelId: MAT_STONE,
    });
    const innerW = Math.max(1.2, width - pilW * 1.9);
    const dadoBays = width >= 3.2 ? 3 : 2;
    const dadoW = innerW / dadoBays;
    for (let db = 0; db < dadoBays; db++) {
        const dxDado = -innerW * 0.5 + (db + 0.5) * dadoW;
        addChamferedBox(mb, {
            ...ptToObj(T(dxDado, 0.54, 0.15)),
            sx: dadoW * 0.84, sy: 0.72, sz: 0.14, bevel: 0.022, ry, matId: MAT_STONE, matBevelId: MAT_TRIM,
        });
        const dArchPts = [];
        for (let k = 0; k <= 8; k++) {
            const a = (k / 8) * Math.PI;
            dArchPts.push(T(dxDado - dadoW * 0.36 * Math.cos(a), 0.64 + Math.pow(Math.sin(a), 0.78) * 0.24, 0.22));
        }
        addSweptProfile(mb, {
            points: dArchPts,
            section: [[-0.024, 0.042], [0.024, 0.042], [0.020, -0.042], [-0.020, -0.042]],
            matId: MAT_TRIM,
            planeNormal: bNorm,
            capEnds: true,
        });
    }
    addChamferedBox(mb, {
        ...ptToObj(T(0, 1.12, 0.14)),
        sx: width + 0.06, sy: 0.12, sz: 0.38, bevel: 0.022, ry, matId: MAT_TRIM, matBevelId: MAT_STONE,
    });
    addChamferedBox(mb, {
        ...ptToObj(T(0, height - 0.26, 0.04)),
        sx: width + 0.12, sy: 0.44, sz: 0.68, bevel: 0.04, ry, matId: MAT_TRIM, matBevelId: MAT_STONE,
    });
    // 3. 左右镶嵌壁柱框出深壁龛空间
    for (const sxSign of [-1, 1]) {
        addChamferedBox(mb, {
            ...ptToObj(T(sxSign * (hw - pilW * 0.45), height * 0.5, -0.04)),
            sx: pilW, sy: height - 0.4, sz: 0.52, bevel: 0.03, ry, matId: MAT_TRIM, matBevelId: MAT_STONE,
        });
    }

    // 4. 中部水平石腰线 + 盲拱双连拱壁龛或层架藏书
    addChamferedBox(mb, {
        ...ptToObj(T(0, 3.65, 0.02)),
        sx: width - pilW * 0.5, sy: 0.22, sz: 0.54, bevel: 0.03, ry, matId: MAT_TRIM,
    });

    if (bookshelf) {
        // 秘阁精装皇家藏书层架（4 层精装立册 + 水平堆叠大开本古卷 + 顶部滚轮长梯黄铜滑轨杆 + 拱顶雕木护槛）
        const archPts = [];
        for (let i = 0; i <= 16; i++) {
            const a = (i / 16) * Math.PI;
            archPts.push(T(-innerW * 0.48 * Math.cos(a), 3.04 + Math.sin(a) * 0.44, -0.03));
        }
        addSweptProfile(mb, {
            points: archPts,
            section: [[-0.085, 0.15], [0.085, 0.15], [0.075, -0.15], [-0.075, -0.15]],
            matId: MAT_TRIM,
            planeNormal: bNorm,
            capEnds: true,
        });
        // 顶部滚轮长梯横贯黄铜滑轨杆 (Brass Rolling-Ladder Track Rail)
        addChamferedBox(mb, {
            ...ptToObj(T(0, 3.48, 0.24)),
            sx: width, sy: 0.042, sz: 0.042, bevel: 0.008, ry, matId: MAT_METAL,
        });
        const shelfLevels = [1.22, 1.76, 2.30, 2.84];
        for (let sIdx = 0; sIdx < shelfLevels.length; sIdx++) {
            const shelfY = shelfLevels[sIdx];
            addChamferedBox(mb, {
                ...ptToObj(T(0, shelfY, -0.07)),
                sx: innerW, sy: 0.07, sz: 0.38, bevel: 0.012, ry, matId: MAT_TRIM,
            });
            const bookSlots = 12;
            const slotW = (innerW * 0.90) / bookSlots;
            for (let b = 0; b < bookSlots; b++) {
                const seed = (b * 7 + sIdx * 13) % 11;
                const bx = -innerW * 0.44 + (b + 0.5) * slotW;
                if (b === 5 && sIdx % 2 === 1) {
                    // 水平平叠两册厚重羊皮纸大开本古卷 (Stacked Horizontal Folio Volumes)
                    for (let st = 0; st < 2; st++) {
                        addChamferedBox(mb, {
                            ...ptToObj(T(bx + slotW * 0.3, shelfY + 0.075 + st * 0.078, -0.08)),
                            sx: slotW * 1.85, sy: 0.068, sz: 0.26, bevel: 0.010, ry,
                            matId: st === 0 ? MAT_STONE : MAT_TRIM, matBevelId: MAT_METAL,
                        });
                    }
                    b++;
                    continue;
                }
                const bh = 0.30 + (seed % 4) * 0.048;
                const bw = slotW * (0.72 + (seed % 3) * 0.08);
                const lean = (b === bookSlots - 1 && sIdx % 2 === 0) ? -0.14 : 0;
                addChamferedBox(mb, {
                    ...ptToObj(T(bx, shelfY + 0.035 + bh * 0.5, -0.09 + (seed % 2) * 0.025)),
                    sx: bw,
                    sy: bh,
                    sz: 0.23 + (seed % 3) * 0.02,
                    bevel: 0.010,
                    ry,
                    rz: lean,
                    matId: seed % 6 === 0 ? MAT_METAL : (b % 2 === 0 ? MAT_TRIM : MAT_STONE),
                    matBevelId: seed % 4 === 0 ? MAT_METAL : null,
                });
            }
        }
    } else if (height >= 6.4) {
        // 精雕双连尖顶盲拱壁龛（附壁小圆柱中梃 + 拱肩圆花徽章 + 上檐古典齿饰块）
        const subW = innerW * 0.46;
        const [mxCol, myCol, mzCol] = T(0, 3.76, -0.06);
        addLathe(mb, {
            cx: mxCol, cy: myCol, cz: mzCol,
            segs: 12,
            matId: MAT_TRIM,
            profile: [
                [0.12, 0.00, true, MAT_TRIM],
                [0.078, 0.14, true, MAT_STONE],
                [0.072, Math.max(1.2, height - 4.7), false, MAT_STONE],
                [0.12, Math.max(1.36, height - 4.54), true, MAT_TRIM],
            ],
        });
        // 檐口古典齿饰块阵列 (Dentil Course under upper cornice)
        const dentCount = Math.max(4, Math.floor(width / 0.36));
        for (let d = 0; d < dentCount; d++) {
            const dx = -hw + ((d + 0.5) / dentCount) * width;
            addChamferedBox(mb, {
                ...ptToObj(T(dx, height - 0.56, 0.14)),
                sx: 0.14, sy: 0.16, sz: 0.22, bevel: 0.015, ry, matId: MAT_TRIM,
            });
        }
        const archSpring = Math.min(height - 1.35, 6.05);
        const archTop = Math.min(height - 0.62, archSpring + subW * 0.46);
        for (const archCx of [-innerW * 0.26, innerW * 0.26]) {
            const blindPts = [];
            for (let i = 0; i <= 14; i++) {
                const a = (i / 14) * Math.PI;
                blindPts.push(T(
                    archCx - (subW * 0.46) * Math.cos(a),
                    archSpring + (archTop - archSpring) * Math.pow(Math.sin(a), 0.80),
                    -0.06,
                ));
            }
            addSweptProfile(mb, {
                points: blindPts,
                section: [[-0.085, 0.15], [0.085, 0.15], [0.075, -0.14], [-0.075, -0.14]],
                matId: MAT_TRIM,
                planeNormal: bNorm,
                capEnds: true,
            });
        }
        // 双拱之间上方镂雕小圆花饰 (Tympanum Medallion Oculus)
        const medPts = [];
        for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2;
            medPts.push(T(Math.cos(a) * 0.24, Math.min(height - 0.92, archTop - 0.08) + Math.sin(a) * 0.24, -0.02));
        }
        addSweptProfile(mb, {
            points: medPts,
            section: [[-0.032, 0.065], [0.032, 0.065], [0.026, -0.065], [-0.026, -0.065]],
            closedPath: true,
            matId: MAT_TRIM,
            planeNormal: bNorm,
        });
    }
}

/**
 * 构建大殿高位交叉肋拱穹顶（Cross Groin Vault Ribs + 顶花结 + 可选实石拱腹片或晶庭玻璃天顶，严格位于 y >= springY）
 */
export function addGroinVaultBay(mb, {
    spanX = 9.5,
    zCenter = -6.2,
    bayDepth = 4.0,
    springY = 6.8,
    apexY = 10.6,
    withWebbing = false,
    conservatoryGlass = false,
    starVault = false,
} = {}) {
    const hx = spanX * 0.5;
    const hz = bayDepth * 0.5;
    const ribMat = conservatoryGlass ? MAT_METAL : MAT_TRIM;
    const ribSec = [
        [-0.14, 0.16], [0.14, 0.16], [0.17, 0.0], [0.11, -0.18], [-0.11, -0.18], [-0.17, 0.0],
    ];
    const evalVaultY = (s) => springY + (apexY - springY) * Math.pow(Math.max(0, Math.cos(s * Math.PI * 0.5)), 0.75);
    const evalSurfY = (u, v) => {
        const dU = Math.pow(Math.max(0, Math.cos(u * Math.PI * 0.5)), 0.78);
        const dV = Math.pow(Math.max(0, Math.cos(v * Math.PI * 0.5)), 0.78);
        return springY + (apexY - springY) * (dU * 0.78 + dV * 0.22);
    };
    // 两条高细分斜向交叉肋拱从四角柱头交汇到穹顶中心
    for (const diagSign of [-1, 1]) {
        const dPts = [];
        const steps = 22;
        for (let i = 0; i <= steps; i++) {
            const s = (i / steps) * 2 - 1;
            dPts.push([s * hx, evalVaultY(s), zCenter + diagSign * s * hz]);
        }
        addSweptProfile(mb, { points: dPts, section: ribSec, matId: ribMat });
    }
    // 纵向与横向脊肋 (Longitudinal & Transverse Ridge Ribs)
    const ridgeSec = [[-0.09, 0.10], [0.09, 0.10], [0.11, 0.0], [0.08, -0.12], [-0.08, -0.12], [-0.11, 0.0]];
    const longPts = [];
    for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        longPts.push([0, apexY - 0.02 + Math.sin(t * Math.PI) * 0.12, zCenter - hz + t * bayDepth]);
    }
    addSweptProfile(mb, { points: longPts, section: ridgeSec, matId: ribMat });

    // 高哥特星形扇肋拱（Tierceron & Lierne Star Vaulting + 四向星点雕石花结）
    if (starVault) {
        const subSec = [[-0.075, 0.095], [0.075, 0.095], [0.09, 0.0], [0.065, -0.105], [-0.065, -0.105], [-0.09, 0.0]];
        const transPts = [];
        for (let i = 0; i <= 14; i++) {
            const u = -1 + (i / 14) * 2;
            transPts.push([u * hx, evalSurfY(u, 0), zCenter]);
        }
        addSweptProfile(mb, { points: transPts, section: ridgeSec, matId: ribMat });

        // 四角柱头射向横向脊肋中点 (±0.48hx, zCenter) 与纵向脊肋中点 (0, zCenter ± 0.50hz) 的八条星肋 (Tiercerons)
        const targets = [
            [-0.48, 0.0],
            [0.48, 0.0],
            [0.0, -0.50],
            [0.0, 0.50],
        ];
        for (const sxSign of [-1, 1]) {
            for (const szSign of [-1, 1]) {
                // 每角连两条星肋：一条到同侧横脊中点，一条到同侧纵脊中点
                for (const [tu, tv] of [[sxSign * 0.48, 0.0], [0.0, szSign * 0.50]]) {
                    const tierPts = [];
                    for (let k = 0; k <= 8; k++) {
                        const t = k / 8;
                        const u = sxSign + (tu - sxSign) * t;
                        const v = szSign + (tv - szSign) * t;
                        tierPts.push([u * hx, evalSurfY(u, v) - 0.04, zCenter + v * hz]);
                    }
                    addSweptProfile(mb, { points: tierPts, section: subSec, matId: ribMat, capEnds: true });
                }
            }
        }
        // 中央星形菱框连肋 (Lierne Diamond Star) 连接四个星肋交点
        const lierneCorners = [
            [-0.48, 0.0],
            [0.0, -0.50],
            [0.48, 0.0],
            [0.0, 0.50],
        ];
        for (let c = 0; c < 4; c++) {
            const [u0, v0] = lierneCorners[c];
            const [u1, v1] = lierneCorners[(c + 1) % 4];
            const lPts = [];
            for (let k = 0; k <= 6; k++) {
                const t = k / 6;
                const u = u0 + (u1 - u0) * t;
                const v = v0 + (v1 - v0) * t;
                lPts.push([u * hx, evalSurfY(u, v) - 0.03, zCenter + v * hz]);
            }
            addSweptProfile(mb, { points: lPts, section: subSec, matId: ribMat, capEnds: true });
        }
        // 4 处星肋交点雕石花结 (Secondary Vault Bosses)
        for (const [bu, bv] of targets) {
            addLathe(mb, {
                cx: bu * hx,
                cy: evalSurfY(bu, bv) - 0.08,
                cz: zCenter + bv * hz,
                segs: 14,
                matId: MAT_TRIM,
                profile: [
                    [0.015, -0.14, true, MAT_METAL],
                    [0.09, -0.07, false, MAT_TRIM],
                    [0.24, 0.02, false, MAT_TRIM],
                    [0.28, 0.12, true, MAT_TRIM],
                ],
            });
        }
    }

    if (withWebbing || conservatoryGlass) {
        // 上位实体拱腹或温室琉璃采光天棚（10段细密曲面避免多边形折面，strictly y >= springY + 0.4）
        const matWeb = conservatoryGlass ? MAT_GLASS : MAT_STONE;
        const nU = 10;
        const evalSurface = (u, v) => [u * hx, evalSurfY(u, v) + 0.25, zCenter + v * hz];
        for (let iu = 0; iu < nU; iu++) {
            const u0 = -1 + (iu / nU) * 2;
            const u1 = -1 + ((iu + 1) / nU) * 2;
            const p00 = evalSurface(u0, -1);
            const p10 = evalSurface(u1, -1);
            const p11 = evalSurface(u1, 1);
            const p01 = evalSurface(u0, 1);
            const thick = conservatoryGlass ? 0.06 : 0.16;
            const up = (p) => [p[0], p[1] + thick, p[2]];
            // 下可见拱腹面 (-Y 法线) + 顶背面 (+Y 法线)
            mb.addFlatQuad(p00, p10, p11, p01, iu / nU, 0, (iu + 1) / nU, 1, matWeb);
            mb.addFlatQuad(up(p00), up(p01), up(p11), up(p10), iu / nU, 0, (iu + 1) / nU, 1, matWeb);
        }
    }

    // 中心交叉精雕石花冠吊顶盘
    addLathe(mb, {
        cx: 0, cy: apexY - 0.10, cz: zCenter,
        segs: 24,
        matId: MAT_TRIM,
        profile: [
            [0.02, -0.22, true, MAT_METAL],
            [0.11, -0.14, false, MAT_METAL],
            [0.36, 0.02, false, MAT_TRIM],
            [0.44, 0.18, true, MAT_TRIM],
        ],
    });
}

/**
 * 构建高精度连续曲面浑天仪黄铜星环（替换锯齿八边断砖：平滑扫掠线脚环带 + 12 处刻度钉 + 4 向枢轴耳）
 * 严格满足 VG2 三角面数与法线拓扑要求
 */
export function buildOrnateGimbalRing(radiusOrOpts = 3.6, tubeW = 0.12, tubeD = 0.20, segs = 64, matId = MAT_METAL) {
    let radius = radiusOrOpts;
    if (radiusOrOpts && typeof radiusOrOpts === 'object') {
        radius = radiusOrOpts.radius ?? 3.6;
        tubeW = radiusOrOpts.width ?? radiusOrOpts.tubeW ?? 0.12;
        tubeD = radiusOrOpts.thick ?? radiusOrOpts.tubeD ?? 0.20;
        segs = Math.max(56, radiusOrOpts.segments ?? radiusOrOpts.segs ?? 64);
        matId = radiusOrOpts.matId ?? MAT_METAL;
    } else {
        segs = Math.max(56, segs);
    }

    const mb = new MeshBuilder();
    const pts = [];
    for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push([Math.cos(a) * radius, Math.sin(a) * radius, 0]);
    }

    // 精雕阶梯带凹槽环带截面（含中心外脊、两侧渐收肩坡、内圈斜角）
    const hw = tubeW * 0.55;
    const hd = tubeD * 0.52;
    const section = [
        [-hw * 0.88, hd * 0.45, false, matId],
        [0.0, hd * 1.05, true, matId],
        [hw * 0.88, hd * 0.45, false, matId],
        [hw, 0.0, false, MAT_TRIM],
        [hw * 0.88, -hd * 0.45, false, matId],
        [0.0, -hd * 1.05, true, matId],
        [-hw * 0.88, -hd * 0.45, false, matId],
        [-hw, 0.0, false, MAT_TRIM],
    ];
    addSweptProfile(mb, {
        points: pts,
        section,
        closedPath: true,
        matId,
        planeNormal: [0, 0, 1],
    });

    // 12 处十二宫黄铜刻度凸起 + 4 个主方位轴承枢轴耳座
    for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2;
        const isCardinal = k % 3 === 0;
        const rx = Math.cos(ang) * radius;
        const ry = Math.sin(ang) * radius;
        addChamferedBox(mb, {
            cx: rx, cy: ry, cz: 0,
            sx: isCardinal ? tubeW * 2.1 : tubeW * 1.4,
            sy: isCardinal ? tubeW * 1.55 : tubeW * 0.85,
            sz: isCardinal ? tubeD * 1.38 : tubeD * 1.18,
            bevel: tubeW * 0.24,
            rz: ang,
            matId,
        });
        if (isCardinal) {
            addLathe(mb, {
                cx: Math.cos(ang) * (radius + tubeW * 0.72),
                cy: Math.sin(ang) * (radius + tubeW * 0.72),
                cz: 0,
                rz: ang - Math.PI * 0.5,
                segs: 12,
                matId,
                profile: [
                    [tubeD * 0.30, -0.04, true],
                    [tubeD * 0.36, 0.06, true],
                    [tubeD * 0.16, 0.18, true],
                ],
            });
        }
    }

    return mb.toBuffers();
}

/**
 * 构建精雕细笼哥特琉璃提灯 / 十二面晶核圣灯（替换粗陋六边双锥！）
 * 结构：上部花边铜华盖顶 -> 8 根弯曲金属护笼肋条 + 腰部镶铆环带 -> 内部 12 面切割宝石晶心 -> 底部垂坠铜铃坠饰
 */
export function buildOrnateLanternMesh(radius = 0.42, halfH = 1.4, suspensionLen = 0) {
    const mb = new MeshBuilder();
    const rCage = radius * 1.06;
    const hBody = halfH * 0.72;

    // 1. 顶部精雕花边铜华盖与优雅悬吊铜杆串珠（取代悬空孤立灯体！）
    addLathe(mb, {
        cx: 0, cy: hBody * 0.92, cz: 0,
        segs: 28,
        matId: MAT_METAL,
        profile: [
            [rCage * 1.08, -0.06, true, MAT_METAL],
            [rCage * 0.96, 0.08, false, MAT_METAL],
            [rCage * 0.56, halfH * 0.26, false, MAT_TRIM],
            [rCage * 0.28, halfH * 0.44, true, MAT_METAL],
            [rCage * 0.14, halfH * 0.56, false, MAT_METAL],
            [0.022, halfH * 0.66, true, MAT_METAL],
        ],
    });
    if (suspensionLen > 0.05) {
        const rodY0 = hBody * 0.92 + halfH * 0.64;
        const rodTop = rodY0 + suspensionLen;
        addLathe(mb, {
            cx: 0, cy: rodY0, cz: 0,
            segs: 12,
            matId: MAT_METAL,
            profile: [
                [0.045, 0.00, true, MAT_METAL],
                [0.022, 0.06, false, MAT_METAL],
                [0.018, suspensionLen * 0.45, false, MAT_METAL],
                [0.038, suspensionLen * 0.50, false, MAT_METAL],
                [0.018, suspensionLen * 0.55, false, MAT_METAL],
                [0.018, suspensionLen - 0.08, false, MAT_METAL],
                [0.065, suspensionLen, true, MAT_TRIM],
            ],
        });
        addChamferedBox(mb, { cx: 0, cy: rodTop + 0.02, cz: 0, sx: 0.16, sy: 0.06, sz: 0.16, bevel: 0.015, matId: MAT_METAL });
    }

    // 2. 内部 16 面五段多阶明亮式切割宝石晶核 (Crown / Girdle / Pavilion)
    const sides = 16;
    const coreTop = [0, hBody * 0.78, 0];
    const coreBot = [0, -hBody * 0.78, 0];
    const rRings = [
        [radius * 0.34, hBody * 0.54, 0.85],
        [radius * 0.64, hBody * 0.26, 0.64],
        [radius * 0.78, 0.0, 0.48],
        [radius * 0.60, -hBody * 0.28, 0.28],
        [radius * 0.30, -hBody * 0.56, 0.12],
    ];
    for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        const s0 = i / sides;
        const s1 = (i + 1) / sides;
        const ringPt = (r, y, a) => [Math.cos(a) * r, y, Math.sin(a) * r];
        const t0 = ringPt(rRings[0][0], rRings[0][1], a0);
        const t1 = ringPt(rRings[0][0], rRings[0][1], a1);
        mb.addFlatTri(t1, t0, coreTop, s1, 0.85, s0, 0.85, (s0 + s1) * 0.5, 1.0, MAT_CRYSTAL);
        for (let band = 0; band < rRings.length - 1; band++) {
            const [rU, yU, vU] = rRings[band];
            const [rL, yL, vL] = rRings[band + 1];
            const u0 = ringPt(rU, yU, a0), u1 = ringPt(rU, yU, a1);
            const l0 = ringPt(rL, yL, a0), l1 = ringPt(rL, yL, a1);
            mb.addFlatQuad(l1, l0, u0, u1, s1, vL, s0, vU, MAT_CRYSTAL);
        }
        const b0 = ringPt(rRings[4][0], rRings[4][1], a0);
        const b1 = ringPt(rRings[4][0], rRings[4][1], a1);
        mb.addFlatTri(b0, b1, coreBot, s0, 0.12, s1, 0.12, (s0 + s1) * 0.5, 0.0, MAT_CRYSTAL);
    }

    // 3. 外部 8 根顺滑 13 段样条铜笼护肋 + 双道腰箍镶环
    const ribSec = [
        [-0.020, 0.020], [0.020, 0.020], [0.020, -0.020], [-0.020, -0.020],
    ];
    for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const ribPts = [];
        for (let i = 0; i <= 12; i++) {
            const tt = i / 12;
            const phi = (0.5 - tt) * Math.PI * 0.86;
            const rEnv = rCage * (0.64 + 0.54 * Math.cos(phi * 0.92));
            const yEnv = hBody * 0.90 * Math.sin(phi);
            ribPts.push([ca * rEnv, yEnv, sa * rEnv]);
        }
        addSweptProfile(mb, { points: ribPts, section: ribSec, matId: MAT_METAL });
    }

    // 上下双道精细笼腰镶圈
    for (const [gScale, gY] of [[1.15, hBody * 0.14], [1.13, -hBody * 0.14]]) {
        const girdlePts = [];
        for (let i = 0; i < 32; i++) {
            const a = (i / 32) * Math.PI * 2;
            girdlePts.push([Math.cos(a) * rCage * gScale, gY, Math.sin(a) * rCage * gScale]);
        }
        addSweptProfile(mb, {
            points: girdlePts,
            section: [[-0.022, 0.032], [0.022, 0.032], [0.022, -0.032], [-0.022, -0.032]],
            closedPath: true,
            matId: MAT_METAL,
            planeNormal: [0, 1, 0],
        });
    }

    // 4. 底部车削莲座铜钵 + 长坠铜锥坠 (Plummet Finial)
    addLathe(mb, {
        cx: 0, cy: -hBody * 0.86, cz: 0,
        segs: 28,
        matId: MAT_METAL,
        profile: [
            [0.015, -halfH * 0.56, true, MAT_METAL],
            [rCage * 0.16, -halfH * 0.24, false, MAT_METAL],
            [rCage * 0.42, -0.08, false, MAT_TRIM],
            [rCage * 0.74, 0.04, true, MAT_METAL],
        ],
    });

    return mb.toBuffers();
}

/**
 * 构建紧贴玫瑰圆窗外缘的雕石封堵墙片，彻底消除圆形玫瑰窗四角与后殿侧壁间的背景空漏
 */
export function addRoseApertureSurround(mb, {
    cx = 0, cy = 5.5, cz = -14.2,
    innerRadius = 3.25,
    halfW = 4.2,
    halfBot = 3.5,
    halfTop = 4.0,
    thickness = 0.72,
    segs = 64,
    matId = MAT_STONE,
} = {}) {
    const zFront = cz + thickness * 0.5;
    const zBack = cz - thickness * 0.5;
    const evalOuter = (a) => {
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const tx = Math.abs(dx) > 1e-4 ? halfW / Math.abs(dx) : 1e6;
        const ty = dy > 1e-4 ? halfTop / dy : (dy < -1e-4 ? halfBot / (-dy) : 1e6);
        const t = Math.max(innerRadius + 0.05, Math.min(tx, ty));
        return [cx + dx * t, cy + dy * t];
    };
    for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const [ix0, iy0] = [cx + Math.cos(a0) * innerRadius, cy + Math.sin(a0) * innerRadius];
        const [ix1, iy1] = [cx + Math.cos(a1) * innerRadius, cy + Math.sin(a1) * innerRadius];
        const [ox0, oy0] = evalOuter(a0);
        const [ox1, oy1] = evalOuter(a1);
        mb.addFlatQuad(
            [ix0, iy0, zFront], [ox0, oy0, zFront], [ox1, oy1, zFront], [ix1, iy1, zFront],
            ix0 * 0.25, iy0 * 0.25, ox1 * 0.25, oy1 * 0.25, matId,
        );
        mb.addFlatQuad(
            [ix0, iy0, zBack], [ix1, iy1, zBack], [ox1, oy1, zBack], [ox0, oy0, zBack],
            ix0 * 0.25, iy0 * 0.25, ox1 * 0.25, oy1 * 0.25, matId,
        );
    }
}

/**
 * 构建折光晶体棱阁的尖顶折纸人字钢木桁架（无圆弧教堂拱，锐利几何折叠肋梁 + 可选斜天窗）
 */
export function addFacetedChevronTruss(mb, {
    span = 9.8,
    baseY = 1.05,
    springY = 6.2,
    apexY = 10.65,
    z = 0,
    ribWidth = 0.32,
    ribDepth = 0.40,
    matId = MAT_TRIM,
    matAccent = MAT_METAL,
} = {}) {
    const hx = span * 0.5;
    const hw = ribWidth * 0.5;
    const hd = ribDepth * 0.5;
    const hexSec = [
        [-hw, hd * 0.65, false, matId],
        [0, hd * 1.1, true, matAccent],
        [hw, hd * 0.65, false, matId],
        [hw, -hd * 0.65, false, matId],
        [0, -hd * 1.1, true, matAccent],
        [-hw, -hd * 0.65, false, matId],
    ];
    const subSec = [
        [-hw * 0.52, hd * 0.52, false, matId],
        [hw * 0.52, hd * 0.52, false, matId],
        [hw * 0.52, -hd * 0.52, false, matId],
        [-hw * 0.52, -hd * 0.52, false, matId],
    ];
    const webSec = [
        [-hw * 0.36, hd * 0.38, false, matAccent],
        [hw * 0.36, hd * 0.38, false, matAccent],
        [hw * 0.36, -hd * 0.38, false, matAccent],
        [-hw * 0.36, -hd * 0.38, false, matAccent],
    ];

    // 1. 外弦主折纸 V 形空间桁架 + 内弦平行双弦钢构桁架 (Double-Chord Parametric Spaceframe Truss)
    const outerPts = [
        [-hx, baseY + 0.1, z],
        [-hx * 0.88, springY, z],
        [-hx * 0.46, springY + (apexY - springY) * 0.58, z],
        [0, apexY, z],
        [hx * 0.46, springY + (apexY - springY) * 0.58, z],
        [hx * 0.88, springY, z],
        [hx, baseY + 0.1, z],
    ];
    addSweptProfile(mb, { points: outerPts, section: hexSec, matId, planeNormal: [0, 0, 1], capEnds: true });

    const innerPts = [
        [-hx * 0.84, springY - 0.18, z],
        [-hx * 0.44, springY + (apexY - springY) * 0.44, z],
        [0, apexY - 0.92, z],
        [hx * 0.44, springY + (apexY - springY) * 0.44, z],
        [hx * 0.84, springY - 0.18, z],
    ];
    addSweptProfile(mb, { points: innerPts, section: subSec, matId, planeNormal: [0, 0, 1], capEnds: true });

    // 2. 沃伦式交叉斜腹杆 + 六角精工钢结构节点扣板 (Warren Diagrid Web Struts & Gusset Node Caps)
    for (const sgn of [-1, 1]) {
        const o0 = [sgn * hx * 0.88, springY, z];
        const o1 = [sgn * hx * 0.46, springY + (apexY - springY) * 0.58, z];
        const o2 = [0, apexY, z];
        const i0 = [sgn * hx * 0.84, springY - 0.18, z];
        const i1 = [sgn * hx * 0.44, springY + (apexY - springY) * 0.44, z];
        const i2 = [0, apexY - 0.92, z];
        const om01 = [(o0[0] + o1[0]) * 0.5, (o0[1] + o1[1]) * 0.5, z];
        const om12 = [(o1[0] + o2[0]) * 0.5, (o1[1] + o2[1]) * 0.5, z];
        const im01 = [(i0[0] + i1[0]) * 0.5, (i0[1] + i1[1]) * 0.5, z];
        const im12 = [(i1[0] + i2[0]) * 0.5, (i1[1] + i2[1]) * 0.5, z];
        for (const pair of [
            [o0, im01], [im01, om01], [om01, i1], [i1, o1],
            [o1, im12], [im12, om12], [om12, i2],
        ]) {
            addSweptProfile(mb, { points: pair, section: webSec, matId: matAccent, planeNormal: [0, 0, 1], capEnds: true });
        }
        for (const [nx, ny] of [[o0[0], o0[1]], [o1[0], o1[1]], [i1[0], i1[1]]]) {
            addLathe(mb, {
                cx: nx, cy: ny, cz: z,
                rx: Math.PI * 0.5,
                segs: 6,
                matId: matAccent,
                profile: [
                    [0.24, -hd * 0.95, true, matId],
                    [0.26, 0.0, false, matAccent],
                    [0.24, hd * 0.95, true, matId],
                ],
            });
        }
    }
    // 3. 尖脊顶点悬挂八面棱晶节点吊饰
    addLathe(mb, {
        cx: 0, cy: apexY - 0.92, cz: z,
        segs: 6,
        matId: matAccent,
        profile: [
            [0.02, -0.44, true, matAccent],
            [0.16, -0.18, false, MAT_CRYSTAL],
            [0.24, 0.04, true, matAccent],
            [0.20, 0.24, true, matId],
        ],
    });
}

/**
 * 构建三阶神圣几何菱形折光水晶花窗曼陀罗（深阶菱形石框 + 同心双菱/八角铜框 + 16 向放射星芒棱筋 + 中央立体晶芯）
 */
export function addDiamondPrismWindow(mb, {
    cx = 0, cy = 5.4, cz = -14.1,
    rx = 3.1, ry = 4.1,
    thickness = 0.52,
    frameMat = MAT_TRIM,
    accentMat = MAT_METAL,
} = {}) {
    const pts = [
        [cx, cy + ry, cz],
        [cx + rx, cy, cz],
        [cx, cy - ry, cz],
        [cx - rx, cy, cz],
    ];
    const cenF = [cx, cy, cz + 0.03];
    const cenB = [cx, cy, cz - 0.03];
    for (let i = 0; i < 4; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % 4];
        mb.addFlatTri(cenF, b, a, 0.5, 0.5, 1, 0, 0, 1, MAT_GLASS);
        mb.addFlatTri(cenB, a, b, 0.5, 0.5, 0, 1, 1, 0, MAT_GLASS);
    }

    // 1. 双阶深槽菱形雕石主窗套
    const frameSec = [
        [-0.24, thickness * 0.56, false, frameMat],
        [0.0, thickness * 0.68, true, accentMat],
        [0.26, thickness * 0.46, false, frameMat],
        [0.26, -thickness * 0.46, false, frameMat],
        [0.0, -thickness * 0.68, true, accentMat],
        [-0.24, -thickness * 0.56, false, frameMat],
    ];
    addSweptProfile(mb, { points: pts, section: frameSec, closedPath: true, matId: frameMat, planeNormal: [0, 0, 1] });

    // 2. 三层同心嵌套菱形与八角形几何窗棂
    for (const [scale, wBar, matBar] of [[0.78, 0.065, frameMat], [0.54, 0.055, accentMat], [0.28, 0.042, frameMat]]) {
        const subPts = pts.map(([px, py, pz]) => [cx + (px - cx) * scale, cy + (py - cy) * scale, pz + 0.03]);
        addSweptProfile(mb, {
            points: subPts,
            section: [[-wBar, 0.13], [wBar, 0.13], [wBar, -0.13], [-wBar, -0.13]],
            closedPath: true,
            matId: matBar,
            planeNormal: [0, 0, 1],
        });
    }
    // 嵌套旋转正交菱星（45° 内嵌矩形框）
    const rectPts = [
        [cx - rx * 0.44, cy - ry * 0.44, cz + 0.04],
        [cx + rx * 0.44, cy - ry * 0.44, cz + 0.04],
        [cx + rx * 0.44, cy + ry * 0.44, cz + 0.04],
        [cx - rx * 0.44, cy + ry * 0.44, cz + 0.04],
    ];
    addSweptProfile(mb, {
        points: rectPts,
        section: [[-0.045, 0.11], [0.045, 0.11], [0.045, -0.11], [-0.045, -0.11]],
        closedPath: true,
        matId: frameMat,
        planeNormal: [0, 0, 1],
    });

    // 3. 16 向放射星芒折光棱筋 + 中央八面体立体晶核花心
    const strutSec = [[-0.034, 0.10], [0.034, 0.10], [0.034, -0.10], [-0.034, -0.10]];
    const rays = rx >= 2.0 ? 16 : 8;
    for (let k = 0; k < rays; k++) {
        const ang = (k / rays) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const sDenom = Math.max(1e-3, Math.abs(ca) / rx + Math.abs(sa) / ry);
        const edgeDist = 1 / sDenom;
        const startR = k % 2 === 0 ? 0.24 : edgeDist * 0.46;
        addSweptProfile(mb, {
            points: [
                [cx + ca * startR, cy + sa * startR, cz + 0.03],
                [cx + ca * edgeDist, cy + sa * edgeDist, cz + 0.03],
            ],
            section: strutSec,
            matId: k % 2 === 0 ? frameMat : accentMat,
            planeNormal: [0, 0, 1],
            capEnds: true,
        });
    }
    addLathe(mb, {
        cx, cy, cz: cz + 0.06,
        rx: Math.PI * 0.5,
        segs: 8,
        matId: frameMat,
        profile: [
            [0.02, 0.22, true, accentMat],
            [Math.min(rx, ry) * 0.11, 0.12, false, MAT_CRYSTAL],
            [Math.min(rx, ry) * 0.16, 0.00, true, frameMat],
            [Math.min(rx, ry) * 0.12, -0.10, true, frameMat],
        ],
    });
}

/**
 * 构建京都禅寺级「圆悟 / Marumado」深槽组子花格月窗（三阶雕木套筒 + 同心放射组子细格 + 实体 3D 剪影翠竹枝叶！）
 */
export function addCircularMoonAperture(mb, {
    cx = 0, cy = 4.8, cz = -14.1,
    radius = 2.05,
    thickness = 0.52,
    segs = 56,
} = {}) {
    // 1. 圆形温润和纸透光屏（双向）
    for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const p0 = [cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius, cz - 0.06];
        const p1 = [cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius, cz - 0.06];
        const cF = [cx, cy, cz - 0.04];
        const cB = [cx, cy, cz - 0.08];
        mb.addFlatTri(cF, p0, p1, 0.5, 0.5, 0.5 + 0.5 * Math.cos(a0), 0.5 + 0.5 * Math.sin(a0), 0.5 + 0.5 * Math.cos(a1), 0.5 + 0.5 * Math.sin(a1), MAT_GLASS);
        mb.addFlatTri(cB, p1, p0, 0.5, 0.5, 0.5 + 0.5 * Math.cos(a1), 0.5 + 0.5 * Math.sin(a1), 0.5 + 0.5 * Math.cos(a0), 0.5 + 0.5 * Math.sin(a0), MAT_GLASS);
    }
    // 2. 三阶斜切深槽木石圆窗套筒 (Deep Splayed Stepped Circular Embrasure Drum)
    addLathe(mb, {
        cx, cy, cz: cz + 0.10,
        rx: Math.PI * 0.5,
        segs,
        matId: MAT_TRIM,
        profile: [
            [radius * 0.99, -thickness * 0.45, true, MAT_TRIM],
            [radius * 1.03, -0.04, true, MAT_STONE],
            [radius * 1.09, 0.14, true, MAT_TRIM],
            [radius * 1.15, 0.24, true, MAT_TRIM],
            [radius * 1.15, -thickness * 0.48, true, MAT_STONE],
        ],
    });
    // 3. 精致日式组子细木格（内圆环 + 纤细正交双层组子格 + 12 向外环放射花棂）
    const innerRingPts = [];
    for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        innerRingPts.push([cx + Math.cos(a) * (radius * 0.70), cy + Math.sin(a) * (radius * 0.70), cz + 0.04]);
    }
    addSweptProfile(mb, {
        points: innerRingPts,
        section: [[-0.022, 0.062], [0.022, 0.062], [0.020, -0.062], [-0.020, -0.062]],
        closedPath: true,
        matId: MAT_TRIM,
        planeNormal: [0, 0, 1],
    });
    for (const frac of [-0.66, -0.33, 0.0, 0.33, 0.66]) {
        const off = frac * radius;
        const halfLen = Math.sqrt(Math.max(0.05, radius * radius - off * off));
        const isMain = Math.abs(frac) < 0.05;
        const barW = isMain ? 0.046 : 0.026;
        addChamferedBox(mb, { cx, cy: cy + off, cz: cz + 0.02, sx: halfLen * 2, sy: barW, sz: 0.09, bevel: 0.006, matId: MAT_TRIM });
        addChamferedBox(mb, { cx: cx + off, cy, cz: cz + 0.02, sx: barW, sy: halfLen * 2, sz: 0.09, bevel: 0.006, matId: MAT_TRIM });
    }
    for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + Math.PI / 12;
        addSweptProfile(mb, {
            points: [
                [cx + Math.cos(a) * radius * 0.70, cy + Math.sin(a) * radius * 0.70, cz + 0.04],
                [cx + Math.cos(a) * radius * 0.99, cy + Math.sin(a) * radius * 0.99, cz + 0.04],
            ],
            section: [[-0.018, 0.05], [0.018, 0.05], [0.016, -0.05], [-0.016, -0.05]],
            matId: MAT_TRIM,
            planeNormal: [0, 0, 1],
            capEnds: true,
        });
    }
    // 4. 窗前实体 3D 雅致摇曳修竹枝叶剪影（三竿带竹节曲竹 + 8 簇舒展竹叶，赋予月窗浓郁禅意立体画境！）
    const bambooSpecs = [
        { xOff: -radius * 0.56, lean: 0.16, hFrac: 1.56, r: 0.032 },
        { xOff: -radius * 0.30, lean: 0.24, hFrac: 1.32, r: 0.026 },
        { xOff: -radius * 0.72, lean: 0.10, hFrac: 1.08, r: 0.024 },
    ];
    for (const bm of bambooSpecs) {
        const yBot = cy - Math.sqrt(Math.max(0.05, radius * radius - bm.xOff * bm.xOff)) + 0.06;
        const pts = [];
        for (let s = 0; s <= 6; s++) {
            const tt = s / 6;
            const bx = cx + bm.xOff + Math.pow(tt, 1.35) * bm.lean * radius;
            const by = yBot + tt * bm.hFrac * radius * 0.88;
            if (Math.hypot(bx - cx, by - cy) <= radius * 0.96) {
                pts.push([bx, by, cz + 0.14]);
            }
        }
        if (pts.length >= 2) {
            addSweptProfile(mb, {
                points: pts,
                section: [[-bm.r, bm.r], [bm.r, bm.r], [bm.r, -bm.r], [-bm.r, -bm.r]],
                matId: MAT_STONE,
                planeNormal: [0, 0, 1],
                capEnds: true,
            });
            // 竹节小环 + 舒展竹叶簇
            for (let ni = 1; ni < pts.length; ni++) {
                const [nx, ny, nz] = pts[ni];
                addChamferedBox(mb, { cx: nx, cy: ny, cz: nz, sx: bm.r * 3.1, sy: 0.024, sz: bm.r * 2.8, bevel: 0.005, matId: MAT_TRIM });
                if (ni >= 2) {
                    for (const [lAng, lLen] of [[0.38, 0.42], [-0.28, 0.36], [0.76, 0.30]]) {
                        const lxEnd = nx + Math.cos(lAng) * lLen;
                        const lyEnd = ny + Math.sin(lAng) * lLen;
                        if (Math.hypot(lxEnd - cx, lyEnd - cy) <= radius * 0.94) {
                            addSweptProfile(mb, {
                                points: [
                                    [nx, ny, nz + 0.02],
                                    [(nx + lxEnd) * 0.5, (ny + lyEnd) * 0.5 + 0.04, nz + 0.03],
                                    [lxEnd, lyEnd, nz + 0.02],
                                ],
                                section: [[-0.022, 0.012], [0.022, 0.012], [0.016, -0.012], [-0.016, -0.012]],
                                matId: MAT_STONE,
                                planeNormal: [0, 0, 1],
                                capEnds: true,
                            });
                        }
                    }
                }
            }
        }
    }
}

/**
 * 构建威尼斯总督宫级反曲尖瓣石雕连拱（多阶石线脚反曲尖拱 + 镂空四叶石雕拱肩圆花 + 拱腹三叶石齿 + 衔接柱头竖向雕石支撑！）
 */
export function addVenetianOgeeArchBay(mb, {
    span = 9.6,
    springY = 5.9,
    apexY = 9.75,
    z = 0,
    ribWidth = 0.34,
    ribDepth = 0.42,
    matId = MAT_TRIM,
    accentMat = MAT_METAL,
} = {}) {
    const hx = span * 0.5;
    const rise = apexY - springY;
    const steps = 28;
    const ogeeCurve = (t) => {
        const x = hx * (1 - t);
        const y = t < 0.55
            ? springY + rise * 0.62 * Math.sin((t / 0.55) * Math.PI * 0.5)
            : springY + rise * (0.62 + 0.38 * Math.pow((t - 0.55) / 0.45, 0.72));
        return [x, y];
    };
    const pts = [];
    for (let i = 0; i <= steps; i++) {
        const [x, y] = ogeeCurve(i / steps);
        pts.push([-x, y, z]);
    }
    for (let i = steps - 1; i >= 0; i--) {
        const [x, y] = ogeeCurve(i / steps);
        pts.push([x, y, z]);
    }
    const hw = ribWidth * 0.5;
    const hd = ribDepth * 0.5;
    addSweptProfile(mb, {
        points: pts,
        section: [
            [-hw * 1.05, hd, true, matId],
            [0, hd * 1.18, true, MAT_STONE],
            [hw * 1.05, hd, true, matId],
            [hw * 0.86, 0, false, MAT_STONE],
            [hw * 1.05, -hd, true, matId],
            [0, -hd * 1.18, true, MAT_STONE],
            [-hw * 1.05, -hd, true, matId],
            [-hw * 0.86, 0, false, MAT_STONE],
        ],
        matId,
        planeNormal: [0, 0, 1],
        capEnds: true,
    });
    // 顶部横贯雕石额枋压梁（物理衔接主拱尖顶与两侧四叶拱肩窗，彻底杜绝浮空圆环！）
    const beamY = apexY + 0.14;
    addChamferedBox(mb, { cx: 0, cy: beamY, cz: z, sx: span + 0.6, sy: 0.28, sz: ribDepth * 0.92, bevel: 0.03, matId, matBevelId: MAT_STONE });
    // 两翼总督宫雕石四叶圆花窗眼（MAT_TRIM 实体雕石 + 内扣四瓣叶尖 + 实体支撑石柱上下咬合拱背与额枋！）
    for (const side of [-1, 1]) {
        const medX = side * hx * 0.66;
        const medY = springY + rise * 0.72;
        const medR = Math.min(0.56, rise * 0.155);
        // 实体石雕外圈 + 真四叶内扣轮廓
        const rPts = [];
        for (let k = 0; k < 28; k++) {
            const a = (k / 28) * Math.PI * 2;
            const foil = 1.0 - 0.13 * Math.pow(Math.abs(Math.sin(a * 2.0)), 3.0);
            rPts.push([medX + Math.cos(a) * medR * foil, medY + Math.sin(a) * medR * foil, z]);
        }
        addSweptProfile(mb, {
            points: rPts,
            section: [[-0.068, 0.14], [0.068, 0.14], [0.056, -0.14], [-0.056, -0.14]],
            closedPath: true,
            matId,
            planeNormal: [0, 0, 1],
        });
        // 竖向雕石联系小柱将圆花窗眼牢牢锚固于下方拱背与上方额枋之间
        const [, archYAtMed] = ogeeCurve(0.34);
        addChamferedBox(mb, { cx: medX, cy: (archYAtMed + (medY - medR)) * 0.5, cz: z, sx: 0.12, sy: Math.max(0.20, (medY - medR) - archYAtMed + 0.12), sz: 0.24, bevel: 0.018, matId: MAT_STONE, matBevelId: matId });
        addChamferedBox(mb, { cx: medX, cy: ((medY + medR) + beamY) * 0.5, cz: z, sx: 0.12, sy: Math.max(0.18, beamY - (medY + medR) + 0.10), sz: 0.24, bevel: 0.018, matId: MAT_STONE, matBevelId: matId });
        // 拱翼外端小细柱支顶额枋
        const outerX = side * hx * 0.92;
        addChamferedBox(mb, { cx: outerX, cy: (springY + beamY) * 0.5, cz: z, sx: 0.18, sy: beamY - springY, sz: 0.28, bevel: 0.022, matId: MAT_STONE, matBevelId: matId });
        // 拱腹内侧 6 枚威尼斯尖瓣小石齿饰
        for (let c = 1; c <= 5; c++) {
            const ct = 0.14 + (c / 6) * 0.68;
            const [cxA, cyA] = ogeeCurve(ct);
            addChamferedBox(mb, {
                cx: side * cxA * 0.96, cy: cyA - 0.16, cz: z,
                sx: 0.16, sy: 0.10, sz: 0.18, bevel: 0.016, rz: side * 0.38, matId, matBevelId: MAT_STONE,
            });
        }
    }
    // 拱顶精雕哥特焰尖花冠顶饰 (Carved Ogee Crest Finial)
    addLathe(mb, {
        cx: 0, cy: apexY - 0.10, cz: z,
        segs: 16,
        matId,
        profile: [
            [0.02, -0.32, true, accentMat],
            [0.12, -0.16, false, matId],
            [0.24, 0.06, false, matId],
            [0.14, 0.34, false, matId],
            [0.18, 0.44, false, accentMat],
            [0.02, 0.62, true, accentMat],
        ],
    });
}

/**
 * 构建植物温室维多利亚古典凹槽大花盆 + 真实羽状复叶棕榈蕨类叶簇 (Sculpted Pinnate Botanical Palm Fronds, |x| >= 3.35)
 */
export function addBotanicalPalmFrondCluster(mb, {
    x = -4.35,
    baseY = 0.62,
    z = -7.0,
    scale = 1.0,
    inwardSign = 1,
} = {}) {
    // 1. 八角阶梯石座 + 16 槽古典维多利亚花盆大尊 (Fluted Classical Garden Urn)
    addLathe(mb, {
        cx: x, cy: baseY, cz: z,
        segs: 8,
        matId: MAT_STONE,
        profile: [
            [0.48 * scale, 0.0, true, MAT_STONE],
            [0.44 * scale, 0.10 * scale, true, MAT_TRIM],
            [0.34 * scale, 0.18 * scale, true, MAT_TRIM],
        ],
    });
    addLathe(mb, {
        cx: x, cy: baseY + 0.18 * scale, cz: z,
        segs: 32,
        flutes: 16,
        fluteAmp: 0.045,
        matId: MAT_TRIM,
        profile: [
            [0.22 * scale, 0.00, true, MAT_TRIM],
            [0.18 * scale, 0.12 * scale, false, MAT_STONE],
            [0.42 * scale, 0.30 * scale, false, MAT_TRIM],
            [0.54 * scale, 0.48 * scale, true, MAT_TRIM],
            [0.58 * scale, 0.54 * scale, true, MAT_METAL],
            [0.46 * scale, 0.56 * scale, true, MAT_STONE],
            [0.24 * scale, 0.52 * scale, true, MAT_STONE],
        ],
    });
    // 2. 两层放射弧展棕榈主茎 + 每条茎两侧成对斜出细长羽状小叶 (True Pinnate Palm Leaflets!)
    const tiers = [
        { count: 5, reach: 0.72 * scale, height: 2.38 * scale, stemMat: MAT_METAL, leafMat: MAT_TRIM },
        { count: 6, reach: 0.90 * scale, height: 1.62 * scale, stemMat: MAT_TRIM, leafMat: MAT_STONE },
    ];
    for (let tIdx = 0; tIdx < tiers.length; tIdx++) {
        const tier = tiers[tIdx];
        const stemSec = [[-0.022 * scale, 0.022 * scale], [0.022 * scale, 0.022 * scale], [0.018 * scale, -0.022 * scale], [-0.018 * scale, -0.022 * scale]];
        for (let k = 0; k < tier.count; k++) {
            const azimuth = (k / tier.count) * Math.PI * 2 + tIdx * 0.52;
            const dirX = Math.cos(azimuth) * 0.54 + inwardSign * 0.28;
            const dirZ = Math.sin(azimuth) * 0.90;
            const dirLen = Math.hypot(dirX, dirZ) || 1;
            const perpX = -dirZ / dirLen;
            const perpZ = dirX / dirLen;
            const pts = [];
            for (let i = 0; i <= 8; i++) {
                const tt = i / 8;
                const spread = Math.pow(tt, 1.32) * tier.reach;
                const arcY = Math.sin(tt * Math.PI * 0.62) * (tier.height - 0.36 * scale) - tt * tt * tt * 0.28 * scale;
                pts.push([x + dirX * spread, baseY + 0.64 * scale + arcY, z + dirZ * spread]);
            }
            addSweptProfile(mb, { points: pts, section: stemSec, matId: tier.stemMat, capEnds: true });
            // 沿主茎生长 5 对羽状小叶片 (Pinnate Leaflets fanning out symmetrically)
            for (let i = 2; i <= 6; i++) {
                const [sx, sy, sz] = pts[i];
                const taper = Math.sin(((i - 1) / 6.5) * Math.PI);
                const lLen = (0.28 + 0.14 * taper) * scale;
                for (const lSign of [-1, 1]) {
                    const lxMid = sx + (perpX * lSign * 0.58 + (dirX / dirLen) * 0.42) * lLen * 0.55;
                    const lzMid = sz + (perpZ * lSign * 0.58 + (dirZ / dirLen) * 0.42) * lLen * 0.55;
                    const lxTip = sx + (perpX * lSign * 0.72 + (dirX / dirLen) * 0.52) * lLen;
                    const lzTip = sz + (perpZ * lSign * 0.72 + (dirZ / dirLen) * 0.52) * lLen;
                    // 安全守卫：不侵入中央阅读视廊 |x| < 3.1
                    if (Math.abs(lxTip) < 3.12) continue;
                    addSweptProfile(mb, {
                        points: [
                            [sx, sy, sz],
                            [lxMid, sy + 0.06 * scale, lzMid],
                            [lxTip, sy - 0.08 * scale, lzTip],
                        ],
                        section: [[-0.026 * scale, 0.008 * scale], [0.026 * scale, 0.008 * scale], [0.020 * scale, -0.008 * scale], [-0.020 * scale, -0.008 * scale]],
                        matId: tier.leafMat,
                        capEnds: true,
                    });
                }
            }
        }
    }
}

/**
 * 构建观象台双叉赤道仪望远镜底座（八角台座 + 黄铜极轴叉臂 + 渐缩黄铜折射镜筒与玻璃物镜）
 */
export function addTelescopePedestal(mb, { x = -4.25, baseY = 0.14, z = -6.2, aimInwardSign = 1 } = {}) {
    // 1. 八角阶梯大理石台基 + 16 槽古典石墩 + 赤道仪极轴托座
    addLathe(mb, {
        cx: x, cy: baseY, cz: z,
        segs: 8,
        matId: MAT_STONE,
        profile: [
            [0.54, 0.0, true, MAT_STONE],
            [0.48, 0.14, true, MAT_TRIM],
            [0.40, 0.24, true, MAT_TRIM],
        ],
    });
    addLathe(mb, {
        cx: x, cy: baseY + 0.24, cz: z,
        segs: 32,
        flutes: 16,
        fluteAmp: 0.04,
        matId: MAT_STONE,
        profile: [
            [0.34, 0.0, true, MAT_STONE],
            [0.30, 0.72, false, MAT_STONE],
            [0.38, 0.84, true, MAT_TRIM],
            [0.24, 0.94, true, MAT_METAL],
            [0.14, 1.06, true, MAT_METAL],
        ],
    });
    // 2. 黄铜赤纬刻度圆盘 (Declination Setting Circle) + 平衡重锤杆与车削铜重锤
    const decPts = [];
    for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        decPts.push([x + Math.cos(a) * 0.24, baseY + 1.32 + Math.sin(a) * 0.24, z - 0.04]);
    }
    addSweptProfile(mb, {
        points: decPts,
        section: [[-0.018, 0.022], [0.018, 0.022], [0.018, -0.022], [-0.018, -0.022]],
        closedPath: true,
        matId: MAT_METAL,
        planeNormal: [0, 0, 1],
    });
    addLathe(mb, {
        cx: x - aimInwardSign * 0.28, cy: baseY + 1.18, cz: z + 0.06,
        rz: aimInwardSign * 1.15,
        segs: 16,
        matId: MAT_METAL,
        profile: [
            [0.024, -0.26, true, MAT_METAL],
            [0.024, 0.08, true, MAT_METAL],
            [0.105, 0.12, true, MAT_METAL],
            [0.115, 0.24, true, MAT_TRIM],
            [0.024, 0.28, true, MAT_METAL],
        ],
    });
    // 3. 多阶箍环渐缩黄铜折射主镜筒 + 目镜调焦旋钮 + 并联寻星镜 (Parallel Brass Finder Scope)
    const tx = x + aimInwardSign * 0.14;
    const ty = baseY + 1.52;
    const tz = z - 0.18;
    const trx = 0.72;
    const trz = aimInwardSign * -0.18;
    addLathe(mb, {
        cx: tx, cy: ty, cz: tz,
        rx: trx, rz: trz,
        segs: 24,
        matId: MAT_METAL,
        profile: [
            [0.036, -0.90, true, MAT_METAL],
            [0.056, -0.78, true, MAT_METAL],
            [0.072, -0.58, true, MAT_TRIM],
            [0.098, -0.20, false, MAT_METAL],
            [0.124, 0.12, true, MAT_METAL],
            [0.132, 0.18, true, MAT_TRIM],
            [0.128, 0.56, false, MAT_METAL],
            [0.154, 0.92, true, MAT_METAL],
            [0.162, 1.04, true, MAT_TRIM],
            [0.125, 1.06, true, MAT_GLASS],
        ],
    });
    // 并联精细寻星小望远镜
    addLathe(mb, {
        cx: tx + aimInwardSign * 0.04, cy: ty + 0.18, cz: tz + 0.08,
        rx: trx, rz: trz,
        segs: 14,
        matId: MAT_METAL,
        profile: [
            [0.022, -0.45, true, MAT_METAL],
            [0.032, 0.35, false, MAT_METAL],
            [0.042, 0.45, true, MAT_TRIM],
            [0.034, 0.47, true, MAT_GLASS],
        ],
    });
}

/**
 * 构建万神圆厅三足狮爪卷草青铜圣火鼎 (Classical Scrolled-Claw Tripod Brazier with Stretcher Rings & Gadrooned Basin)
 */
export function addPantheonTripodBrazier(mb, { x = -3.85, baseY = 0.24, z = -6.0 } = {}) {
    // 1. 双阶八角大理石底座
    addLathe(mb, {
        cx: x, cy: baseY, cz: z,
        segs: 8,
        matId: MAT_STONE,
        profile: [
            [0.50, 0.0, true, MAT_STONE],
            [0.44, 0.12, true, MAT_TRIM],
            [0.36, 0.22, true, MAT_TRIM],
            [0.32, 0.28, true, MAT_STONE],
        ],
    });
    // 2. 三条 S 形外撇青铜狮爪立腿 + 双道水平连接铜撑环
    const legSec = [[-0.030, 0.036], [0.030, 0.036], [0.026, -0.036], [-0.026, -0.036]];
    for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI * 2 + 0.35;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        addSweptProfile(mb, {
            points: [
                [x + ca * 0.33, baseY + 0.26, z + sa * 0.33],
                [x + ca * 0.27, baseY + 0.44, z + sa * 0.27],
                [x + ca * 0.17, baseY + 0.86, z + sa * 0.17],
                [x + ca * 0.24, baseY + 1.24, z + sa * 0.24],
                [x + ca * 0.34, baseY + 1.44, z + sa * 0.34],
            ],
            section: legSec,
            matId: MAT_METAL,
            capEnds: true,
        });
    }
    for (const [ryRing, rRing] of [[baseY + 0.62, 0.22], [baseY + 1.08, 0.21]]) {
        const ringPts = [];
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            ringPts.push([x + Math.cos(a) * rRing, ryRing, z + Math.sin(a) * rRing]);
        }
        addSweptProfile(mb, {
            points: ringPts,
            section: [[-0.020, 0.026], [0.020, 0.026], [0.020, -0.026], [-0.020, -0.026]],
            closedPath: true,
            matId: MAT_METAL,
            planeNormal: [0, 1, 0],
        });
    }
    // 3. 凹槽雕纹古典火盆 (Fluted Gadrooned Fire Basin) + 精巧层次火苗晶核
    addLathe(mb, {
        cx: x, cy: baseY + 1.34, cz: z,
        segs: 32,
        flutes: 16,
        fluteAmp: 0.04,
        matId: MAT_METAL,
        profile: [
            [0.08, -0.06, true, MAT_METAL],
            [0.24, 0.04, false, MAT_METAL],
            [0.40, 0.16, false, MAT_METAL],
            [0.48, 0.26, true, MAT_TRIM],
            [0.44, 0.30, true, MAT_METAL],
            [0.28, 0.28, true, MAT_TRIM],
            [0.14, 0.32, false, MAT_CRYSTAL],
            [0.09, 0.44, false, MAT_CRYSTAL],
            [0.015, 0.56, true, MAT_CRYSTAL],
        ],
    });
}

/**
 * 构建秘阁穹廊中央雕刻读经 lectern 讲坛（八角阶梯底座 + 凹槽雕柱 + 卷草托臂 + 真实弧面翻开羊皮纸手抄古卷）
 */
export function addLecternFolioStand(mb, { cx = 0, y = 0.22, cz = -11.4 } = {}) {
    addLathe(mb, {
        cx, cy: y, cz,
        segs: 8,
        matId: MAT_TRIM,
        profile: [
            [0.68, 0.0, true, MAT_STONE],
            [0.58, 0.12, true, MAT_TRIM],
            [0.44, 0.22, true, MAT_TRIM],
        ],
    });
    addLathe(mb, {
        cx, cy: y + 0.22, cz,
        segs: 24,
        flutes: 12,
        fluteAmp: 0.04,
        matId: MAT_TRIM,
        profile: [
            [0.26, 0.0, true, MAT_TRIM],
            [0.18, 0.14, false, MAT_TRIM],
            [0.24, 0.36, false, MAT_METAL],
            [0.15, 0.58, false, MAT_TRIM],
            [0.17, 0.80, true, MAT_TRIM],
            [0.36, 0.92, true, MAT_METAL],
        ],
    });
    // 斜木书托板与底部挡书铜条
    addChamferedBox(mb, { cx, cy: y + 1.18, cz, sx: 1.24, sy: 0.06, sz: 0.84, bevel: 0.015, rx: 0.38, matId: MAT_STONE, matBevelId: MAT_METAL });
    addChamferedBox(mb, { cx, cy: y + 1.04, cz: cz + 0.37, sx: 1.24, sy: 0.07, sz: 0.06, bevel: 0.012, rx: 0.38, matId: MAT_METAL });
    // 两侧真实拱曲的厚册手抄古卷翻开书页 (Curved Multi-Segment Open Illuminated Manuscript)
    for (const sgn of [-1, 1]) {
        const pagePts = [];
        for (let k = 0; k <= 6; k++) {
            const tt = k / 6;
            const px = cx + sgn * (0.04 + tt * 0.52);
            const arch = Math.sin(tt * Math.PI) * 0.09;
            pagePts.push([px, y + 1.24 + arch, cz]);
        }
        addSweptProfile(mb, {
            points: pagePts,
            section: [[-0.36, 0.036], [0.36, 0.036], [0.36, -0.024], [-0.36, -0.024]],
            matId: MAT_TRIM,
            planeNormal: [0, 0, 1],
            capEnds: true,
        });
    }
    // 书脊发光金纹书签带
    addChamferedBox(mb, { cx, cy: y + 1.24, cz: cz + 0.02, sx: 0.08, sy: 0.04, sz: 0.72, bevel: 0.008, rx: 0.38, matId: MAT_CRYSTAL });
}

/**
 * 构建京都禅寺六角飞檐青铜吊灯笼「钓灯笼 / Tsuridoro」（取代积木方块灯：飞翘六角曲檐伞盖 + 蕨手翘角 + 镂空六柱灯笼 + 莲瓣底托与风铃短册！）
 */
export function buildZenShojiWindChimeMesh(halfW = 0.25, height = 0.92, suspensionLen = 0.42) {
    const mb = new MeshBuilder();
    const r = halfW * 1.18;
    const yHalf = height * 0.44;
    // 1. 飞翘六角曲檐铜帽顶 (Curved Upturned Hexagonal Pagoda Roof) + 莲台宝珠顶 + 串珠悬吊铜杆
    addLathe(mb, {
        cx: 0, cy: yHalf - 0.04, cz: 0,
        segs: 6,
        matId: MAT_TRIM,
        profile: [
            [r * 1.58, 0.05, true, MAT_TRIM],
            [r * 1.38, 0.00, false, MAT_TRIM],
            [r * 0.88, 0.14, false, MAT_STONE],
            [r * 0.44, 0.26, true, MAT_TRIM],
            [r * 0.24, 0.32, false, MAT_METAL],
            [0.04, 0.38, true, MAT_METAL],
        ],
    });
    // 六角飞翘「蕨手 / Warabite」檐角小卷饰
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        addSweptProfile(mb, {
            points: [
                [Math.cos(a) * r * 1.34, yHalf - 0.02, Math.sin(a) * r * 1.34],
                [Math.cos(a) * r * 1.62, yHalf + 0.04, Math.sin(a) * r * 1.62],
                [Math.cos(a) * r * 1.54, yHalf + 0.11, Math.sin(a) * r * 1.54],
            ],
            section: [[-0.014, 0.016], [0.014, 0.016], [0.014, -0.016], [-0.014, -0.016]],
            matId: MAT_METAL,
            capEnds: true,
        });
    }
    if (suspensionLen > 0.05) {
        addLathe(mb, {
            cx: 0, cy: yHalf + 0.34, cz: 0,
            segs: 12,
            matId: MAT_METAL,
            profile: [
                [0.036, 0.0, true, MAT_METAL],
                [0.016, 0.06, false, MAT_METAL],
                [0.030, suspensionLen * 0.5, false, MAT_METAL],
                [0.016, suspensionLen - 0.04, false, MAT_METAL],
                [0.055, suspensionLen + 0.02, true, MAT_TRIM],
            ],
        });
    }
    // 2. 内部修长六角柔和发光和纸芯 + 外部六根角柱 + 上下六角镂空雕栏 + 中腰菱格木棂
    addLathe(mb, {
        cx: 0, cy: -yHalf * 0.78, cz: 0,
        segs: 6,
        matId: MAT_CRYSTAL,
        profile: [
            [r * 0.58, 0.00, true, MAT_CRYSTAL],
            [r * 0.64, yHalf * 1.52, true, MAT_CRYSTAL],
        ],
    });
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const aNext = ((k + 1) / 6) * Math.PI * 2;
        const x0 = Math.cos(a) * r * 0.88, z0 = Math.sin(a) * r * 0.88;
        const x1 = Math.cos(aNext) * r * 0.88, z1 = Math.sin(aNext) * r * 0.88;
        addChamferedBox(mb, { cx: x0, cy: 0, cz: z0, sx: 0.034, sy: yHalf * 1.72, sz: 0.034, bevel: 0.006, ry: -a, matId: MAT_TRIM });
        for (const yBar of [-yHalf * 0.68, -yHalf * 0.18, yHalf * 0.24, yHalf * 0.68]) {
            addSweptProfile(mb, {
                points: [[x0, yBar, z0], [x1, yBar, z1]],
                section: [[-0.014, 0.016], [0.014, 0.016], [0.014, -0.016], [-0.014, -0.016]],
                matId: MAT_TRIM,
                capEnds: true,
            });
        }
    }
    // 3. 底部车削六角莲瓣铜托盘 + 精致风铃钟与垂坠短册
    addLathe(mb, {
        cx: 0, cy: -yHalf * 0.88, cz: 0,
        segs: 6,
        matId: MAT_TRIM,
        profile: [
            [0.016, -0.22, true, MAT_METAL],
            [0.068, -0.10, false, MAT_METAL],
            [r * 0.62, -0.03, false, MAT_TRIM],
            [r * 1.18, 0.06, true, MAT_TRIM],
            [r * 0.96, 0.09, true, MAT_METAL],
        ],
    });
    addChamferedBox(mb, { cx: 0, cy: -yHalf - 0.30, cz: 0, sx: 0.068, sy: 0.26, sz: 0.014, bevel: 0.003, matId: MAT_METAL });
    return mb.toBuffers();
}

/**
 * 构建折光晶体棱阁的多轴精工八面棱晶吊仪 (Multi-Axis Geometric Crystal Astrolabe Pendulum)
 */
export function buildFacetedCrystalPrismMesh(radius = 0.36, halfH = 1.05, suspensionLen = 0.42) {
    const mb = new MeshBuilder();
    // 1. 内部 12 面多阶明亮切割发光晶核
    const sides = 12;
    const top = [0, halfH * 0.72, 0];
    const bot = [0, -halfH * 0.76, 0];
    const rings = [
        [radius * 0.44, halfH * 0.38],
        [radius * 0.72, halfH * 0.04],
        [radius * 0.48, -halfH * 0.34],
    ];
    for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        const pt = (r, y, a) => [Math.cos(a) * r, y, Math.sin(a) * r];
        mb.addFlatTri(pt(rings[0][0], rings[0][1], a1), pt(rings[0][0], rings[0][1], a0), top, 1, 0.7, 0, 0.7, 0.5, 1, MAT_CRYSTAL);
        mb.addFlatQuad(pt(rings[1][0], rings[1][1], a1), pt(rings[1][0], rings[1][1], a0), pt(rings[0][0], rings[0][1], a0), pt(rings[0][0], rings[0][1], a1), 1, 0.5, 0, 0.7, MAT_CRYSTAL);
        mb.addFlatQuad(pt(rings[2][0], rings[2][1], a1), pt(rings[2][0], rings[2][1], a0), pt(rings[1][0], rings[1][1], a0), pt(rings[1][0], rings[1][1], a1), 1, 0.3, 0, 0.5, MAT_CRYSTAL);
        mb.addFlatTri(pt(rings[2][0], rings[2][1], a0), pt(rings[2][0], rings[2][1], a1), bot, 0, 0.3, 1, 0.3, 0.5, 0, MAT_CRYSTAL);
    }
    // 2. 双层交错倾斜八角棱框金属护笼 (Nested Octahedral Geometric Frame)
    const cageSec = [[-0.022, 0.032], [0.022, 0.032], [0.022, -0.032], [-0.022, -0.032]];
    for (const [tiltZ, scaleR] of [[0.42, 1.18], [-0.42, 1.04]]) {
        const hoopPts = [];
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const px = Math.cos(a) * radius * scaleR;
            const py = Math.sin(a) * halfH * 0.74;
            hoopPts.push([px * Math.cos(tiltZ) - py * Math.sin(tiltZ) * 0.25, py, Math.sin(a) * radius * 0.56 * (tiltZ > 0 ? 1 : -1)]);
        }
        addSweptProfile(mb, { points: hoopPts, section: cageSec, closedPath: true, matId: MAT_METAL });
    }
    // 3. 上下棱锥金属端帽与悬杆
    addLathe(mb, {
        cx: 0, cy: halfH * 0.70, cz: 0,
        segs: 6,
        matId: MAT_METAL,
        profile: [
            [radius * 0.32, -0.04, true, MAT_METAL],
            [radius * 0.14, 0.14, false, MAT_TRIM],
            [0.018, 0.18 + Math.max(0.1, suspensionLen), true, MAT_METAL],
        ],
    });
    addLathe(mb, {
        cx: 0, cy: -halfH * 0.74, cz: 0,
        segs: 6,
        matId: MAT_METAL,
        profile: [
            [0.014, -0.26, true, MAT_METAL],
            [radius * 0.18, -0.08, false, MAT_METAL],
            [radius * 0.32, 0.06, true, MAT_TRIM],
        ],
    });
    return mb.toBuffers();
}

/**
 * 构建威尼斯圣马可广场级锻铁六角运河街灯 (Ornate Venetian Wrought-Iron Canal Street Lantern — 取代粗陋大白锥！)
 */
export function buildVenetianHexLanternMesh(radius = 0.28, height = 0.88) {
    const mb = new MeshBuilder();
    const hBody = height * 0.52;
    // 1. 下部四向优雅 S 弯卷锻铁托架 (4 Wrought-Iron Scroll Cradle Brackets) + 花边托座
    addLathe(mb, {
        cx: 0, cy: -0.18, cz: 0,
        segs: 12,
        matId: MAT_METAL,
        profile: [
            [0.016, -0.14, true, MAT_METAL],
            [radius * 0.34, 0.00, true, MAT_METAL],
            [radius * 0.56, 0.12, true, MAT_TRIM],
            [radius * 0.68, 0.20, true, MAT_METAL],
        ],
    });
    const scrollSec = [[-0.014, 0.016], [0.014, 0.016], [0.014, -0.016], [-0.014, -0.016]];
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        addSweptProfile(mb, {
            points: [
                [ca * radius * 0.28, -0.24, sa * radius * 0.28],
                [ca * radius * 0.74, -0.10, sa * radius * 0.74],
                [ca * radius * 0.62, 0.04, sa * radius * 0.62],
            ],
            section: scrollSec,
            matId: MAT_METAL,
            capEnds: true,
        });
    }
    // 2. 内部精致纤细暖光灯芯柱（非粗胖大白锥）+ 外部六根优雅斜展锻铁棱骨 + 中腰饰带 + 上檐雕花冠圈
    addLathe(mb, {
        cx: 0, cy: 0.04, cz: 0,
        segs: 12,
        matId: MAT_CRYSTAL,
        profile: [
            [radius * 0.22, 0.00, true, MAT_METAL],
            [radius * 0.42, hBody * 0.22, false, MAT_CRYSTAL],
            [radius * 0.46, hBody * 0.68, false, MAT_CRYSTAL],
            [radius * 0.24, hBody * 0.90, true, MAT_METAL],
        ],
    });
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const aNext = ((k + 1) / 6) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        addSweptProfile(mb, {
            points: [
                [ca * radius * 0.56, 0.02, sa * radius * 0.56],
                [ca * radius * 0.88, hBody, sa * radius * 0.88],
            ],
            section: [[-0.016, 0.018], [0.016, 0.018], [0.016, -0.018], [-0.016, -0.018]],
            matId: MAT_METAL,
            capEnds: true,
        });
        // 六面中腰细横梁 + 顶檐角翘尖饰
        for (const [rFrac, yFrac] of [[0.58, 0.05], [0.74, 0.52], [0.90, 0.98]]) {
            addSweptProfile(mb, {
                points: [
                    [ca * radius * rFrac, hBody * yFrac, sa * radius * rFrac],
                    [Math.cos(aNext) * radius * rFrac, hBody * yFrac, Math.sin(aNext) * radius * rFrac],
                ],
                section: [[-0.012, 0.014], [0.012, 0.014], [0.012, -0.014], [-0.012, -0.014]],
                matId: MAT_METAL,
                capEnds: true,
            });
        }
        addLathe(mb, {
            cx: ca * radius * 0.96, cy: hBody + 0.01, cz: sa * radius * 0.96,
            segs: 6,
            matId: MAT_METAL,
            profile: [
                [0.024, 0.0, true, MAT_METAL],
                [0.008, 0.09, true, MAT_METAL],
            ],
        });
    }
    // 3. 优雅反曲威尼斯钟形穹顶冠帽 + 镂空小气窗 + 针尖顶饰
    addLathe(mb, {
        cx: 0, cy: hBody, cz: 0,
        segs: 6,
        matId: MAT_METAL,
        profile: [
            [radius * 1.06, 0.00, true, MAT_METAL],
            [radius * 0.84, 0.08, false, MAT_TRIM],
            [radius * 0.52, 0.16, false, MAT_METAL],
            [radius * 0.30, 0.26, true, MAT_METAL],
            [radius * 0.34, 0.34, true, MAT_TRIM],
            [radius * 0.14, 0.42, false, MAT_METAL],
            [0.014, 0.58, true, MAT_METAL],
        ],
    });
    return mb.toBuffers();
}

/**
 * 构建曦光植物晶庭三环交错球形露珠生态玻璃仪 (Botanical Armillary Terrarium Orb)
 */
export function buildBotanicalDewOrbMesh(radius = 0.34, suspensionLen = 0.45) {
    const mb = new MeshBuilder();
    const ring = buildOrnateGimbalRing({ radius, width: 0.026, thick: 0.042, segments: 48, matId: MAT_METAL });
    const appendRot = (rx, rz) => {
        const base = mb.positions.length / 3;
        const cx = Math.cos(rx), sx = Math.sin(rx);
        const cz = Math.cos(rz), sz = Math.sin(rz);
        for (let i = 0; i < ring.vertexCount; i++) {
            const px = ring.positions[i * 3], py = ring.positions[i * 3 + 1], pz = ring.positions[i * 3 + 2];
            const nx = ring.normals[i * 3], ny = ring.normals[i * 3 + 1], nz = ring.normals[i * 3 + 2];
            const y1 = py * cx - pz * sx, z1 = py * sx + pz * cx;
            const ny1 = ny * cx - nz * sx, nz1 = ny * sx + nz * cx;
            mb.addVertex(
                px * cz - y1 * sz, px * sz + y1 * cz, z1,
                nx * cz - ny1 * sz, nx * sz + ny1 * cz, nz1,
                ring.uvs[i * 2], ring.uvs[i * 2 + 1], ring.matIds[i],
            );
        }
        for (let i = 0; i < ring.indices.length; i++) mb.indices.push(base + ring.indices[i]);
    };
    appendRot(0, 0);
    appendRot(Math.PI * 0.5, 0.45);
    appendRot(0.35, Math.PI * 0.5);
    // 中心垂泪晶核
    addLathe(mb, {
        cx: 0, cy: -radius * 0.48, cz: 0,
        segs: 12,
        matId: MAT_CRYSTAL,
        profile: [
            [0.015, 0.0, true, MAT_CRYSTAL],
            [radius * 0.44, radius * 0.32, false, MAT_CRYSTAL],
            [radius * 0.28, radius * 0.72, false, MAT_CRYSTAL],
            [0.02, radius * 0.98, true, MAT_CRYSTAL],
        ],
    });
    if (suspensionLen > 0.05) {
        addLathe(mb, {
            cx: 0, cy: radius + 0.02, cz: 0,
            segs: 10,
            matId: MAT_METAL,
            profile: [
                [0.032, 0.0, true, MAT_METAL],
                [0.016, suspensionLen, true, MAT_METAL],
            ],
        });
    }
    return mb.toBuffers();
}

/**
 * 构建亚琛/希尔德斯海姆级中世纪大教堂镂空十二角塔冠轮形吊灯 (Pierced 12-Turret Gothic Corona Lucis Chandelier)
 * 结构：上下双道精雕镂空黄铜轮环 + 12 座微型哥特尖塔圣龛堡垛 + 12 联环周尖拱连廊 + 12 支纤细蜡烛与温润烛焰 + 6 向辐射吊链与晶核垂坠
 */
export function buildGothicCoronaChandelierMesh(radius = 0.56, suspensionLen = 0.85) {
    const mb = new MeshBuilder();
    // 1. 上下双道纤细阶梯线脚黄铜轮环 + 内层同心四叶花环
    for (const [rRing, yRing, hBand, wBand] of [
        [radius, -0.07, 0.036, 0.026],
        [radius, 0.10, 0.034, 0.024],
        [radius * 0.54, 0.24, 0.030, 0.022],
    ]) {
        const ringPts = [];
        const segs = 48;
        for (let i = 0; i < segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            ringPts.push([Math.cos(a) * rRing, yRing, Math.sin(a) * rRing]);
        }
        addSweptProfile(mb, {
            points: ringPts,
            section: [[-wBand, hBand], [wBand * 1.15, hBand * 0.85], [wBand * 1.15, -hBand * 0.85], [-wBand, -hBand]],
            closedPath: true,
            matId: MAT_METAL,
            planeNormal: [0, 1, 0],
        });
    }
    // 2. 12 座环周哥特小尖塔堡垛 + 12 联微型哥特尖拱连廊 + 12 支精巧烛托与修长细烛
    const bays = 12;
    const crownY = 0.78;
    const bayStep = (Math.PI * 2) / bays;
    for (let k = 0; k < bays; k++) {
        const a = k * bayStep;
        const aNext = (k + 1) * bayStep;
        const cx = Math.cos(a) * radius;
        const cz = Math.sin(a) * radius;
        // 环周微型尖塔柱垛（隔一座做高尖塔，隔一座置纤细蜡烛）
        if (k % 2 === 0) {
            addLathe(mb, {
                cx, cy: -0.10, cz,
                segs: 8,
                matId: MAT_METAL,
                profile: [
                    [0.032, -0.04, true, MAT_METAL],
                    [0.042, 0.04, true, MAT_TRIM],
                    [0.038, 0.22, true, MAT_TRIM],
                    [0.052, 0.24, true, MAT_METAL],
                    [0.010, 0.42, true, MAT_METAL],
                ],
            });
            // 6 条收敛至顶冠的纤细斜向吊链杆 + 6 条水平轮辐
            addSweptProfile(mb, {
                points: [
                    [cx * 0.96, 0.12, cz * 0.96],
                    [cx * 0.54, 0.42, cz * 0.54],
                    [cx * 0.14, crownY, cz * 0.14],
                ],
                section: [[-0.010, 0.010], [0.010, 0.010], [0.010, -0.010], [-0.010, -0.010]],
                matId: MAT_METAL,
                capEnds: true,
            });
            addSweptProfile(mb, {
                points: [
                    [cx * 0.16, -0.05, cz * 0.16],
                    [cx * 0.96, -0.05, cz * 0.96],
                ],
                section: [[-0.012, 0.014], [0.012, 0.014], [0.012, -0.014], [-0.012, -0.014]],
                matId: MAT_METAL,
                capEnds: true,
            });
        }
        // 外环 12 支纤细烛杯 + 象牙白细蜡烛 + 精致水滴烛焰
        const cAng = a + bayStep * 0.5;
        const lx = Math.cos(cAng) * (radius * 1.04);
        const lz = Math.sin(cAng) * (radius * 1.04);
        addLathe(mb, {
            cx: lx, cy: 0.10, cz: lz,
            segs: 12,
            matId: MAT_METAL,
            profile: [
                [0.022, -0.04, true, MAT_METAL],
                [0.064, 0.02, true, MAT_METAL],
                [0.026, 0.04, true, MAT_TRIM],
                [0.024, 0.20, true, MAT_TRIM],
                [0.018, 0.22, false, MAT_CRYSTAL],
                [0.024, 0.26, false, MAT_CRYSTAL],
                [0.006, 0.34, true, MAT_CRYSTAL],
            ],
        });
        // 连接相邻立柱的环周镂空哥特微型尖拱 (Miniature Pierced Rim Arcade)
        const rimArchPts = [];
        for (let j = 0; j <= 6; j++) {
            const tt = j / 6;
            const aa = a + tt * bayStep;
            rimArchPts.push([
                Math.cos(aa) * radius,
                -0.02 + Math.pow(Math.sin(tt * Math.PI), 0.78) * 0.10,
                Math.sin(aa) * radius,
            ]);
        }
        addSweptProfile(mb, {
            points: rimArchPts,
            section: [[-0.012, 0.014], [0.012, 0.014], [0.012, -0.014], [-0.012, -0.014]],
            matId: MAT_METAL,
            capEnds: true,
        });
    }
    // 3. 中央十六面切割发光宝石吊芯 + 顶部车削悬链华盖与吊杆
    addLathe(mb, {
        cx: 0, cy: -0.34, cz: 0,
        segs: 16,
        matId: MAT_CRYSTAL,
        profile: [
            [0.012, -0.18, true, MAT_METAL],
            [0.075, 0.02, false, MAT_METAL],
            [0.135, 0.20, false, MAT_CRYSTAL],
            [0.105, 0.36, false, MAT_CRYSTAL],
            [0.048, 0.44, true, MAT_METAL],
        ],
    });
    addLathe(mb, {
        cx: 0, cy: crownY - 0.04, cz: 0,
        segs: 16,
        matId: MAT_METAL,
        profile: [
            [0.14, 0.00, true, MAT_METAL],
            [0.09, 0.08, false, MAT_TRIM],
            [0.04, 0.14, false, MAT_METAL],
            [0.020, 0.18, false, MAT_METAL],
            [0.018, 0.18 + suspensionLen, true, MAT_METAL],
        ],
    });
    return mb.toBuffers();
}

/**
 * 构建大教堂主祭坛背后五联哥特尖塔山形花饰祭坛屏风 (5-Bay Gothic High Altar Reredos with Crocketed Wimpergs & Monstrance)
 */
export function addGothicReredosScreen(mb, { cx = 0, y = 1.48, cz = -13.68, width = 3.25, height = 2.05, bays = 5 } = {}) {
    const bayW = width / bays;
    // 阶梯状祭坛背座台 (Gradine) + 实体雕石屏墙
    addChamferedBox(mb, { cx, cy: y + 0.09, cz: cz + 0.04, sx: width + 0.30, sy: 0.18, sz: 0.42, bevel: 0.026, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx, cy: y + height * 0.46, cz: cz - 0.12, sx: width, sy: height * 0.86, sz: 0.16, bevel: 0.02, matId: MAT_STONE, matBevelId: MAT_TRIM });

    for (let i = 0; i <= bays; i++) {
        const px = cx - width * 0.5 + i * bayW;
        const isInner = i === Math.floor(bays * 0.5) || i === Math.floor(bays * 0.5) + 1;
        const pinH = height + (isInner ? 0.52 : 0.24);
        // 阶梯哥特扶壁尖塔柱 + 八角带花蕾尖顶 (Octagonal Crocketed Spirelet)
        addChamferedBox(mb, { cx: px, cy: y + pinH * 0.44, cz: cz + 0.06, sx: 0.12, sy: pinH * 0.82, sz: 0.20, bevel: 0.016, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addLathe(mb, {
            cx: px, cy: y + pinH * 0.84, cz: cz + 0.06,
            segs: 8,
            matId: MAT_TRIM,
            profile: [
                [0.095, 0.00, true, MAT_TRIM],
                [0.068, 0.16, false, MAT_TRIM],
                [0.042, 0.36, false, MAT_TRIM],
                [0.058, 0.44, false, MAT_METAL],
                [0.012, 0.58, true, MAT_METAL],
            ],
        });
        // 每格深凹哥特尖拱壁龛 + 尖顶山形山花 (Wimperg Gable) + 圣坛中央金十字圣体显供台 + 6 支纤细祭坛小蜡烛
        if (i < bays) {
            const mx = px + bayW * 0.5;
            const isCenter = i === Math.floor(bays * 0.5);
            const nicheH = height * (isCenter ? 0.96 : 0.78);
            const gablePeakY = y + nicheH + (isCenter ? 0.62 : 0.42);
            // 深壁龛背衬与两侧细小嵌柱
            addChamferedBox(mb, {
                cx: mx, cy: y + 0.18 + nicheH * 0.40, cz: cz - 0.02,
                sx: bayW * 0.66, sy: nicheH * 0.74, sz: 0.06, bevel: 0.012,
                matId: isCenter ? MAT_TRIM : MAT_STONE,
            });
            // 三叶哥特尖拱华盖
            const archPts = [];
            for (let j = 0; j <= 10; j++) {
                const tt = j / 10;
                const a = tt * Math.PI;
                const trefoil = 1.0 - 0.10 * Math.pow(Math.sin(tt * Math.PI * 3.0), 2.0);
                archPts.push([mx - bayW * 0.41 * Math.cos(a), y + nicheH * 0.72 + Math.pow(Math.sin(a), 0.76) * 0.36 * trefoil, cz + 0.07]);
            }
            addSweptProfile(mb, {
                points: archPts,
                section: [[-0.030, 0.068], [0.030, 0.068], [0.024, -0.068], [-0.024, -0.068]],
                matId: MAT_TRIM,
                planeNormal: [0, 0, 1],
                capEnds: true,
            });
            // 高耸尖锐哥特三角形山花 (Crocketed Wimperg Gable + Finial)
            addSweptProfile(mb, {
                points: [
                    [px + 0.05, y + nicheH * 0.76, cz + 0.08],
                    [mx, gablePeakY, cz + 0.08],
                    [px + bayW - 0.05, y + nicheH * 0.76, cz + 0.08],
                ],
                section: [[-0.034, 0.065], [0.034, 0.065], [0.028, -0.065], [-0.028, -0.065]],
                matId: MAT_TRIM,
                planeNormal: [0, 0, 1],
                capEnds: true,
            });
            addLathe(mb, {
                cx: mx, cy: gablePeakY - 0.02, cz: cz + 0.08,
                segs: 8,
                matId: MAT_METAL,
                profile: [
                    [0.042, 0.00, true, MAT_TRIM],
                    [0.055, 0.09, false, MAT_METAL],
                    [0.010, 0.22, true, MAT_METAL],
                ],
            });
            if (isCenter) {
                // 中央圣龛精致雕铜圣体显供十字仪 (Gothic Sanctuary Monstrance / Altar Cross)
                addLathe(mb, {
                    cx: mx, cy: y + 0.18, cz: cz + 0.14,
                    segs: 16,
                    matId: MAT_METAL,
                    profile: [
                        [0.18, 0.00, true, MAT_METAL],
                        [0.10, 0.08, false, MAT_METAL],
                        [0.034, 0.22, false, MAT_METAL],
                        [0.068, 0.44, false, MAT_METAL],
                        [0.032, 0.64, true, MAT_METAL],
                    ],
                });
                const haloPts = [];
                for (let h = 0; h < 20; h++) {
                    const ha = (h / 20) * Math.PI * 2;
                    haloPts.push([mx + Math.cos(ha) * 0.22, y + 1.04 + Math.sin(ha) * 0.22, cz + 0.14]);
                }
                addSweptProfile(mb, {
                    points: haloPts,
                    section: [[-0.022, 0.028], [0.022, 0.028], [0.022, -0.028], [-0.022, -0.028]],
                    closedPath: true,
                    matId: MAT_METAL,
                    planeNormal: [0, 0, 1],
                });
                addLathe(mb, {
                    cx: mx, cy: y + 0.88, cz: cz + 0.14,
                    segs: 12,
                    matId: MAT_CRYSTAL,
                    profile: [
                        [0.015, 0.0, true, MAT_CRYSTAL],
                        [0.11, 0.16, false, MAT_CRYSTAL],
                        [0.015, 0.32, true, MAT_CRYSTAL],
                    ],
                });
            } else {
                // 左右四联神龛前各立一支纤细高脚祭坛蜡烛
                addLathe(mb, {
                    cx: mx, cy: y + 0.18, cz: cz + 0.18,
                    segs: 14,
                    matId: MAT_METAL,
                    profile: [
                        [0.095, 0.00, true, MAT_METAL],
                        [0.028, 0.10, false, MAT_METAL],
                        [0.048, 0.26, false, MAT_METAL],
                        [0.024, 0.44, true, MAT_METAL],
                        [0.068, 0.48, true, MAT_METAL],
                        [0.032, 0.50, true, MAT_TRIM],
                        [0.030, 0.74, true, MAT_TRIM],
                        [0.016, 0.76, false, MAT_CRYSTAL],
                        [0.022, 0.81, false, MAT_CRYSTAL],
                        [0.005, 0.89, true, MAT_CRYSTAL],
                    ],
                });
            }
        }
    }
}

/**
 * 构建博物馆级三叉卷草雕铜哥特落地火炬烛台 (3-Branch Scrolled-Tripod Gothic Candelabra Torchere)
 */
export function addOrnateCandelabraTorchere(mb, { x = -3.55, y = 0.22, z = -8.2 } = {}) {
    // 1. 六角阶梯石座 + 3 支 S 形青铜狮爪立腿底座
    addLathe(mb, {
        cx: x, cy: y, cz: z,
        segs: 6,
        matId: MAT_STONE,
        profile: [
            [0.34, 0.00, true, MAT_STONE],
            [0.30, 0.07, true, MAT_TRIM],
            [0.24, 0.12, true, MAT_TRIM],
        ],
    });
    const footSec = [[-0.022, 0.026], [0.022, 0.026], [0.018, -0.026], [-0.018, -0.026]];
    for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
        const ca = Math.cos(a), sa = Math.sin(a);
        addSweptProfile(mb, {
            points: [
                [x + ca * 0.27, y + 0.11, z + sa * 0.27],
                [x + ca * 0.20, y + 0.26, z + sa * 0.20],
                [x + ca * 0.08, y + 0.46, z + sa * 0.08],
            ],
            section: footSec,
            matId: MAT_METAL,
            capEnds: true,
        });
    }
    // 2. 修长多节车削滚珠青铜主杆 + 花瓣烛盘 + 细长象牙白主烛与精巧小烛焰
    addLathe(mb, {
        cx: x, cy: y + 0.12, cz: z,
        segs: 24,
        matId: MAT_METAL,
        profile: [
            [0.10, 0.00, true, MAT_METAL],
            [0.06, 0.26, false, MAT_METAL],
            [0.092, 0.42, false, MAT_METAL],
            [0.044, 0.56, false, MAT_METAL],
            [0.040, 0.96, false, MAT_METAL],
            [0.082, 1.06, false, MAT_METAL],
            [0.044, 1.18, true, MAT_METAL],
            [0.135, 1.32, true, MAT_METAL],
            [0.145, 1.36, true, MAT_TRIM],
            [0.046, 1.38, true, MAT_TRIM],
            [0.044, 1.72, true, MAT_TRIM],
            [0.018, 1.75, false, MAT_CRYSTAL],
            [0.026, 1.81, false, MAT_CRYSTAL],
            [0.006, 1.91, true, MAT_CRYSTAL],
        ],
    });
    // 3. 两侧对称 S 形弯卷铜烛臂 + 下垂卷草涡旋支饰 + 精致烛杯与细烛焰
    const armSec = [[-0.015, 0.016], [0.015, 0.016], [0.015, -0.016], [-0.015, -0.016]];
    for (const sgn of [-1, 1]) {
        const dz = sgn * 0.30;
        addSweptProfile(mb, {
            points: [
                [x, y + 1.24, z],
                [x, y + 1.14, z + dz * 0.44],
                [x, y + 1.28, z + dz * 0.88],
                [x, y + 1.44, z + dz],
            ],
            section: armSec,
            matId: MAT_METAL,
            capEnds: true,
        });
        // 烛臂下方装饰性锻铁小涡卷
        addSweptProfile(mb, {
            points: [
                [x, y + 1.06, z + dz * 0.14],
                [x, y + 1.02, z + dz * 0.48],
                [x, y + 1.16, z + dz * 0.62],
            ],
            section: [[-0.011, 0.012], [0.011, 0.012], [0.011, -0.012], [-0.011, -0.012]],
            matId: MAT_METAL,
            capEnds: true,
        });
        addLathe(mb, {
            cx: x, cy: y + 1.44, cz: z + dz,
            segs: 16,
            matId: MAT_METAL,
            profile: [
                [0.026, -0.03, true, MAT_METAL],
                [0.088, 0.02, true, MAT_METAL],
                [0.038, 0.05, true, MAT_TRIM],
                [0.036, 0.30, true, MAT_TRIM],
                [0.016, 0.32, false, MAT_CRYSTAL],
                [0.023, 0.38, false, MAT_CRYSTAL],
                [0.005, 0.47, true, MAT_CRYSTAL],
            ],
        });
    }
}

/**
 * 构建前景博物馆级哥特三足卷草高脚圣烛台 (Museum-Grade Gothic Floor Candelabrum — 取代粗陋菱形单柱！)
 */
export function addGothicFloorCandelabrum(mb, { x = -3.65, y = 0.22, z = -0.2 } = {}) {
    // 1. 阶梯六角雕石基座 + 3 支 S 形青铜狮爪支撑腿
    addLathe(mb, {
        cx: x, cy: y, cz: z,
        segs: 6,
        matId: MAT_STONE,
        profile: [
            [0.34, 0.00, true, MAT_STONE],
            [0.29, 0.08, true, MAT_TRIM],
            [0.23, 0.14, true, MAT_TRIM],
        ],
    });
    const legSec = [[-0.024, 0.028], [0.024, 0.028], [0.020, -0.028], [-0.020, -0.028]];
    for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
        const ca = Math.cos(a), sa = Math.sin(a);
        addSweptProfile(mb, {
            points: [
                [x + ca * 0.27, y + 0.13, z + sa * 0.27],
                [x + ca * 0.21, y + 0.29, z + sa * 0.21],
                [x + ca * 0.08, y + 0.50, z + sa * 0.08],
            ],
            section: legSec,
            matId: MAT_METAL,
            capEnds: true,
        });
    }
    // 2. 28 面光滑多节车削青铜柱身 + 凹槽壶形节球 + 花边滴蜡托盘 + 细长圆柱白蜡烛与精致小泪滴烛焰
    addLathe(mb, {
        cx: x, cy: y + 0.14, cz: z,
        segs: 28,
        matId: MAT_METAL,
        profile: [
            [0.105, 0.00, true, MAT_METAL],
            [0.064, 0.22, false, MAT_METAL],
            [0.048, 0.42, false, MAT_METAL],
            [0.102, 0.54, false, MAT_METAL],
            [0.088, 0.62, false, MAT_TRIM],
            [0.044, 0.72, false, MAT_METAL],
            [0.042, 0.96, false, MAT_METAL],
            [0.072, 1.04, true, MAT_METAL],
            [0.155, 1.12, true, MAT_METAL],
            [0.168, 1.16, true, MAT_TRIM],
            [0.138, 1.18, true, MAT_METAL],
            [0.056, 1.19, true, MAT_TRIM],
            [0.054, 1.50, true, MAT_TRIM],
            [0.048, 1.51, true, MAT_STONE],
            [0.012, 1.52, true, MAT_STONE],
            [0.020, 1.55, false, MAT_CRYSTAL],
            [0.028, 1.62, false, MAT_CRYSTAL],
            [0.006, 1.73, true, MAT_CRYSTAL],
        ],
    });
}

/**
 * 构建秘阁藏书馆二层精工四肋镂空黄铜宫灯柱 (Pierced 4-Rib Gothic Brass Library Gallery Lantern — 取代白色大蘑菇灯！)
 */
export function addLibraryGalleryLantern(mb, { x = -4.78, y = 4.54, z = -7.0 } = {}) {
    // 底座 + 纤细雕铜小立柱 + 下托盘 + 发光灯芯柱 + 穹顶小帽尖
    addLathe(mb, {
        cx: x, cy: y, cz: z,
        segs: 16,
        matId: MAT_METAL,
        profile: [
            [0.115, 0.00, true, MAT_METAL],
            [0.082, 0.05, true, MAT_TRIM],
            [0.032, 0.12, false, MAT_METAL],
            [0.028, 0.30, true, MAT_METAL],
            [0.095, 0.35, true, MAT_METAL],
            [0.062, 0.37, false, MAT_CRYSTAL],
            [0.068, 0.56, false, MAT_CRYSTAL],
            [0.052, 0.60, true, MAT_METAL],
            [0.112, 0.62, true, MAT_METAL],
            [0.068, 0.70, false, MAT_METAL],
            [0.012, 0.79, true, MAT_METAL],
        ],
    });
    // 四根垂直外笼细铜护肋
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
        addChamferedBox(mb, {
            cx: x + Math.cos(a) * 0.086,
            cy: y + 0.49,
            cz: z + Math.sin(a) * 0.086,
            sx: 0.016, sy: 0.27, sz: 0.016, bevel: 0.003, matId: MAT_METAL,
        });
    }
}

/**
 * 构建哥特高耸八角带卷叶雕石扶壁小尖塔 (Gothic Crocketed Pier Pinnacle — 矗立于中殿柱头之上)
 */
export function addGothicCrocketedPinnacle(mb, { x = -4.65, y = 7.35, z = -8.2, height = 1.65 } = {}) {
    addChamferedBox(mb, { cx: x, cy: y + height * 0.24, cz: z, sx: 0.36, sy: height * 0.48, sz: 0.36, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addLathe(mb, {
        cx: x, cy: y + height * 0.48, cz: z,
        segs: 8,
        matId: MAT_TRIM,
        profile: [
            [0.24, 0.00, true, MAT_TRIM],
            [0.19, height * 0.12, true, MAT_STONE],
            [0.13, height * 0.28, false, MAT_TRIM],
            [0.07, height * 0.44, false, MAT_TRIM],
            [0.095, height * 0.49, false, MAT_METAL],
            [0.014, height * 0.58, true, MAT_METAL],
        ],
    });
}

/**
 * 构建万神圆厅弧形古典檐口齿饰块阵列 (Roman Carved Dentil Course Arc)
 */
export function addCarvedDentilCorniceArc(mb, { cx = 0, cz = -8.6, y = 6.56, radius = 6.55, startAng = -Math.PI * 0.44, endAng = Math.PI * 0.44, count = 42 } = {}) {
    for (let i = 0; i <= count; i++) {
        const a = startAng + (i / count) * (endAng - startAng);
        addChamferedBox(mb, {
            cx: cx + Math.sin(a) * radius,
            cy: y,
            cz: cz - Math.cos(a) * radius,
            sx: 0.14, sy: 0.18, sz: 0.24, bevel: 0.016,
            ry: -a,
            matId: MAT_TRIM,
            matBevelId: MAT_STONE,
        });
    }
}

/**
 * 构建威尼斯总督宫风格镂空四叶连续花窗眉廊 (Venetian Doge's Palace Quatrefoil Loggia)
 */
export function addVenetianQuatrefoilLoggia(mb, { x = -4.95, y = 6.58, z0 = -12.4, z1 = 3.2, count = 16 } = {}) {
    const step = (z1 - z0) / count;
    const r = Math.min(0.32, step * 0.36);
    addChamferedBox(mb, { cx: x, cy: y + r + 0.12, cz: (z0 + z1) * 0.5, sx: 0.44, sy: 0.18, sz: Math.abs(z1 - z0) + 0.6, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
    for (let i = 0; i < count; i++) {
        const zc = z0 + (i + 0.5) * step;
        const pts = [];
        for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2;
            const foil = 1.0 - 0.14 * Math.pow(Math.abs(Math.sin(a * 2.0)), 3.0);
            pts.push([x, y + Math.sin(a) * r * foil, zc + Math.cos(a) * r * foil]);
        }
        addSweptProfile(mb, {
            points: pts,
            section: [[-0.042, 0.13], [0.042, 0.13], [0.036, -0.13], [-0.036, -0.13]],
            closedPath: true,
            matId: MAT_TRIM,
            planeNormal: [1, 0, 0],
        });
    }
}

/**
 * 构建皇家书阁斜靠橡木滚轮长梯 (Scriptorium Rolling Oak Library Ladder)
 */
export function addWoodRollingLadder(mb, { x = -5.28, baseY = 0.22, topY = 3.55, z = -7.0, facingSign = 1 } = {}) {
    const h = topY - baseY;
    const tilt = facingSign * -0.14;
    const railOff = 0.24;
    for (const dz of [-railOff, railOff]) {
        addChamferedBox(mb, {
            cx: x, cy: baseY + h * 0.5, cz: z + dz,
            sx: 0.064, sy: h + 0.14, sz: 0.046, bevel: 0.01, rz: tilt, matId: MAT_TRIM,
        });
        // 顶部弯曲黄铜滑轮挂钩扣住书架顶横轨 (Top Brass Hook Bracket)
        const topX = x + (0.5 * h) * Math.sin(-tilt);
        addSweptProfile(mb, {
            points: [
                [topX, topY - 0.08, z + dz],
                [topX - facingSign * 0.08, topY + 0.05, z + dz],
                [topX - facingSign * 0.20, topY + 0.03, z + dz],
                [topX - facingSign * 0.22, topY - 0.08, z + dz],
            ],
            section: [[-0.014, 0.014], [0.014, 0.014], [0.014, -0.014], [-0.014, -0.014]],
            matId: MAT_METAL,
            capEnds: true,
        });
    }
    const rungs = 9;
    for (let r = 1; r <= rungs; r++) {
        const t = r / (rungs + 1);
        const ry = baseY + t * h;
        const rx = x + (t - 0.5) * h * Math.sin(-tilt);
        // 宽平防滑橡木踏板 + 下方细铜拉筋杆
        addChamferedBox(mb, {
            cx: rx, cy: ry, cz: z,
            sx: 0.088, sy: 0.032, sz: railOff * 2.04, bevel: 0.007, matId: MAT_TRIM,
        });
        addChamferedBox(mb, {
            cx: rx, cy: ry - 0.035, cz: z,
            sx: 0.022, sy: 0.022, sz: railOff * 2.02, bevel: 0.004, matId: MAT_METAL,
        });
    }
}

/**
 * 构建折光棱阁多棱簇生玄武岩晶簇尖塔 (Multi-Spire Faceted Basalt & Quartz Geode Cluster with Brass Bezel Collars)
 */
export function addCrystalClusterSpire(mb, { x = -3.85, y = 0.20, z = -12.15, scale = 1.0 } = {}) {
    // 阶梯六角玄武岩雕塑底座
    addLathe(mb, {
        cx: x, cy: y, cz: z,
        segs: 6,
        matId: MAT_STONE,
        profile: [
            [0.86 * scale, 0.00, true, MAT_STONE],
            [0.78 * scale, 0.16 * scale, true, MAT_TRIM],
            [0.64 * scale, 0.26 * scale, true, MAT_METAL],
        ],
    });
    const spires = [
        [0.0, 0.0, 0.42, 3.65, 0.0, 0.0],
        [0.34, 0.18, 0.24, 2.25, 0.14, -0.20],
        [-0.30, 0.22, 0.22, 1.95, 0.16, 0.18],
        [0.14, -0.32, 0.20, 1.75, -0.18, -0.12],
        [-0.24, -0.26, 0.18, 1.45, -0.15, 0.16],
    ];
    for (let idx = 0; idx < spires.length; idx++) {
        const [ox, oz, rad, h, rx, rz] = spires[idx];
        const isMain = idx === 0;
        addLathe(mb, {
            cx: x + ox * scale, cy: y + 0.16 * scale, cz: z + oz * scale,
            rx, rz,
            segs: 6,
            matId: isMain ? MAT_STONE : MAT_TRIM,
            profile: [
                [rad * 1.10 * scale, 0.00, true, MAT_STONE],
                [rad * 0.94 * scale, h * 0.18 * scale, true, MAT_TRIM],
                [rad * 0.80 * scale, h * 0.36 * scale, true, MAT_METAL],
                [rad * 0.70 * scale, h * 0.56 * scale, false, isMain ? MAT_STONE : MAT_TRIM],
                [rad * 0.56 * scale, h * 0.66 * scale, true, MAT_METAL],
                [rad * 0.62 * scale, h * 0.80 * scale, false, MAT_CRYSTAL],
                [0.016 * scale, h * scale, true, MAT_CRYSTAL],
            ],
        });
    }
}

/**
 * 构建京都庭院天然多边切面青石步汀「飞石 / Tobi-ishi」（取代尖锐方砖！）
 */
export function addZenSteppingStone(mb, { cx = 0, cz = 0, rx = 0.82, rz = 0.52, height = 0.13, ry = 0, seed = 1 } = {}) {
    const segs = 10;
    const topY = height;
    const bevY = height * 0.72;
    const botY = -0.04;
    const ringPts = (scaleR, yVal) => {
        const arr = [];
        for (let i = 0; i < segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const organic = 0.88 + 0.14 * Math.sin(a * 3.0 + seed * 1.7) + 0.08 * Math.cos(a * 2.0 - seed * 2.3);
            arr.push(transformPoint([Math.cos(a) * rx * scaleR * organic, yVal, Math.sin(a) * rz * scaleR * organic], cx, 0, cz, 0, ry, 0));
        }
        return arr;
    };
    const rTop = ringPts(0.88, topY);
    const rBev = ringPts(1.00, bevY);
    const rBot = ringPts(1.04, botY);
    const cTop = [cx, topY, cz];
    for (let i = 0; i < segs; i++) {
        const ni = (i + 1) % segs;
        mb.addFlatTri(cTop, rTop[ni], rTop[i], 0.5, 0.5, 1, 0, 0, 1, MAT_STONE);
        mb.addFlatQuad(rBev[i], rBev[ni], rTop[ni], rTop[i], 0, 0, 1, 0.3, MAT_TRIM);
        mb.addFlatQuad(rBot[i], rBot[ni], rBev[ni], rBev[i], 0, 0, 1, 0.7, MAT_STONE);
    }
}

/**
 * 构建京都禅寺真木构拱形「太鼓桥 / Taiko-bashi」（曲线双拱木桁 + 18 块阶梯木桥板 + 双层镂空高栏扶手 + 铜拟宝珠望柱，顶高严格 <= 1.12 净空歌词视廊）
 */
export function addJapaneseTaikoBridge(mb, { z = -10.55, halfSpan = 4.38, width = 1.06, rise = 0.44 } = {}) {
    const evalY = (u) => 0.16 + (1 - u * u) * rise;
    const hw = width * 0.5;
    // 1. 两侧弧形木拱承重主梁 + 下沿拱肋
    for (const zSide of [z - hw + 0.08, z + hw - 0.08]) {
        const girderPts = [];
        for (let k = 0; k <= 16; k++) {
            const u = -1 + (k / 16) * 2;
            girderPts.push([u * halfSpan, evalY(u) - 0.06, zSide]);
        }
        addSweptProfile(mb, {
            points: girderPts,
            section: [[-0.07, 0.09], [0.07, 0.09], [0.07, -0.11], [-0.07, -0.11]],
            matId: MAT_STONE,
            planeNormal: [0, 0, 1],
            capEnds: true,
        });
    }
    // 2. 19 块独立倒角木桥踏板 + 两端踏步石墩
    const planks = 19;
    for (let i = 0; i < planks; i++) {
        const u = -0.94 + (i / (planks - 1)) * 1.88;
        const slope = Math.atan2(-2 * u * rise, halfSpan);
        addChamferedBox(mb, {
            cx: u * halfSpan, cy: evalY(u) + 0.03, cz: z,
            sx: (halfSpan * 1.88) / planks * 0.86, sy: 0.065, sz: width + 0.08,
            bevel: 0.010, rz: slope, matId: MAT_TRIM, matBevelId: MAT_STONE,
        });
    }
    for (const sgn of [-1, 1]) {
        addChamferedBox(mb, { cx: sgn * (halfSpan - 0.12), cy: 0.12, cz: z, sx: 0.62, sy: 0.24, sz: width + 0.36, bevel: 0.025, matId: MAT_STONE, matBevelId: MAT_TRIM });
    }
    // 3. 传统双层镂空日式「高栏 / Koran」曲木护栏（上扶手 + 中横贯 + 束柱 + 铜拟宝珠柱头）
    for (const railZ of [z - hw, z + hw]) {
        for (const [yOff, secR] of [[0.44, 0.044], [0.24, 0.028]]) {
            const railPts = [];
            for (let k = 0; k <= 16; k++) {
                const u = -1 + (k / 16) * 2;
                railPts.push([u * halfSpan, evalY(u) + yOff, railZ]);
            }
            addSweptProfile(mb, {
                points: railPts,
                section: [[-secR, secR], [secR, secR], [secR, -secR], [-secR, -secR]],
                matId: MAT_TRIM,
                planeNormal: [0, 0, 1],
                capEnds: true,
            });
        }
        const postUs = [-0.94, -0.71, -0.47, -0.24, 0.0, 0.24, 0.47, 0.71, 0.94];
        for (let pi = 0; pi < postUs.length; pi++) {
            const u = postUs[pi];
            const px = u * halfSpan;
            const py = evalY(u);
            const isMajor = pi % 2 === 0;
            addChamferedBox(mb, {
                cx: px, cy: py + 0.24, cz: railZ,
                sx: isMajor ? 0.092 : 0.056, sy: isMajor ? 0.48 : 0.42, sz: isMajor ? 0.092 : 0.056,
                bevel: 0.010, matId: isMajor ? MAT_TRIM : MAT_STONE,
            });
            if (isMajor) {
                addLathe(mb, {
                    cx: px, cy: py + 0.48, cz: railZ,
                    segs: 14,
                    matId: MAT_METAL,
                    profile: [
                        [0.058, 0.00, true, MAT_METAL],
                        [0.042, 0.04, false, MAT_METAL],
                        [0.058, 0.09, false, MAT_METAL],
                        [0.010, 0.16, true, MAT_METAL],
                    ],
                });
            }
        }
    }
}

/**
 * 构建威尼斯里亚托风格雕石运河拱桥（放射拱石楔块 + 中央拱心石 + 阶梯桥面 + 双侧镂空花瓶大理石栏杆，顶高 <= 1.15 严守走廊净空）
 */
export function addVenetianCanalBridge(mb, { z = -12.3, halfSpan = 4.55, width = 1.32, rise = 0.48 } = {}) {
    const evalY = (u) => 0.16 + (1 - u * u) * rise;
    const hw = width * 0.5;
    // 1. 拱桥石体拱腹与两侧雕花拱券石缘
    const deckPts = [];
    for (let k = 0; k <= 18; k++) {
        const u = -1 + (k / 18) * 2;
        deckPts.push([u * halfSpan, evalY(u) - 0.06, z]);
    }
    addSweptProfile(mb, {
        points: deckPts,
        section: [[-hw, 0.11], [hw, 0.11], [hw, -0.15], [-hw, -0.15]],
        matId: MAT_STONE,
        planeNormal: [0, 0, 1],
        capEnds: true,
    });
    // 2. 正背双面 15 枚放射雕石拱券楔块 (Carved Stone Voussoirs) + 突出中央拱心石 (Keystone)
    for (const faceSign of [-1, 1]) {
        const fz = z + faceSign * (hw + 0.04);
        for (let v = 0; v <= 14; v++) {
            const u = -0.92 + (v / 14) * 1.84;
            const isKey = v === 7;
            const slope = Math.atan2(-2 * u * rise, halfSpan);
            addChamferedBox(mb, {
                cx: u * halfSpan, cy: evalY(u) - (isKey ? 0.02 : 0.06), cz: fz,
                sx: isKey ? 0.28 : 0.22, sy: isKey ? 0.34 : 0.22, sz: isKey ? 0.16 : 0.10,
                bevel: 0.018, rz: slope, matId: MAT_TRIM, matBevelId: MAT_STONE,
            });
        }
    }
    // 3. 阶梯大理石桥面踏步 + 双侧真镂空威尼斯弧形大理石花瓶栏杆
    for (let s = 0; s < 15; s++) {
        const u = -0.92 + (s / 14) * 1.84;
        addChamferedBox(mb, {
            cx: u * halfSpan, cy: evalY(u) + 0.06, cz: z,
            sx: 0.56, sy: 0.065, sz: width - 0.14, bevel: 0.010, matId: MAT_TRIM, matBevelId: MAT_STONE,
        });
    }
    for (const railZ of [z - hw + 0.06, z + hw - 0.06]) {
        const copePts = [];
        const basePts = [];
        for (let k = 0; k <= 16; k++) {
            const u = -1 + (k / 16) * 2;
            copePts.push([u * halfSpan, evalY(u) + 0.48, railZ]);
            basePts.push([u * halfSpan, evalY(u) + 0.08, railZ]);
        }
        addSweptProfile(mb, { points: copePts, section: [[-0.085, 0.055], [0.085, 0.055], [0.075, -0.055], [-0.075, -0.055]], matId: MAT_TRIM, planeNormal: [0, 0, 1], capEnds: true });
        addSweptProfile(mb, { points: basePts, section: [[-0.075, 0.045], [0.075, 0.045], [0.075, -0.045], [-0.075, -0.045]], matId: MAT_TRIM, planeNormal: [0, 0, 1], capEnds: true });
        for (let b = 0; b <= 16; b++) {
            const u = -0.94 + (b / 16) * 1.88;
            const bx = u * halfSpan;
            const by = evalY(u) + 0.10;
            const isNewel = b === 0 || b === 8 || b === 16;
            if (isNewel) {
                addChamferedBox(mb, { cx: bx, cy: by + 0.22, cz: railZ, sx: 0.20, sy: 0.46, sz: 0.20, bevel: 0.022, matId: MAT_TRIM, matBevelId: MAT_STONE });
                addLathe(mb, {
                    cx: bx, cy: by + 0.44, cz: railZ,
                    segs: 12, matId: MAT_TRIM,
                    profile: [[0.075, 0, true, MAT_TRIM], [0.065, 0.06, false, MAT_TRIM], [0.014, 0.13, true, MAT_METAL]],
                });
            } else {
                addLathe(mb, {
                    cx: bx, cy: by, cz: railZ,
                    segs: 12, matId: MAT_STONE,
                    profile: [
                        [0.052, 0.00, true, MAT_TRIM],
                        [0.032, 0.08, false, MAT_STONE],
                        [0.064, 0.18, false, MAT_STONE],
                        [0.030, 0.29, false, MAT_STONE],
                        [0.052, 0.36, true, MAT_TRIM],
                    ],
                });
            }
        }
    }
}

/**
 * 构建威尼斯水岸精工凹槽铸铁石墩路灯柱 (Ornate Venetian Fluted Waterfront Lamp Standard — 取代光杆木桩！)
 */
export function addVenetianLampPost(mb, { x = -4.05, y = 0.0, z = -11.0 } = {}) {
    // 1. 八角阶梯伊斯特拉石水墩 + 凹槽铸铁基座 + 16 槽修长铸铁灯杆 + 顶部雕花过渡托杯
    addLathe(mb, {
        cx: x, cy: y, cz: z,
        segs: 8,
        matId: MAT_STONE,
        profile: [
            [0.34, 0.00, true, MAT_STONE],
            [0.30, 0.28, true, MAT_TRIM],
            [0.24, 0.48, true, MAT_TRIM],
            [0.21, 0.64, true, MAT_STONE],
        ],
    });
    addLathe(mb, {
        cx: x, cy: y + 0.64, cz: z,
        segs: 24,
        flutes: 12,
        fluteAmp: 0.045,
        matId: MAT_TRIM,
        profile: [
            [0.19, 0.00, true, MAT_METAL],
            [0.14, 0.22, false, MAT_TRIM],
            [0.16, 0.34, true, MAT_METAL],
            [0.10, 0.56, false, MAT_TRIM],
            [0.085, 1.88, false, MAT_TRIM],
            [0.125, 2.02, true, MAT_METAL],
            [0.095, 2.14, false, MAT_TRIM],
            [0.165, 2.28, true, MAT_METAL],
        ],
    });
    // 基座四角细铜卷草护耳
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a);
        addSweptProfile(mb, {
            points: [
                [x + ca * 0.22, y + 0.66, z + sa * 0.22],
                [x + ca * 0.18, y + 0.92, z + sa * 0.18],
                [x + ca * 0.11, y + 1.16, z + sa * 0.11],
            ],
            section: [[-0.016, 0.018], [0.016, 0.018], [0.016, -0.018], [-0.016, -0.018]],
            matId: MAT_METAL,
            capEnds: true,
        });
    }
}



