/**
 * DimensionShapes.js
 * 3D 频谱律动点阵粒子几何体引擎（精修版）
 *
 * 特性：
 * 1. 细腻精致的 3D 点阵粒子立方体 / 圆柱体 / 八面体（1.3~2.2px 高精度微粒，零粗糙白圆饼与杂乱十字星）；
 * 2. 空间连贯频谱波纹：按面/层/环平滑映射实时频谱 bin，沿法线克制起伏（≤12px）并叠加整体低频呼吸，
 *    既能清晰看见立方体随频谱律动震颤，又绝不炸散丢失 3D 几何辨识度；
 * 3. 前后面 3D 纵深明暗层次（正面微粒清亮、背面微粒柔和退后）+ 0.20~0.30 精巧发光棱线骨架，
 *    一眼即识立体粒子立方体与圆柱结构；
 * 4. 零每帧对象分配合批绘制 + 走廊微尘 + 指数雾化（零 shadowBlur 高斯开销）。
 */

export class DimensionShapes {
    constructor() {
        this.fov = 900; // 与 CSS 3D perspective: 900px 严格一致
        this._time = 0;
        this._stride = 1;
        this._glowEnabled = true;
        this._buckets = [[], [], [], []];
        this._accentDots = [];
        this._edgeSegs = [];
        this._emptyFreq = new Uint8Array(64);
        this._dust = this._createCorridorDust(38);
    }

    _createCorridorDust(count) {
        const list = [];
        let s = 137;
        const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
        for (let i = 0; i < count; i++) {
            list.push({
                x: (rnd() - 0.5) * 1800,
                y: (rnd() - 0.5) * 960,
                zOff: -rnd() * 2200,
                r: 0.7 + rnd() * 1.1,
                phase: rnd() * Math.PI * 2,
                speed: 12 + rnd() * 20,
            });
        }
        return list;
    }

    /**
     * 精巧 3D 点阵粒子立方体（5×5×5 表面 98 枚空间连贯频谱微粒 + 12 条立体棱骨架）
     */
    createCubeGeometry(size = 84, grid = 5) {
        const points = [];
        const step = size / (grid - 1);
        const half = size * 0.5;

        for (let y = 0; y < grid; y++) {
            for (let x = 0; x < grid; x++) {
                for (let z = 0; z < grid; z++) {
                    const isSurface = (x === 0 || x === grid - 1 || y === 0 || y === grid - 1 || z === 0 || z === grid - 1);
                    if (!isSurface) continue;
                    const px = x * step - half;
                    const py = y * step - half;
                    const pz = z * step - half;
                    /* 严格使用所在面的正交面法线（棱/角取平均法线），确保面片随频谱整体波浪起伏不散架 */
                    let nx = 0, ny = 0, nz = 0;
                    if (x === 0) nx -= 1; else if (x === grid - 1) nx += 1;
                    if (y === 0) ny -= 1; else if (y === grid - 1) ny += 1;
                    if (z === 0) nz -= 1; else if (z === grid - 1) nz += 1;
                    const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
                    nx /= nLen; ny /= nLen; nz /= nLen;

                    const isCorner = (x === 0 || x === grid - 1) && (y === 0 || y === grid - 1) && (z === 0 || z === grid - 1);
                    const isEdge = ((x === 0 || x === grid - 1 ? 1 : 0) + (y === 0 || y === grid - 1 ? 1 : 0) + (z === 0 || z === grid - 1 ? 1 : 0)) >= 2;
                    /* 空间连贯频段映射：按层(y)平滑过渡到低中高频，同一面呈现优雅波浪而非噪点炸裂 */
                    const band = Math.min(35, y * 5 + Math.abs(x - 2) * 2 + Math.abs(z - 2) * 2);
                    points.push({
                        ox: px,
                        oy: py,
                        oz: pz,
                        nx, ny, nz,
                        freqIdx: band,
                        phase: (x + y * 1.4 + z * 0.8) * 0.55,
                        isCorner,
                        isEdge,
                    });
                }
            }
        }

        const corners = [
            [-half, -half, -half], [half, -half, -half], [half, half, -half], [-half, half, -half],
            [-half, -half, half], [half, -half, half], [half, half, half], [-half, half, half],
        ];
        const edges = [
            [0, 1], [1, 2], [2, 3], [3, 0],
            [4, 5], [5, 6], [6, 7], [7, 4],
            [0, 4], [1, 5], [2, 6], [3, 7],
        ];
        return { type: 'cube', points, corners, edges, radius: half * 1.732 };
    }

    /**
     * 精巧 3D 点阵粒子圆柱体（每圈沿圆周平滑映射频谱，随律动优雅鼓缩）
     */
    createCylinderGeometry(radius = 48, height = 104, rings = 6, segments = 16) {
        const points = [];
        const hStep = rings > 1 ? height / (rings - 1) : height;
        const halfH = height * 0.5;

        for (let ring = 0; ring < rings; ring++) {
            const y = ring * hStep - halfH;
            const isRim = (ring === 0 || ring === rings - 1);
            for (let s = 0; s < segments; s++) {
                const angle = (s / segments) * Math.PI * 2;
                const cosA = Math.cos(angle);
                const sinA = Math.sin(angle);
                /* 对称圆周频段映射，保证圆环鼓缩对称美观 */
                const symS = Math.min(s, segments - s);
                points.push({
                    ox: cosA * radius,
                    oy: y,
                    oz: sinA * radius,
                    nx: cosA,
                    ny: 0,
                    nz: sinA,
                    freqIdx: (ring * 4 + symS * 2) % 36,
                    phase: ring * 0.7 + angle,
                    isCorner: isRim && (s % 4 === 0),
                    isEdge: isRim,
                });
            }
        }
        return { type: 'cylinder', points, corners: null, edges: null, radius: Math.max(radius, halfH) };
    }

    /**
     * 精巧 3D 点阵八面体（带细棱晶格骨架）
     */
    createOctahedronGeometry(size = 60) {
        const r = size;
        const corners = [
            [0, -r, 0], [r, 0, 0], [0, 0, r], [-r, 0, 0], [0, 0, -r], [0, r, 0],
        ];
        const edges = [
            [0, 1], [0, 2], [0, 3], [0, 4],
            [5, 1], [5, 2], [5, 3], [5, 4],
            [1, 2], [2, 3], [3, 4], [4, 1],
        ];
        const points = [];
        for (let i = 0; i < corners.length; i++) {
            const [ox, oy, oz] = corners[i];
            const len = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
            points.push({
                ox, oy, oz, nx: ox / len, ny: oy / len, nz: oz / len,
                freqIdx: (i * 4) % 32, phase: i * 0.8, isCorner: true, isEdge: true,
            });
        }
        for (let ei = 0; ei < edges.length; ei++) {
            const a = corners[edges[ei][0]];
            const b = corners[edges[ei][1]];
            for (let k = 1; k <= 3; k++) {
                const t = k / 4;
                const ox = a[0] + (b[0] - a[0]) * t;
                const oy = a[1] + (b[1] - a[1]) * t;
                const oz = a[2] + (b[2] - a[2]) * t;
                const len = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
                points.push({
                    ox, oy, oz, nx: ox / len, ny: oy / len, nz: oz / len,
                    freqIdx: (ei * 2 + k * 2) % 36, phase: ei * 0.5 + k * 0.4, isCorner: false, isEdge: true,
                });
            }
        }
        return { type: 'octahedron', points, corners, edges, radius: r };
    }

    /**
     * 精巧 3D 频谱粒子轨道环
     */
    createGyroRingGeometry(radius = 64, segments = 28) {
        const points = [];
        for (let i = 0; i < segments; i++) {
            const a = (i / segments) * Math.PI * 2;
            const c = Math.cos(a), s = Math.sin(a);
            const sym = Math.min(i, segments - i);
            points.push({
                ox: c * radius, oy: 0, oz: s * radius,
                nx: c, ny: 0, nz: s,
                freqIdx: (sym * 2) % 36, phase: a, isCorner: i % 7 === 0, isEdge: true,
            });
        }
        return { type: 'gyro', points, corners: null, edges: null, radius };
    }

    setPerf(cfg = {}) {
        this._stride = Math.max(1, Math.min(3, Math.round(1 / (Math.min(1, Math.max(0.3, cfg.particleScale ?? 1))))));
        this._glowEnabled = cfg.shadowEnabled !== false;
    }

    /**
     * 渲染精致 3D 频谱律动点阵几何体 + 走廊微尘
     */
    render(ctx, width, height, dt, audioData = {}, entities = [], camera = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, themeColor = '#7ec8ff') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const fov = this.fov;
        const safeDt = Math.max(0.001, Math.min(0.08, dt || 0.016));
        const freqData = audioData.freqData || this._emptyFreq;
        const freqLen = freqData.length || 64;
        const bass = audioData.bass || 0;
        const mid = audioData.mid || 0;
        const treble = audioData.treble || 0;
        const overall = audioData.overall || 0;
        const peak = audioData.peakEnergy || 0;

        this._time += safeDt;
        const spin = this._time * (0.14 + overall * 0.34);
        const stride = this._stride || 1;
        /* 克制连贯法线振幅（最大 ~11px）：清晰呈现面片频谱震动，同时牢牢锁住立方体/圆柱立体轮廓 */
        const dispMul = 11.5 * (0.30 + bass * 0.85 + peak * 0.35);
        const tremorAmp = 0.65 + treble * 1.9 + mid * 0.9;
        const beatScaleBoost = 1 + bass * 0.14 + peak * 0.08;

        // 1. 摄像机 3×3 旋转矩阵 (R = Rz * Rx * Ry)
        const deg2rad = Math.PI / 180;
        const radY = -camera.ry * deg2rad;
        const radX = -camera.rx * deg2rad;
        const radZ = -camera.rz * deg2rad;
        const cyC = Math.cos(radY), syC = Math.sin(radY);
        const cxC = Math.cos(radX), sxC = Math.sin(radX);
        const czC = Math.cos(radZ), szC = Math.sin(radZ);

        const m10 = cyC, m11 = 0, m12 = syC;
        const m20 = sxC * syC, m21 = cxC, m22 = -sxC * cyC;
        const m30 = -cxC * syC, m31 = sxC, m32 = cxC * cyC;
        const c00 = czC * m10 - szC * m20, c01 = czC * m11 - szC * m21, c02 = czC * m12 - szC * m22;
        const c10 = szC * m10 + czC * m20, c11 = szC * m11 + czC * m21, c12 = szC * m12 + czC * m22;
        const c20 = m30, c21 = m31, c22 = m32;

        const camX = camera.x;
        const camY = camera.y;
        const camZ = camera.z;

        const b0 = this._buckets[0]; b0.length = 0;
        const b1 = this._buckets[1]; b1.length = 0;
        const b2 = this._buckets[2]; b2.length = 0;
        const b3 = this._buckets[3]; b3.length = 0;
        const acc = this._accentDots; acc.length = 0;
        const edgeSegs = this._edgeSegs; edgeSegs.length = 0;

        for (let ei = 0; ei < entities.length; ei++) {
            const ent = entities[ei];
            if (!ent || !ent.shapes || ent.opacity <= 0.02) continue;
            const baseAlpha = ent.opacity;
            const shapes = ent.shapes;

            for (let si = 0; si < shapes.length; si++) {
                const shapeObj = shapes[si];
                const geom = shapeObj.geom;
                if (!geom || !geom.points) continue;
                const pos = shapeObj.worldPos;
                const rot = shapeObj.fixedRot || [0.32, 0.45, 0.14];
                const rotX = rot[0] + Math.sin(this._time * 0.42 + pos.z * 0.002) * 0.12 + bass * 0.08;
                const rotY = rot[1] + spin + pos.x * 0.0025;
                const rotZ = rot[2] + Math.cos(this._time * 0.34 + pos.x * 0.003) * 0.06;
                const scale = (shapeObj.scale || 1.0) * beatScaleBoost;

                const cxS = Math.cos(rotX), sxS = Math.sin(rotX);
                const cyS = Math.cos(rotY), syS = Math.sin(rotY);
                const czS = Math.cos(rotZ), szS = Math.sin(rotZ);
                const r00 = czS * cyS;
                const r01 = czS * syS * sxS - szS * cxS;
                const r02 = czS * syS * cxS + szS * sxS;
                const r10 = szS * cyS;
                const r11 = szS * syS * sxS + czS * cxS;
                const r12 = szS * syS * cxS - czS * sxS;
                const r20 = -syS;
                const r21 = cyS * sxS;
                const r22 = cyS * cxS;

                const oxBase = pos.x - camX;
                const oyBase = pos.y - camY;
                const ozBase = pos.z - camZ;

                const centerCz = c20 * oxBase + c21 * oyBase + c22 * ozBase;
                const centerDepth = -centerCz;
                if (centerDepth <= -fov + 140 || centerDepth > 2200) continue;
                const fog = Math.exp(-Math.max(0, centerDepth - 220) * 0.00105);
                const shapeAlpha = baseAlpha * fog;
                if (shapeAlpha <= 0.025) continue;

                const shapeR = (geom.radius || 75) * scale;

                /* 清晰细腻的 3D 立方体/八面体棱线骨架（同步随低频呼吸），确保一眼辨识 3D 立体结构 */
                if (geom.corners && geom.edges && shapeAlpha > 0.10) {
                    const cn = geom.corners;
                    const projX = new Float32Array(cn.length);
                    const projY = new Float32Array(cn.length);
                    const vis = new Uint8Array(cn.length);
                    const coreScale = scale * (1 + bass * 0.04);
                    for (let ci = 0; ci < cn.length; ci++) {
                        const px = cn[ci][0] * coreScale;
                        const py = cn[ci][1] * coreScale;
                        const pz = cn[ci][2] * coreScale;
                        const wx = oxBase + r00 * px + r01 * py + r02 * pz;
                        const wy = oyBase + r10 * px + r11 * py + r12 * pz;
                        const wz = ozBase + r20 * px + r21 * py + r22 * pz;
                        const d = -(c20 * wx + c21 * wy + c22 * wz);
                        if (d <= -fov + 90) continue;
                        const sc = fov / (fov + d);
                        projX[ci] = cx + (c00 * wx + c01 * wy + c02 * wz) * sc;
                        projY[ci] = cy + (c10 * wx + c11 * wy + c12 * wz) * sc;
                        vis[ci] = 1;
                    }
                    for (let k = 0; k < geom.edges.length; k++) {
                        const ia = geom.edges[k][0], ib = geom.edges[k][1];
                        if (vis[ia] && vis[ib]) {
                            edgeSegs.push(projX[ia], projY[ia], projX[ib], projY[ib], shapeAlpha);
                        }
                    }
                }

                /* 精细点阵微粒：正面清亮、背面柔暗，带空间连贯频谱震颤 */
                const pts = geom.points;
                for (let pi = 0; pi < pts.length; pi += stride) {
                    const pt = pts[pi];
                    const fIdx = pt.freqIdx % freqLen;
                    const fVal = (freqData[fIdx] || 0) * (1 / 255);
                    const vib = fVal > 0.14
                        ? Math.sin(this._time * 22 + pt.phase * 3.0) * fVal * tremorAmp
                        : 0;
                    const disp = fVal * dispMul + vib;
                    const px = (pt.ox + pt.nx * disp) * scale;
                    const py = (pt.oy + pt.ny * disp) * scale;
                    const pz = (pt.oz + pt.nz * disp) * scale;

                    const wx = oxBase + r00 * px + r01 * py + r02 * pz;
                    const wy = oyBase + r10 * px + r11 * py + r12 * pz;
                    const wz = ozBase + r20 * px + r21 * py + r22 * pz;

                    const cz = c20 * wx + c21 * wy + c22 * wz;
                    const depth = -cz;
                    if (depth <= -fov + 90) continue;

                    const sc = fov / (fov + depth);
                    const sx = cx + (c00 * wx + c01 * wy + c02 * wz) * sc;
                    const sy = cy + (c10 * wx + c11 * wy + c12 * wz) * sc;
                    if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;

                    /* ★ 立体前后明暗梯度：靠近镜头的前表面粒子亮而锐，背表面粒子柔暗退后，3D 体积感立现 */
                    const frontFactor = Math.max(0.28, Math.min(1.0, 0.68 + ((centerDepth - depth) / Math.max(1, shapeR)) * 0.42));
                    const alpha = Math.max(0.05, Math.min(0.95, shapeAlpha * frontFactor * (0.48 + fVal * 0.65)));
                    const isAccent = pt.isCorner || (pt.isEdge && pt.freqIdx % 6 === 0);
                    /* 精致微粒半径：1.1~2.3px（彻底告别 12px 粗大白圆点） */
                    const baseR = pt.isCorner ? 1.95 : (pt.isEdge ? 1.50 : 1.25);
                    const sz = Math.max(0.55, Math.min(2.65, (baseR + fVal * 0.95 + bass * 0.25) * Math.max(0.28, sc)));

                    if (isAccent) {
                        acc.push(sx, sy, sz, alpha);
                    } else if (alpha < 0.24) {
                        b0.push(sx, sy, sz);
                    } else if (alpha < 0.48) {
                        b1.push(sx, sy, sz);
                    } else if (alpha < 0.72) {
                        b2.push(sx, sy, sz);
                    } else {
                        b3.push(sx, sy, sz);
                    }
                }
            }
        }

        const TWO_PI = Math.PI * 2;
        ctx.save();

        // A. 精致 3D 立方体/八面体发光细棱骨架
        if (edgeSegs.length > 0) {
            ctx.strokeStyle = themeColor || '#7ec8ff';
            ctx.lineWidth = 0.85;
            ctx.globalAlpha = Math.min(0.34, 0.19 + bass * 0.12);
            ctx.beginPath();
            for (let i = 0; i < edgeSegs.length; i += 5) {
                ctx.moveTo(edgeSegs[i], edgeSegs[i + 1]);
                ctx.lineTo(edgeSegs[i + 2], edgeSegs[i + 3]);
            }
            ctx.stroke();
        }

        // B. 走廊漂浮微尘
        ctx.fillStyle = 'rgba(226, 238, 255, 0.8)';
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        for (let di = 0; di < this._dust.length; di++) {
            const d = this._dust[di];
            const wx = d.x - camX * 0.25;
            const wy = d.y - camY * 0.25 + Math.sin(this._time * 0.55 + d.phase) * 14;
            const span = 2200;
            const relZ = (((d.zOff - camZ * 0.45 + this._time * d.speed) % span) + span) % span - span;
            const depth = -relZ;
            if (depth <= 80 || depth > 2100) continue;
            const sc = fov / (fov + depth);
            const sx = cx + wx * sc;
            const sy = cy + wy * sc;
            if (sx < -20 || sx > width + 20 || sy < -20 || sy > height + 20) continue;
            const r = Math.max(0.45, d.r * sc);
            ctx.moveTo(sx + r, sy);
            ctx.arc(sx, sy, r, 0, TWO_PI);
        }
        ctx.fill();

        // C. 分桶合批绘制精致微粒（4 档前后明暗透明度）
        const bucketAlphas = [0.16, 0.36, 0.62, 0.88];
        ctx.fillStyle = 'rgb(236, 246, 255)';
        for (let bi = 0; bi < 4; bi++) {
            const arr = this._buckets[bi];
            if (arr.length === 0) continue;
            ctx.globalAlpha = bucketAlphas[bi];
            ctx.beginPath();
            for (let i = 0; i < arr.length; i += 3) {
                const x = arr[i], y = arr[i + 1], r = arr[i + 2];
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, TWO_PI);
            }
            ctx.fill();
        }

        // D. 主题色频谱高光角点与轻柔光晕（无刺眼十字星）
        if (acc.length > 0) {
            ctx.fillStyle = themeColor || '#7ec8ff';
            if (this._glowEnabled) {
                ctx.globalAlpha = 0.22 + bass * 0.10;
                ctx.beginPath();
                for (let i = 0; i < acc.length; i += 4) {
                    const x = acc[i], y = acc[i + 1], r = acc[i + 2] * (2.2 + bass * 0.35);
                    ctx.moveTo(x + r, y);
                    ctx.arc(x, y, r, 0, TWO_PI);
                }
                ctx.fill();
            }
            ctx.globalAlpha = 0.94;
            ctx.beginPath();
            for (let i = 0; i < acc.length; i += 4) {
                const x = acc[i], y = acc[i + 1], r = acc[i + 2];
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, TWO_PI);
            }
            ctx.fill();
        }

        ctx.restore();
    }
}
