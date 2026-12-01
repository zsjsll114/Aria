/**
 * DimensionShapes.js
 * 3D 伴随纯点阵粒子几何体引擎
 * 特性：
 * 1. 彻底移除棱边线条与圆环描边，仅保留纯净点阵粒子（Pure Dot-Matrix）；
 * 2. 数量更多、尺寸更小巧（每行伴随 3~4 个小型圆柱与立方体星群）；
 * 3. 每一个粒子点精确映射当前播放音频频谱中的对应频段，实时沿法线方向起伏震颤。
 */

export class DimensionShapes {
    constructor() {
        this.fov = 900; // 与 CSS 3D perspective: 900px 严格一致
    }

    /**
     * 生成小巧点阵圆柱体点集 (Radius ~45-65px, Height ~90-130px)
     * 两底面无粒子，仅保留侧面圆周曲面点阵，疏密适中通透
     */
    createCylinderGeometry(radius = 52, height = 110, rings = 6, segments = 12) {
        const points = [];
        const hStep = rings > 1 ? height / (rings - 1) : height;
        const halfH = height * 0.5;

        let pIdx = 0;
        // 仅生成侧表面圆周曲面点阵（两底面不生成任何粒子，纯净透光圆柱筒）
        for (let ring = 0; ring < rings; ring++) {
            const y = ring * hStep - halfH;
            for (let s = 0; s < segments; s++) {
                const angle = (s / segments) * Math.PI * 2;
                const cosA = Math.cos(angle);
                const sinA = Math.sin(angle);
                points.push({
                    ox: cosA * radius,
                    oy: y,
                    oz: sinA * radius,
                    nx: cosA, // 侧表面向外法线
                    ny: 0,
                    nz: sinA,
                    freqIdx: (pIdx++) % 64,
                    isCap: false
                });
            }
        }

        return { type: 'cylinder', points };
    }

    /**
     * 生成小巧点阵立方体点集 (Size ~55-80px)
     */
    createCubeGeometry(size = 68, grid = 4) {
        const points = [];
        const step = size / (grid - 1);
        const half = size * 0.5;

        let pIdx = 0;
        for (let x = 0; x < grid; x++) {
            for (let y = 0; y < grid; y++) {
                for (let z = 0; z < grid; z++) {
                    const isSurface = (x === 0 || x === grid - 1 || y === 0 || y === grid - 1 || z === 0 || z === grid - 1);
                    if (isSurface) {
                        const px = x * step - half;
                        const py = y * step - half;
                        const pz = z * step - half;
                        const len = Math.sqrt(px * px + py * py + pz * pz) || 1;
                        const isCorner = (x === 0 || x === grid - 1) && (y === 0 || y === grid - 1) && (z === 0 || z === grid - 1);
                        points.push({
                            ox: px,
                            oy: py,
                            oz: pz,
                            nx: px / len, // 表面向外法线
                            ny: py / len,
                            nz: pz / len,
                            freqIdx: (pIdx++) % 64,
                            isCorner
                        });
                    }
                }
            }
        }

        return { type: 'cube', points };
    }

    rotateX(x, y, z, angleRad) {
        const c = Math.cos(angleRad), s = Math.sin(angleRad);
        return { x, y: y * c - z * s, z: y * s + z * c };
    }

    rotateY(x, y, z, angleRad) {
        const c = Math.cos(angleRad), s = Math.sin(angleRad);
        return { x: x * c + z * s, y, z: -x * s + z * c };
    }

    rotateZ(x, y, z, angleRad) {
        const c = Math.cos(angleRad), s = Math.sin(angleRad);
        return { x: x * c - y * s, y: x * s + y * c, z };
    }

    /**
     * ★ 性能分档配置：低性能/无 GPU 设备上减少点阵粒子密度并关闭阴影
     * @param {Object} cfg { particleScale: 0.3~1, shadowEnabled: bool }
     */
    setPerf(cfg = {}) {
        this._stride = Math.max(1, Math.min(4, Math.round(1 / (Math.min(1, Math.max(0.25, cfg.particleScale ?? 1))))));
        this._shadowBlur = cfg.shadowEnabled === false ? 0 : 6;
    }

    /**
     * 将世界坐标点转换到摄像机视口坐标系
     */
    transformToCamera(wx, wy, wz, camera) {
        let x = wx - camera.x;
        let y = wy - camera.y;
        let z = wz - camera.z;

        const radY = (-camera.ry * Math.PI) / 180;
        const radX = (-camera.rx * Math.PI) / 180;
        const radZ = (-camera.rz * Math.PI) / 180;

        let p = this.rotateY(x, y, z, radY);
        p = this.rotateX(p.x, p.y, p.z, radX);
        p = this.rotateZ(p.x, p.y, p.z, radZ);

        return p;
    }

    /**
     * 渲染各歌词实体对应的所有小巧点阵几何体
     * ★ 2026-11-29 矩阵预计算 + 零对象分配 + 分桶合批渲染 + 去除每点 shadowBlur：
     *   消除每帧 ~8000 个临时对象与 14000 次三角函数，以及 200+ 次 Canvas2D shadowBlur 高斯模糊开销。
     */
    render(ctx, width, height, dt, audioData = {}, entities = [], camera = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, themeColor = '#E8BE6A') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const fov = this.fov;
        const freqData = audioData.freqData || this._emptyFreq || (this._emptyFreq = new Uint8Array(64));
        const bass = audioData.bass || 0;
        const overall = audioData.overall || 0;
        this._time = (this._time || 0) + dt;
        const spin = this._time * (0.12 + overall * 0.45);
        const stride = this._stride || 1;
        const dispMul = 26 * (0.5 + bass * 0.75);

        // 1. 每帧仅算一次摄像机 3×3 旋转矩阵 (R = Rz * Rx * Ry)
        const deg2rad = Math.PI / 180;
        const radY = -camera.ry * deg2rad;
        const radX = -camera.rx * deg2rad;
        const radZ = -camera.rz * deg2rad;
        const cyC = Math.cos(radY), syC = Math.sin(radY);
        const cxC = Math.cos(radX), sxC = Math.sin(radX);
        const czC = Math.cos(radZ), szC = Math.sin(radZ);

        // 先组合 M1 = Rx * Ry，再左乘 Rz
        const m10 = cyC, m11 = 0, m12 = syC;
        const m20 = sxC * syC, m21 = cxC, m22 = -sxC * cyC;
        const m30 = -cxC * syC, m31 = sxC, m32 = cxC * cyC;
        const c00 = czC * m10 - szC * m20, c01 = czC * m11 - szC * m21, c02 = czC * m12 - szC * m22;
        const c10 = szC * m10 + czC * m20, c11 = szC * m11 + czC * m21, c12 = szC * m12 + czC * m22;
        const c20 = m30, c21 = m31, c22 = m32;

        const camX = camera.x;
        const camY = camera.y;
        const camZ = camera.z;

        // 复用 4 个透明度分桶 + 1 个高亮分桶（扁平数组 [x, y, r, ...] 零对象分配）
        if (!this._buckets) {
            this._buckets = [[], [], [], []];
            this._accentDots = [];
        }
        const b0 = this._buckets[0]; b0.length = 0;
        const b1 = this._buckets[1]; b1.length = 0;
        const b2 = this._buckets[2]; b2.length = 0;
        const b3 = this._buckets[3]; b3.length = 0;
        const acc = this._accentDots; acc.length = 0;

        for (let ei = 0; ei < entities.length; ei++) {
            const ent = entities[ei];
            if (!ent || !ent.shapes || ent.opacity <= 0.01) continue;
            const baseAlpha = ent.opacity;
            const shapes = ent.shapes;

            for (let si = 0; si < shapes.length; si++) {
                const shapeObj = shapes[si];
                const geom = shapeObj.geom;
                const pos = shapeObj.worldPos;
                const rot = shapeObj.fixedRot || [0.2, 0.35, 0.1];
                const rotY = rot[1] + spin + pos.x * 0.004;
                const scale = shapeObj.scale || 1.0;

                // 2. 每个几何体仅算一次局部 3×3 旋转矩阵 (Rz * Ry * Rx)
                const cxS = Math.cos(rot[0]), sxS = Math.sin(rot[0]);
                const cyS = Math.cos(rotY), syS = Math.sin(rotY);
                const czS = Math.cos(rot[2]), szS = Math.sin(rot[2]);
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
                const pts = geom.points;

                for (let pi = 0; pi < pts.length; pi += stride) {
                    const pt = pts[pi];
                    const fVal = (freqData[pt.freqIdx] || 0) * (1 / 255);
                    const disp = fVal * dispMul;
                    const px = (pt.ox + pt.nx * disp) * scale;
                    const py = (pt.oy + pt.ny * disp) * scale;
                    const pz = (pt.oz + pt.nz * disp) * scale;

                    const wx = oxBase + r00 * px + r01 * py + r02 * pz;
                    const wy = oyBase + r10 * px + r11 * py + r12 * pz;
                    const wz = ozBase + r20 * px + r21 * py + r22 * pz;

                    const cz = c20 * wx + c21 * wy + c22 * wz;
                    const depth = -cz;
                    if (depth <= -fov + 80) continue;

                    const sc = fov / (fov + depth);
                    const sx = cx + (c00 * wx + c01 * wy + c02 * wz) * sc;
                    const sy = cy + (c10 * wx + c11 * wy + c12 * wz) * sc;
                    if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;

                    const alpha = Math.max(0.04, Math.min(0.95, baseAlpha * (0.55 + fVal * 0.65)));
                    const isAccent = (pt.freqIdx % 7 === 0 || pt.isCorner);
                    const sz = Math.max(0.6, ((pt.isCorner ? 3.6 : (isAccent ? 3.0 : 2.2)) + fVal * 2.2) * Math.max(0.25, sc));

                    if (isAccent) {
                        acc.push(sx, sy, sz, alpha);
                    } else if (alpha < 0.25) {
                        b0.push(sx, sy, sz);
                    } else if (alpha < 0.50) {
                        b1.push(sx, sy, sz);
                    } else if (alpha < 0.75) {
                        b2.push(sx, sy, sz);
                    } else {
                        b3.push(sx, sy, sz);
                    }
                }
            }
        }

        // 3. 分桶合批绘制（4 次普通点阵 fill + 2 次柔光/实心主题色点阵 fill，零 shadowBlur）
        const TWO_PI = Math.PI * 2;
        ctx.save();
        const bucketAlphas = [0.16, 0.38, 0.62, 0.86];
        ctx.fillStyle = 'rgb(235, 245, 255)';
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

        if (acc.length > 0) {
            ctx.fillStyle = themeColor || '#E8BE6A';
            if ((this._shadowBlur ?? 6) > 0) {
                // 轻量 2.1× 柔光外晕替代高代价 ctx.shadowBlur 高斯模糊
                ctx.globalAlpha = 0.22;
                ctx.beginPath();
                for (let i = 0; i < acc.length; i += 4) {
                    const x = acc[i], y = acc[i + 1], r = acc[i + 2] * 2.1;
                    ctx.moveTo(x + r, y);
                    ctx.arc(x, y, r, 0, TWO_PI);
                }
                ctx.fill();
            }
            ctx.globalAlpha = 0.88;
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
