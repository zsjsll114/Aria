/* ============================================================
 * voxelium/mobActors.js — 原版 Mojang Box-UV 活体生物、交通载具与轻量自主 AI
 *
 * 特点：
 *   1. 100% 校验自原版实体展开图 PNG（像素级 Box-UV + 子矩形翅膀/船桨 UV），
 *      修复 +X/-X 侧面朝向、鸡/猫/矿车/狼盒体轴向旋转、蜜蜂/悦灵精确透明翼映射；
 *   2. 全部四肢、双翼、双耳、尾巴均以真实解剖关节（髋部/翼根/耳根/尾根）为旋转枢轴；
 *   3. 去循环化的轻量自主 AI 状态机（GroundWanderBrain / FlyingWanderBrain /
 *      RailCartBrain / SittingCatBrain / BoatBuoyancyBrain）：
 *      直接查询真实 VoxelWorld 网格做行走落脚与三维避障，配合随机驻留、
 *      自然转向、同伴退让与物种习性动作，告别机械正弦循环与穿墙/穿栅栏/坠水。
 * ============================================================ */
import { THREE } from '../hakoniwa/threeRef.js';
import { loadEntityTexture } from './atlasLoader.js';

const WALKABLE_GROUND = new Set([
    'grass_block',
    'taiga_grass_block',
    'snowy_grass_block',
    'dirt',
    'coarse_dirt',
    'podzol',
    'dirt_path',
    'cobblestone',
    'mossy_cobblestone',
    'stone',
    'stone_bricks',
    'mossy_stone_bricks',
    'andesite',
    'gravel',
    'sand',
    'snow_block',
    'moss_block',
    'oak_planks',
    'spruce_planks',
    'birch_planks',
    'cherry_planks',
    'oak_slab',
    'spruce_slab',
    'cobblestone_slab',
    'brick_slab',
    'deepslate',
    'cobbled_deepslate',
    'tuff',
    'cracked_stone_bricks',
    'chiseled_stone_bricks',
    'smooth_stone',
    'end_stone',
    'end_stone_bricks',
    'purpur_block',
    'purpur_slab',
    'obsidian',
    'netherrack',
    'blackstone',
    'polished_blackstone',
    'polished_blackstone_bricks',
    'cracked_polished_blackstone_bricks',
    'chiseled_polished_blackstone',
    'gilded_blackstone',
    'polished_blackstone_brick_slab',
    'basalt',
    'polished_basalt',
    'warped_nylium',
    'crimson_nylium',
    'soul_soil',
    'soul_sand',
    'nether_bricks',
    'warped_planks',
    'crimson_planks',
]);

const PASSABLE_GROUND_PROPS = new Set([
    'pink_petals',
    'leaf_litter',
    'wildflowers',
    'short_grass',
    'tall_grass',
    'fern',
    'large_fern',
    'poppy',
    'dandelion',
    'cornflower',
    'oxeye_daisy',
    'red_mushroom',
    'brown_mushroom',
    'oak_pressure_plate',
    'warped_roots',
    'warped_fungus',
    'crimson_roots',
    'crimson_fungus',
]);

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function wrapAngle(a) {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
}

function lerpAngle(cur, target, alpha) {
    return cur + wrapAngle(target - cur) * clamp(alpha, 0, 1);
}

/** 轻量高质量 Mulberry32 随机发生器（未传 seed 时自动混入运行时熵，拒绝千篇一律循环） */
export function createActorRng(seed) {
    let s = Number.isFinite(seed)
        ? (seed >>> 0)
        : (((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
    if (s === 0) s = 0x6d2b79f5;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * 查询 VoxelWorld 在体素列 (bx, bz) 上围绕 baseY 的可落脚表面高度（单位：方块）
 * @returns {number|null} 不可通行（悬崖/水体/栅栏/浆果/建筑墙等）返回 null
 */
export function getWalkableSurfaceY(world, bx, baseY, bz, allowStep = 1) {
    if (!world) return baseY;
    const ix = Math.floor(bx);
    const iz = Math.floor(bz);
    if (ix < 1 || iz < 1 || ix >= world.sizeX - 1 || iz >= world.sizeZ - 1) return null;

    const minY = Math.max(1, Math.round(baseY) - allowStep);
    const maxY = Math.min(world.sizeY - 3, Math.round(baseY) + allowStep);
    let bestY = null;
    let bestDiff = Infinity;

    for (let sy = minY; sy <= maxY; sy++) {
        const ground = world.get(ix, sy - 1, iz);
        if (!ground || !WALKABLE_GROUND.has(ground.id)) continue;
        // 若下方是下半砖，则站立面为 sy - 0.5；草径为 sy - 1/16
        let topY = sy;
        if (ground.id.endsWith('_slab') && ground.p?.half !== 'top') {
            topY = sy - 0.5;
        } else if (ground.id === 'dirt_path') {
            topY = sy - 1 / 16;
        }
        const foot = world.get(ix, sy, iz);
        const head = world.get(ix, sy + 1, iz);
        const footOk = !foot || PASSABLE_GROUND_PROPS.has(foot.id);
        const headOk = !head || PASSABLE_GROUND_PROPS.has(head.id);
        if (!footOk || !headOk) continue;

        const diff = Math.abs(topY - baseY);
        if (diff < bestDiff) {
            bestDiff = diff;
            bestY = topY;
        }
    }
    return bestY;
}

/** 检查地面水平两点间路径是否畅通（采样步长 0.28 格，防止抄近路穿过栅栏/水槽/干草垛） */
export function isGroundPathClear(world, x0, y0, z0, x1, z1, bounds, allowedPred = null, allowStep = 1) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist / 0.28));
    let curY = y0;
    for (let i = 1; i <= steps; i++) {
        const f = i / steps;
        const px = x0 + (x1 - x0) * f;
        const pz = z0 + (z1 - z0) * f;
        if (bounds) {
            if (px < bounds.minX || px > bounds.maxX || pz < bounds.minZ || pz > bounds.maxZ) return false;
        }
        if (allowedPred && !allowedPred(px, pz)) return false;
        const ny = getWalkableSurfaceY(world, px, curY, pz, allowStep);
        if (ny === null || Math.abs(ny - curY) > allowStep + 0.05) return false;
        // 额外检查实体横向半径 0.26 格不紧贴实心墙体/栅栏/水
        if (world) {
            for (const [ox, oz] of [[0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24]]) {
                const cell = world.get(Math.floor(px + ox), Math.floor(ny + 0.15), Math.floor(pz + oz));
                if (cell && !PASSABLE_GROUND_PROPS.has(cell.id)) return false;
            }
        }
        curY = ny;
    }
    return true;
}

/** 检查飞行生物三维坐标点是否在玻璃罩内部且远离固体/树叶/水流/藤蔓 */
export function isAirPointClear(world, bx, by, bz, margin = 0.55) {
    const sx = world ? world.sizeX : 18;
    const sy = world ? world.sizeY : 18;
    const sz = world ? world.sizeZ : 18;
    if (bx < 1.15 || bx > sx - 1.15 || bz < 1.15 || bz > sz - 1.15 || by < 1.5 || by > sy - 2.9) return false;
    if (!world) return true;
    const minX = Math.floor(bx - margin);
    const maxX = Math.floor(bx + margin);
    const minY = Math.floor(by - margin);
    const maxY = Math.floor(by + margin);
    const minZ = Math.floor(bz - margin);
    const maxZ = Math.floor(bz + margin);
    for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
            for (let x = minX; x <= maxX; x++) {
                const c = world.get(x, y, z);
                if (c) return false;
            }
        }
    }
    return true;
}

/**
 * 轻量地面自主巡游 AI（鸡 / 村民 / 狼 共用，非循环随机状态机）
 * 内部全程以体素格（block）为单位进行物理步进，外部再乘 voxelScale 映射到世界坐标。
 */
export class GroundWanderBrain {
    constructor(opts = {}) {
        this.rng = createActorRng(opts.seed);
        this.world = opts.world || null;
        this.voxelScale = opts.voxelScale ?? 0.24;
        this.bx = opts.bx ?? 9;
        this.by = opts.by ?? 5;
        this.bz = opts.bz ?? 9;
        this.bounds = opts.bounds || { minX: 2, maxX: 16, minZ: 2, maxZ: 16 };
        this.allowedPred = typeof opts.allowedPred === 'function' ? opts.allowedPred : null;
        this.allowStep = opts.allowStep ?? 0;
        this.walkSpeed = opts.walkSpeed ?? 0.85; // 单位：格/秒
        this.turnSpeed = opts.turnSpeed ?? 5.2;  // 单位：弧度/秒
        this.idleRange = opts.idleRange || [1.4, 3.8];
        this.actionChance = opts.actionChance ?? 0.45;
        this.actionRange = opts.actionRange || [1.2, 2.4];
        this.peers = Array.isArray(opts.peers) ? opts.peers : null;
        this.peerDist = opts.peerDist ?? 1.05;

        const initY = getWalkableSurfaceY(this.world, this.bx, this.by, this.bz, this.allowStep);
        if (initY !== null) this.by = initY;

        this.yaw = opts.yaw ?? (this.rng() * Math.PI * 2 - Math.PI);
        this.targetYaw = this.yaw;
        this.headYaw = 0;
        this.targetHeadYaw = 0;
        this.speed = 0;
        this.stridePhase = this.rng() * Math.PI * 2;
        this.state = 'idle'; // 'idle' | 'walk' | 'action'
        this.timer = 0.4 + this.rng() * 1.4;
        this.actionTimer = 0;
        this.actionDuration = 1.6;
        this.actionVariant = 0;
        this.tx = this.bx;
        this.tz = this.bz;
        this.lastT = null;

        if (this.peers) this.peers.push(this);
    }

    _pickTarget() {
        const { minX, maxX, minZ, maxZ } = this.bounds;
        for (let attempt = 0; attempt < 24; attempt++) {
            const cx = minX + this.rng() * (maxX - minX);
            const cz = minZ + this.rng() * (maxZ - minZ);
            const dist = Math.hypot(cx - this.bx, cz - this.bz);
            if (dist < 0.85 || dist > 5.8) continue;

            // 避开同伴当前或目标位置
            let crowded = false;
            if (this.peers) {
                for (let i = 0; i < this.peers.length; i++) {
                    const p = this.peers[i];
                    if (p === this) continue;
                    if (Math.hypot(cx - p.bx, cz - p.bz) < this.peerDist) {
                        crowded = true;
                        break;
                    }
                }
            }
            if (crowded) continue;

            if (isGroundPathClear(this.world, this.bx, this.by, this.bz, cx, cz, this.bounds, this.allowedPred, this.allowStep)) {
                this.tx = cx;
                this.tz = cz;
                return true;
            }
        }
        return false;
    }

    step(t, dtArg) {
        const dt = Number.isFinite(dtArg) && dtArg > 0
            ? clamp(dtArg, 0.001, 0.08)
            : (this.lastT === null ? 0.016 : clamp(t - this.lastT, 0.001, 0.08));
        this.lastT = t;
        this.timer -= dt;

        if (this.state === 'walk') {
            let dx = this.tx - this.bx;
            let dz = this.tz - this.bz;
            const dist = Math.hypot(dx, dz);
            if (dist < 0.14 || this.timer <= 0) {
                // 到达目标，自然停下再进入张望或物种习性动作
                if (this.rng() < this.actionChance) {
                    this.state = 'action';
                    this.actionDuration = this.actionRange[0] + this.rng() * (this.actionRange[1] - this.actionRange[0]);
                    this.timer = this.actionDuration;
                    this.actionTimer = 0;
                    this.actionVariant = Math.floor(this.rng() * 3);
                } else {
                    this.state = 'idle';
                    this.timer = this.idleRange[0] + this.rng() * (this.idleRange[1] - this.idleRange[0]);
                    this.targetHeadYaw = (this.rng() - 0.5) * 1.1;
                }
            } else {
                // 同伴柔和避让（避免贴脸重叠）
                if (this.peers) {
                    for (let i = 0; i < this.peers.length; i++) {
                        const p = this.peers[i];
                        if (p === this) continue;
                        const sx = this.bx - p.bx;
                        const sz = this.bz - p.bz;
                        const sd = Math.hypot(sx, sz);
                        if (sd > 0.001 && sd < this.peerDist * 0.88) {
                            const push = (this.peerDist * 0.88 - sd) * 1.4;
                            dx += (sx / sd) * push;
                            dz += (sz / sd) * push;
                        }
                    }
                }
                const moveDir = Math.atan2(dx, dz);
                this.targetYaw = moveDir;
                this.yaw = lerpAngle(this.yaw, this.targetYaw, dt * this.turnSpeed);
                this.targetHeadYaw = clamp(wrapAngle(moveDir - this.yaw), -0.55, 0.55);

                const alignFactor = Math.max(0.18, Math.cos(wrapAngle(moveDir - this.yaw)));
                const brakeFactor = clamp(dist / 0.55, 0.25, 1.0);
                const desiredSpd = this.walkSpeed * alignFactor * brakeFactor;
                this.speed += (desiredSpd - this.speed) * clamp(dt * 8, 0, 1);

                const nx = this.bx + Math.sin(this.yaw) * this.speed * dt;
                const nz = this.bz + Math.cos(this.yaw) * this.speed * dt;
                const inBounds = nx >= this.bounds.minX && nx <= this.bounds.maxX
                    && nz >= this.bounds.minZ && nz <= this.bounds.maxZ
                    && (!this.allowedPred || this.allowedPred(nx, nz));
                const ny = inBounds ? getWalkableSurfaceY(this.world, nx, this.by, nz, this.allowStep) : null;
                if (ny !== null) {
                    this.bx = nx;
                    this.bz = nz;
                    this.by += (ny - this.by) * clamp(dt * 14, 0, 1);
                } else {
                    // 碰到微地形边界，立刻自然驻足重新选路
                    this.speed *= 0.2;
                    this.state = 'idle';
                    this.timer = 0.5 + this.rng() * 0.9;
                }
            }
        } else if (this.state === 'action') {
            this.speed *= Math.max(0, 1 - dt * 12);
            this.actionTimer += dt;
            if (this.timer <= 0) {
                this.state = 'idle';
                this.timer = 0.6 + this.rng() * 1.5;
                this.targetHeadYaw = (this.rng() - 0.5) * 1.0;
            }
        } else {
            // 'idle'
            this.speed *= Math.max(0, 1 - dt * 12);
            if (this.rng() < dt * 0.55) {
                this.targetHeadYaw = (this.rng() - 0.5) * 1.15;
            }
            if (this.timer <= 0) {
                const roll = this.rng();
                if (roll < 0.72 && this._pickTarget()) {
                    this.state = 'walk';
                    const estDist = Math.hypot(this.tx - this.bx, this.tz - this.bz);
                    this.timer = Math.max(2.5, (estDist / Math.max(0.25, this.walkSpeed)) * 2.2 + 1.5);
                } else if (roll < 0.92) {
                    this.state = 'action';
                    this.actionDuration = this.actionRange[0] + this.rng() * (this.actionRange[1] - this.actionRange[0]);
                    this.timer = this.actionDuration;
                    this.actionTimer = 0;
                    this.actionVariant = Math.floor(this.rng() * 3);
                } else {
                    this.timer = this.idleRange[0] + this.rng() * (this.idleRange[1] - this.idleRange[0]);
                    this.targetYaw = wrapAngle(this.yaw + (this.rng() - 0.5) * 1.6);
                }
            }
            this.yaw = lerpAngle(this.yaw, this.targetYaw, dt * (this.turnSpeed * 0.55));
        }

        this.headYaw += (this.targetHeadYaw - this.headYaw) * clamp(dt * 6.5, 0, 1);
        if (this.speed > 0.04) {
            this.stridePhase += this.speed * 7.8 * dt;
        }
        return dt;
    }

    toWorldPos() {
        const s = this.voxelScale;
        const cx = this.world ? this.world.sizeX * 0.5 : 9;
        const cz = this.world ? this.world.sizeZ * 0.5 : 9;
        return [(this.bx - cx) * s, this.by * s, (this.bz - cz) * s];
    }
}

/**
 * 轻量三维飞行自主 AI（蜜蜂 / 悦灵 共用：兴趣点随机造访 + 平滑三轴舵向 + 悬停驻留 + 体素避障）
 */
export class FlyingWanderBrain {
    constructor(opts = {}) {
        this.rng = createActorRng(opts.seed);
        this.world = opts.world || null;
        this.voxelScale = opts.voxelScale ?? 0.24;
        this.bx = opts.bx ?? 9;
        this.by = opts.by ?? 7.5;
        this.bz = opts.bz ?? 9;
        this.bounds = opts.bounds || { minX: 1.8, maxX: 16.2, minY: 5.8, maxY: 12.8, minZ: 1.8, maxZ: 16.2 };
        this.pois = Array.isArray(opts.pois) ? opts.pois : [];
        this.clearance = opts.clearance ?? 0.52;
        this.cruiseSpeed = opts.cruiseSpeed ?? 1.25; // 单位：格/秒
        this.bobAmp = opts.bobAmp ?? 0.14;           // 单位：方块！（严格按 voxelScale 换算，绝不暴跳！）
        this.bobFreq = opts.bobFreq ?? 2.3;
        this.hoverRange = opts.hoverRange || [1.6, 3.8];

        this.vx = 0;
        this.vy = 0;
        this.vz = 0;
        this.yaw = opts.yaw ?? (this.rng() * Math.PI * 2 - Math.PI);
        this.bank = 0;
        this.pitch = 0;
        this.state = 'hover'; // 'cruise' | 'hover'
        this.timer = 0.5 + this.rng() * 1.4;
        this.tx = this.bx;
        this.ty = this.by;
        this.tz = this.bz;
        this.lastPoiIdx = -1;
        this.phase = this.rng() * Math.PI * 2;
        this.lastT = null;
    }

    _pickTarget() {
        // 65% 概率造访场景兴趣点（蜂巢/花丛/睡莲/晶簇/清泉上空），35% 自由三维探索
        if (this.pois.length > 0 && this.rng() < 0.68) {
            for (let tries = 0; tries < 8; tries++) {
                const idx = Math.floor(this.rng() * this.pois.length);
                if (idx === this.lastPoiIdx && this.pois.length > 1) continue;
                const [px, py, pz] = this.pois[idx];
                const jx = px + (this.rng() - 0.5) * 0.7;
                const jy = py + (this.rng() - 0.5) * 0.45;
                const jz = pz + (this.rng() - 0.5) * 0.7;
                if (isAirPointClear(this.world, jx, jy, jz, this.clearance)) {
                    this.tx = jx;
                    this.ty = jy;
                    this.tz = jz;
                    this.lastPoiIdx = idx;
                    return true;
                }
            }
        }
        const b = this.bounds;
        for (let tries = 0; tries < 22; tries++) {
            const cx = b.minX + this.rng() * (b.maxX - b.minX);
            const cy = b.minY + this.rng() * (b.maxY - b.minY);
            const cz = b.minZ + this.rng() * (b.maxZ - b.minZ);
            const d = Math.hypot(cx - this.bx, cy - this.by, cz - this.bz);
            if (d < 1.1 || d > 7.5) continue;
            if (isAirPointClear(this.world, cx, cy, cz, this.clearance)) {
                this.tx = cx;
                this.ty = cy;
                this.tz = cz;
                return true;
            }
        }
        return false;
    }

    step(t, dtArg) {
        const dt = Number.isFinite(dtArg) && dtArg > 0
            ? clamp(dtArg, 0.001, 0.08)
            : (this.lastT === null ? 0.016 : clamp(t - this.lastT, 0.001, 0.08));
        this.lastT = t;
        this.timer -= dt;

        const b = this.bounds;
        let desVx = 0;
        let desVy = 0;
        let desVz = 0;

        if (this.state === 'cruise') {
            const dx = this.tx - this.bx;
            const dy = this.ty - this.by;
            const dz = this.tz - this.bz;
            const dist = Math.hypot(dx, dy, dz);
            if (dist < 0.35 || this.timer <= 0) {
                this.state = 'hover';
                this.timer = this.hoverRange[0] + this.rng() * (this.hoverRange[1] - this.hoverRange[0]);
            } else {
                const spd = this.cruiseSpeed * clamp(dist / 1.1, 0.28, 1.0);
                // 加入极轻的有机弧线侧偏，避免机械直线
                const sway = Math.sin(t * 1.4 + this.phase) * 0.22;
                const inv = 1 / dist;
                desVx = (dx * inv - dz * inv * sway * 0.4) * spd;
                desVy = dy * inv * spd * 0.85;
                desVz = (dz * inv + dx * inv * sway * 0.4) * spd;
            }
        } else {
            // 悬停采蜜 / 好奇端详：微幅漂浮并偶尔小角度环顾
            if (this.timer <= 0) {
                if (this._pickTarget()) {
                    this.state = 'cruise';
                    const d = Math.hypot(this.tx - this.bx, this.ty - this.by, this.tz - this.bz);
                    this.timer = Math.max(3.0, (d / Math.max(0.4, this.cruiseSpeed)) * 2.2 + 1.5);
                } else {
                    this.timer = 1.2 + this.rng() * 1.5;
                }
            }
        }

        // 平滑加速度过渡
        const accel = clamp(dt * 3.8, 0, 1);
        this.vx += (desVx - this.vx) * accel;
        this.vy += (desVy - this.vy) * accel;
        this.vz += (desVz - this.vz) * accel;

        const nx = clamp(this.bx + this.vx * dt, b.minX, b.maxX);
        const ny = clamp(this.by + this.vy * dt, b.minY, b.maxY);
        const nz = clamp(this.bz + this.vz * dt, b.minZ, b.maxZ);

        if (isAirPointClear(this.world, nx, ny, nz, this.clearance * 0.82)) {
            this.bx = nx;
            this.by = ny;
            this.bz = nz;
        } else {
            // 前方遇树冠/晶壁/瀑布：柔和减速回弹并重新规划航线
            this.vx *= -0.35;
            this.vy += 0.25;
            this.vz *= -0.35;
            this.state = 'hover';
            this.timer = 0.35 + this.rng() * 0.45;
        }

        const hSpd = Math.hypot(this.vx, this.vz);
        if (hSpd > 0.12) {
            const targetYaw = Math.atan2(this.vx, this.vz);
            const yawErr = wrapAngle(targetYaw - this.yaw);
            this.yaw = lerpAngle(this.yaw, targetYaw, dt * 4.2);
            this.bank += (clamp(-yawErr * 0.42, -0.32, 0.32) - this.bank) * clamp(dt * 5.0, 0, 1);
        } else {
            this.bank += (0 - this.bank) * clamp(dt * 4.0, 0, 1);
        }
        this.pitch += (clamp(-this.vy * 0.22, -0.24, 0.24) - this.pitch) * clamp(dt * 4.5, 0, 1);

        return dt;
    }

    toWorldPos(t) {
        const s = this.voxelScale;
        const cx = this.world ? this.world.sizeX * 0.5 : 9;
        const cz = this.world ? this.world.sizeZ * 0.5 : 9;
        const bob = Math.sin(t * this.bobFreq + this.phase) * this.bobAmp;
        return [(this.bx - cx) * s, (this.by + bob) * s, (this.bz - cz) * s];
    }
}

/**
 * 矿车轻量调度物理 AI（平缓加减速 + 洞口/东侧缓冲停靠 + 随机装卸停顿，绝无正弦钟摆感）
 */
export class RailCartBrain {
    constructor(opts = {}) {
        this.rng = createActorRng(opts.seed);
        this.minCoord = opts.minCoord ?? 5.1;
        this.maxCoord = opts.maxCoord ?? 14.9;
        this.pos = opts.startCoord ?? 9.2;
        this.vel = 0;
        this.maxSpeed = opts.maxSpeed ?? 1.48; // 格/秒
        this.accel = opts.accel ?? 1.25;       // 格/秒²
        this.target = this.maxCoord;
        this.state = 'move'; // 'move' | 'wait'
        this.waitTimer = 0;
        this.cruiseLimit = this.maxSpeed;
        this.lastT = null;
    }

    _pickNextStop() {
        const atWest = Math.abs(this.pos - this.minCoord) < 2.2;
        const atEast = Math.abs(this.pos - this.maxCoord) < 2.2;
        const mid = (this.minCoord + this.maxCoord) * 0.5;
        if (atWest) {
            this.target = this.rng() < 0.78 ? this.maxCoord : (mid + (this.rng() - 0.3) * 2.4);
        } else if (atEast) {
            this.target = this.rng() < 0.78 ? this.minCoord : (mid - (this.rng() - 0.3) * 2.4);
        } else {
            this.target = this.rng() < 0.5 ? this.minCoord : this.maxCoord;
        }
        this.cruiseLimit = this.maxSpeed * (0.78 + this.rng() * 0.34);
    }

    step(t, dtArg) {
        const dt = Number.isFinite(dtArg) && dtArg > 0
            ? clamp(dtArg, 0.001, 0.08)
            : (this.lastT === null ? 0.016 : clamp(t - this.lastT, 0.001, 0.08));
        this.lastT = t;

        if (this.state === 'wait') {
            this.vel *= Math.max(0, 1 - dt * 10);
            this.waitTimer -= dt;
            if (this.waitTimer <= 0) {
                this._pickNextStop();
                this.state = 'move';
            }
            return dt;
        }

        const delta = this.target - this.pos;
        const dist = Math.abs(delta);
        const dir = delta >= 0 ? 1 : -1;
        // 梯形平滑刹车距离 v² / (2a)
        const brakeSpd = Math.sqrt(Math.max(0, 2 * this.accel * dist));
        const desiredVel = dir * Math.min(this.cruiseLimit, brakeSpd);
        const maxDeltaV = this.accel * dt;
        this.vel += clamp(desiredVel - this.vel, -maxDeltaV, maxDeltaV);
        this.pos = clamp(this.pos + this.vel * dt, this.minCoord, this.maxCoord);

        if (dist < 0.06 && Math.abs(this.vel) < 0.14) {
            this.pos = this.target;
            this.vel = 0;
            this.state = 'wait';
            this.waitTimer = 1.4 + this.rng() * 2.6;
        }
        return dt;
    }
}

/* ============================================================
 * 标准 Mojang 实体 UV 几何构建器（已校准 +X/-X 侧面朝向，正面 +Z 朝前）
 * ============================================================ */

/**
 * 标准 Minecraft Box-UV 展开映射（局部 +Z 为正脸，-Z 为背面，+X 为实体左侧，-X 为实体右侧）
 * Three.js BoxGeometry 面序：0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z
 */
export function createMcBox(w, h, d, texW, texH, u, v, unit = 1 / 16) {
    const geo = new THREE.BoxGeometry(w * unit, h * unit, d * unit);
    const uvAttr = geo.attributes.uv;

    const setFaceUV = (faceIdx, x0, y0, x1, y1) => {
        const u0 = x0 / texW;
        const u1 = x1 / texW;
        const v1 = 1.0 - y0 / texH;
        const v0 = 1.0 - y1 / texH;
        const base = faceIdx * 4;
        uvAttr.setXY(base + 0, u0, v1);
        uvAttr.setXY(base + 1, u1, v1);
        uvAttr.setXY(base + 2, u0, v0);
        uvAttr.setXY(base + 3, u1, v0);
    };

    // 围绕四周无缝展开：-X([u..u+d]) -> +Z Front([u+d..u+d+w]) -> +X([u+d+w..u+2d+w]) -> -Z Back([u+2d+w..u+2d+2w])
    setFaceUV(0, u + d + w, v + d, u + 2 * d + w, v + d + h);         // +X (Left side, +Z on left edge)
    setFaceUV(1, u, v + d, u + d, v + d + h);                         // -X (Right side, +Z on right edge)
    setFaceUV(2, u + d, v, u + d + w, v + d);                         // +Y (Top, -Z at top, +Z at bottom)
    setFaceUV(3, u + d + w, v + d, u + d + 2 * w, v);                 // -Y (Bottom, +Z aligns seamlessly)
    setFaceUV(4, u + d, v + d, u + d + w, v + d + h);                 // +Z (Front / Face)
    setFaceUV(5, u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h); // -Z (Back)

    uvAttr.needsUpdate = true;
    return geo;
}

/** 精确裁剪原版实体贴图中单个像素矩形的薄面片（专供蜜蜂/悦灵透明翅翼与细节贴片） */
function createUvPlane(w, h, texW, texH, x0, y0, pw, ph, unit = 1 / 16, opts = {}) {
    const geo = new THREE.PlaneGeometry(w * unit, h * unit);
    const uvAttr = geo.attributes.uv;
    let u0 = x0 / texW;
    let u1 = (x0 + pw) / texW;
    let v1 = 1.0 - y0 / texH;
    let v0 = 1.0 - (y0 + ph) / texH;
    if (opts.flipX) [u0, u1] = [u1, u0];
    if (opts.flipY) [v0, v1] = [v1, v0];
    uvAttr.setXY(0, u0, v1);
    uvAttr.setXY(1, u1, v1);
    uvAttr.setXY(2, u0, v0);
    uvAttr.setXY(3, u1, v0);
    uvAttr.needsUpdate = true;
    return geo;
}

function makeMat(tex, extra = {}) {
    return new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.85,
        metalness: 0.04,
        alphaTest: 0.4,
        ...extra,
    });
}

const _compositeTexCache = new Map();
/** 将底层皮肤与服饰贴图按原版像素级 Alpha 合成，避免手臂/手腕双层膨胀盒穿模露缝 */
function compositeEntityTextures(key, baseTex, overlayTex) {
    if (_compositeTexCache.has(key)) return _compositeTexCache.get(key);
    if (typeof document === 'undefined' || !baseTex?.image || !overlayTex?.image) return baseTex;
    const w = baseTex.image.width || 64;
    const h = baseTex.image.height || 64;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(baseTex.image, 0, 0, w, h);
    ctx.drawImage(overlayTex.image, 0, 0, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    _compositeTexCache.set(key, tex);
    return tex;
}

/** 活体生物贴地柔和接触阴影（随角色 60fps 丝滑移动，避免静态阴影贴图残留鬼影或周期性重绘频闪） */
function createContactShadow(radius = 0.34, opacity = 0.32) {
    const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        uniforms: { uOp: { value: opacity } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform float uOp; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.15, d) * uOp; gl_FragColor = vec4(0.02, 0.03, 0.05, a); }',
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
    m.rotation.x = -Math.PI * 0.5;
    m.position.y = 0.03;
    m.renderOrder = 1;
    return m;
}

/* ============================================================
 * 1. 原版鸡（Chicken — 温带白羽 / 暖黄羽，真实 6×8×6 旋转躯干 + 髋部枢轴 + 自主啄食 AI）
 * ============================================================ */
export async function createChickenActor(variant = 'temperate', opts = {}) {
    const tex = await loadEntityTexture(variant === 'warm' ? 'chicken_warm.png' : 'chicken_temperate.png');
    const mat = makeMat(tex);
    const root = new THREE.Group();
    const u = 1 / 16;

    const bodyRig = new THREE.Group();
    root.add(bodyRig);

    // 原版鸡躯干 6×8×6 绕 X 轴旋转 90°，羽毛与腹部 UV 严格贴合
    const body = new THREE.Mesh(createMcBox(6, 8, 6, 64, 32, 0, 9), mat);
    body.rotation.x = Math.PI * 0.5;
    body.position.set(0, 8 * u, 0);
    bodyRig.add(body);
    root.add(createContactShadow(0.32, 0.30));

    // 颈部枢纽（点头啄食与左顾右盼）
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 9.2 * u, 3.6 * u);
    const head = new THREE.Mesh(createMcBox(4, 6, 3, 64, 32, 0, 0), mat);
    head.position.set(0, 2.4 * u, 0.5 * u);
    headPivot.add(head);

    const beak = new THREE.Mesh(createMcBox(4, 2, 2, 64, 32, 14, 0), mat);
    beak.position.set(0, 2.0 * u, 2.8 * u);
    headPivot.add(beak);

    const wattle = new THREE.Mesh(createMcBox(2, 2, 2, 64, 32, 14, 4), mat);
    wattle.position.set(0, 0.4 * u, 2.3 * u);
    headPivot.add(wattle);
    bodyRig.add(headPivot);

    // 翼根枢轴双翅
    const wingL = new THREE.Group();
    wingL.position.set(3.05 * u, 10.6 * u, 0);
    const wingLM = new THREE.Mesh(createMcBox(1, 4, 6, 64, 32, 24, 13), mat);
    wingLM.position.set(0.5 * u, -2 * u, 0);
    wingL.add(wingLM);
    bodyRig.add(wingL);

    const wingR = new THREE.Group();
    wingR.position.set(-3.05 * u, 10.6 * u, 0);
    const wingRM = new THREE.Mesh(createMcBox(1, 4, 6, 64, 32, 24, 13), mat);
    wingRM.position.set(-0.5 * u, -2 * u, 0);
    wingR.add(wingRM);
    bodyRig.add(wingR);

    // 髋部枢轴双腿（原版贴图单像素胫骨在微缩视角下易被透明裁剪，改为立体明黄胫骨 + 精确三趾脚掌，360° 清晰可见！）
    const footColor = variant === 'warm' ? 0xd99b38 : 0xe4b84a;
    const footMat = new THREE.MeshStandardMaterial({ color: footColor, roughness: 0.78, metalness: 0.04 });
    const buildLeg = (sx) => {
        const piv = new THREE.Group();
        piv.position.set(sx * u, 5.0 * u, 0.4 * u);
        // 细长立柱胫骨（1.2×4.6×1.2 MC 像素）
        const shank = new THREE.Mesh(new THREE.BoxGeometry(1.2 * u, 4.6 * u, 1.2 * u), footMat);
        shank.position.set(0, -2.3 * u, 0);
        // 脚掌与三根明黄小爪（稳稳贴合 y=0）
        const heel = new THREE.Mesh(new THREE.BoxGeometry(1.6 * u, 0.75 * u, 1.6 * u), footMat);
        heel.position.set(0, -4.62 * u, 0.4 * u);
        const toeMid = new THREE.Mesh(new THREE.BoxGeometry(0.9 * u, 0.65 * u, 2.2 * u), footMat);
        toeMid.position.set(0, -4.66 * u, 1.45 * u);
        const toeL = new THREE.Mesh(new THREE.BoxGeometry(0.85 * u, 0.65 * u, 1.9 * u), footMat);
        toeL.position.set(0.95 * u, -4.66 * u, 1.2 * u);
        toeL.rotation.y = 0.28;
        const toeR = new THREE.Mesh(new THREE.BoxGeometry(0.85 * u, 0.65 * u, 1.9 * u), footMat);
        toeR.position.set(-0.95 * u, -4.66 * u, 1.2 * u);
        toeR.rotation.y = -0.28;
        piv.add(shank, heel, toeMid, toeL, toeR);
        return piv;
    };
    const legLPivot = buildLeg(1.55);
    const legRPivot = buildLeg(-1.55);
    root.add(legLPivot, legRPivot);

    const brain = new GroundWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 6.5,
        by: opts.by ?? 5.0,
        bz: opts.bz ?? 10.5,
        bounds: opts.bounds || { minX: 3.4, maxX: 11.4, minZ: 7.4, maxZ: 13.4 },
        allowedPred: opts.allowedPred,
        allowStep: opts.allowStep ?? 0,
        walkSpeed: opts.walkSpeed ?? 0.88,
        turnSpeed: 5.8,
        idleRange: [1.3, 3.4],
        actionChance: 0.62,
        actionRange: [1.3, 2.3],
        peers: opts.peers,
        peerDist: 1.05,
        seed: opts.seed,
    });

    const p0 = brain.toWorldPos();
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, audio, dt) {
            brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos();

            // 物种习性动作：停立双啄食（variant 0/1）或轻快小跳拍翅（variant 2）
            let hopY = 0;
            let peckPitch = 0;
            let flapAngle = 0;
            if (brain.state === 'action') {
                const prog = clamp(brain.actionTimer / Math.max(0.1, brain.actionDuration), 0, 1);
                if (brain.actionVariant < 2) {
                    // 真实小鸡双击啄食节奏
                    const p1 = Math.sin(clamp(prog * 3.2, 0, 1) * Math.PI);
                    const p2 = Math.sin(clamp((prog - 0.38) * 3.4, 0, 1) * Math.PI);
                    peckPitch = Math.max(p1, p2) * 0.72;
                    bodyRig.rotation.x = peckPitch * 0.22;
                } else {
                    // 可爱原地轻跳 + 快速扑翅
                    const jumpP = Math.sin(clamp(prog * 1.6, 0, 1) * Math.PI);
                    hopY = jumpP * 0.28 * brain.voxelScale;
                    flapAngle = jumpP * (0.55 + Math.abs(Math.sin(t * 28)) * 0.45);
                    bodyRig.rotation.x = -jumpP * 0.14;
                }
            } else {
                bodyRig.rotation.x *= 0.85;
            }

            const speedRatio = clamp(brain.speed / Math.max(0.1, brain.walkSpeed), 0, 1);
            const stepBob = Math.abs(Math.sin(brain.stridePhase)) * 0.045 * speedRatio * brain.voxelScale;
            root.position.set(wx, wy + hopY + stepBob, wz);
            root.rotation.y = brain.yaw;

            // 腿部摆幅严格与移动速度绑定（站立/啄食时腿稳稳踏地）
            const legSwing = Math.sin(brain.stridePhase) * 0.52 * speedRatio;
            legLPivot.rotation.x = legSwing;
            legRPivot.rotation.x = -legSwing;

            // 走路时轻微伸脖律动，静止时自然四处张望
            headPivot.rotation.y = brain.headYaw;
            headPivot.rotation.x = peckPitch + Math.sin(brain.stridePhase * 2) * 0.08 * speedRatio;

            const audioFlap = (audio?.bass || 0) * 0.14;
            const wingAng = flapAngle + audioFlap;
            wingL.rotation.z = wingAng;
            wingR.rotation.z = -wingAng;
        },
    };
}

/* ============================================================
 * 2. 原版蜜蜂（Bee — 精确双翼 UV 裁剪 + 触角/六足 + 三维自主采蜜避障 AI）
 * ============================================================ */
export async function createBeeActor(opts = {}) {
    const tex = await loadEntityTexture('bee.png');
    const mat = makeMat(tex);
    const wingMat = makeMat(tex, {
        transparent: true,
        opacity: 0.86,
        alphaTest: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2f211b, roughness: 0.85 });
    const root = new THREE.Group();
    const u = 1 / 16;

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const body = new THREE.Mesh(createMcBox(7, 7, 10, 64, 64, 0, 0), mat);
    bodyGroup.add(body);

    // 精确裁剪 bee.png 翅膀像素区：wingR=(6,18,9x6) 贴右侧(-X)，wingL=(15,24,9x6) 贴左侧(+X)
    const wingLPivot = new THREE.Group();
    wingLPivot.position.set(1.5 * u, 3.65 * u, -0.4 * u);
    const wingLM = new THREE.Mesh(createUvPlane(9, 6, 64, 64, 15, 24, 9, 6, u), wingMat);
    wingLM.rotation.x = -Math.PI * 0.5;
    wingLM.position.set(4.5 * u, 0, 0);
    wingLPivot.add(wingLM);

    const wingRPivot = new THREE.Group();
    wingRPivot.position.set(-1.5 * u, 3.65 * u, -0.4 * u);
    const wingRM = new THREE.Mesh(createUvPlane(9, 6, 64, 64, 6, 18, 9, 6, u), wingMat);
    wingRM.rotation.x = -Math.PI * 0.5;
    wingRM.position.set(-4.5 * u, 0, 0);
    wingRPivot.add(wingRM);
    bodyGroup.add(wingLPivot, wingRPivot);

    // 额前两根细触角
    const antGeo = new THREE.BoxGeometry(0.7 * u, 0.7 * u, 2.4 * u);
    const antL = new THREE.Mesh(antGeo, darkMat);
    antL.position.set(1.8 * u, 1.8 * u, 6.0 * u);
    antL.rotation.x = -0.25;
    const antR = new THREE.Mesh(antGeo, darkMat);
    antR.position.set(-1.8 * u, 1.8 * u, 6.0 * u);
    antR.rotation.x = -0.25;
    bodyGroup.add(antL, antR);

    // 腹下 3 对纤足
    const legsGroup = new THREE.Group();
    const legGeo = new THREE.BoxGeometry(0.75 * u, 1.8 * u, 0.75 * u);
    for (const lz of [2.2, 0.0, -2.2]) {
        for (const lx of [-2.0, 2.0]) {
            const leg = new THREE.Mesh(legGeo, darkMat);
            leg.position.set(lx * u, -4.3 * u, lz * u);
            legsGroup.add(leg);
        }
    }
    bodyGroup.add(legsGroup);

    const brain = new FlyingWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 14.0,
        by: opts.by ?? 7.4,
        bz: opts.bz ?? 10.5,
        bounds: opts.bounds || { minX: 2.2, maxX: 16.0, minY: 6.2, maxY: 10.2, minZ: 2.2, maxZ: 16.0 },
        pois: opts.pois || [],
        clearance: opts.clearance ?? 0.55,
        cruiseSpeed: opts.cruiseSpeed ?? 1.28,
        bobAmp: 0.14, // 严格以方块为单位（0.14 格温柔浮沉，彻底修复先前 ±1.46 格暴跳 bug！）
        bobFreq: 2.8,
        hoverRange: [1.8, 4.0],
        seed: opts.seed,
    });

    const p0 = brain.toWorldPos(0);
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, _audio, dt) {
            brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos(t);
            root.position.set(wx, wy, wz);
            root.rotation.y = brain.yaw;
            bodyGroup.rotation.z = brain.bank;
            bodyGroup.rotation.x = brain.pitch + (brain.state === 'hover' ? 0.08 : 0.16);
            legsGroup.rotation.x = -0.18 - Math.hypot(brain.vx, brain.vz) * 0.18;

            // 高频真实翼振（绕翼根轴扇动）
            const buzz = Math.sin(t * 48 + brain.phase) * 0.58;
            wingLPivot.rotation.z = 0.18 + buzz;
            wingRPivot.rotation.z = -0.18 - buzz;
        },
    };
}

/* ============================================================
 * 3. 原版悦灵（Allay — 双层发光长袍 + 悬垂双臂 + 精确透明翼 UV + 晶窟自主滑翔 AI）
 * ============================================================ */
export async function createAllayActor(opts = {}) {
    const tex = await loadEntityTexture('allay.png');
    const mat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color(0x38bdf8),
        emissiveMap: tex,
        emissiveIntensity: 0.42,
        transparent: true,
        opacity: 0.96,
        roughness: 0.34,
        alphaTest: 0.2,
    });
    const robeMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color(0x38bdf8),
        emissiveMap: tex,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.88,
        roughness: 0.36,
        alphaTest: 0.12,
        side: THREE.DoubleSide,
    });
    const wingMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color(0x67e8f9),
        emissiveMap: tex,
        emissiveIntensity: 0.72,
        roughness: 0.28,
        transparent: true,
        opacity: 0.92,
        alphaTest: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
    });

    const root = new THREE.Group();
    const bodyRig = new THREE.Group();
    root.add(bodyRig);
    const u = 1 / 16;

    // 头部枢纽（可好奇歪头）
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 6.2 * u, 0);
    const head = new THREE.Mesh(createMcBox(5, 5, 5, 32, 32, 0, 0), mat);
    head.position.set(0, 2.5 * u, 0);
    headPivot.add(head);
    bodyRig.add(headPivot);

    // 内躯干 3×4×2 + 外悬飘蓝纱 3×5×2
    const torso = new THREE.Mesh(createMcBox(3, 4, 2, 32, 32, 0, 10), mat);
    torso.position.set(0, 4.0 * u, 0);
    const robe = new THREE.Mesh(createMcBox(3.25, 5.1, 2.25, 32, 32, 0, 16), robeMat);
    robe.position.set(0, 3.2 * u, 0);
    bodyRig.add(torso, robe);

    // 灵动双臂（自然前伸仿佛捧着音符）
    const armLPivot = new THREE.Group();
    armLPivot.position.set(1.85 * u, 5.6 * u, 0);
    const armLM = new THREE.Mesh(createMcBox(1, 4, 2, 32, 32, 23, 6), mat);
    armLM.position.set(0.35 * u, -1.7 * u, 0);
    armLPivot.add(armLM);

    const armRPivot = new THREE.Group();
    armRPivot.position.set(-1.85 * u, 5.6 * u, 0);
    const armRM = new THREE.Mesh(createMcBox(1, 4, 2, 32, 32, 23, 0), mat);
    armRM.position.set(-0.35 * u, -1.7 * u, 0);
    armRPivot.add(armRM);
    bodyRig.add(armLPivot, armRPivot);

    // 精确裁剪 allay.png 翼片 (16,22,8×5)，以翼根贴背脊向后外展
    const wingLPivot = new THREE.Group();
    wingLPivot.position.set(0.55 * u, 5.3 * u, -1.1 * u);
    const wingLM = new THREE.Mesh(createUvPlane(8.5, 5.5, 32, 32, 16, 22, 8, 5, u, { flipX: true }), wingMat);
    wingLM.position.set(4.25 * u, -0.3 * u, 0);
    wingLPivot.add(wingLM);

    const wingRPivot = new THREE.Group();
    wingRPivot.position.set(-0.55 * u, 5.3 * u, -1.1 * u);
    const wingRM = new THREE.Mesh(createUvPlane(8.5, 5.5, 32, 32, 16, 22, 8, 5, u, { flipX: false }), wingMat);
    wingRM.position.set(-4.25 * u, -0.3 * u, 0);
    wingRPivot.add(wingRM);
    bodyRig.add(wingLPivot, wingRPivot);

    const brain = new FlyingWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 8.2,
        by: opts.by ?? 8.4,
        bz: opts.bz ?? 9.2,
        bounds: opts.bounds || { minX: 4.5, maxX: 15.2, minY: 5.5, maxY: 12.2, minZ: 5.0, maxZ: 15.2 },
        pois: opts.pois || [],
        clearance: opts.clearance ?? 0.65,
        cruiseSpeed: opts.cruiseSpeed ?? 1.05,
        bobAmp: 0.18, // 严格按 voxelScale 换算（±0.18 格轻盈悬浮）
        bobFreq: 2.0,
        hoverRange: [1.8, 3.8],
        seed: opts.seed,
    });

    const p0 = brain.toWorldPos(0);
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, audio, dt) {
            brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos(t);
            root.position.set(wx, wy, wz);
            root.rotation.y = brain.yaw;

            const hSpd = Math.hypot(brain.vx, brain.vz);
            bodyRig.rotation.x = 0.12 + hSpd * 0.18;
            bodyRig.rotation.z = brain.bank * 0.85;

            // 悬停时好奇歪头并随音乐节拍轻快起舞
            const curiousTilt = brain.state === 'hover' ? Math.sin(t * 1.4 + brain.phase) * 0.22 : 0;
            headPivot.rotation.z = curiousTilt;
            headPivot.rotation.x = -bodyRig.rotation.x * 0.5;

            const armLift = -0.58 + Math.sin(t * 3.2 + brain.phase) * 0.10 - (audio?.mid || 0) * 0.18;
            armLPivot.rotation.x = armLift;
            armRPivot.rotation.x = armLift;

            const beat = (audio?.mid || 0) * 0.24;
            mat.emissiveIntensity = 0.42 + Math.sin(t * 2.8 + brain.phase) * 0.08 + beat;
            wingMat.emissiveIntensity = 0.68 + Math.sin(t * 3.5 + brain.phase) * 0.12 + beat;

            const flap = Math.sin(t * 15 + brain.phase) * 0.52;
            wingLPivot.rotation.y = -0.62 + flap;
            wingRPivot.rotation.y = 0.62 - flap;
        },
    };
}

/* ============================================================
 * 4. 原版铁质矿车（Minecart — 修复 20×16×2 车底 UV 越界 + 真实梯形加减速调度 AI）
 * ============================================================ */
export async function createMinecartActor(opts = {}) {
    const tex = await loadEntityTexture('minecart.png');
    const mat = makeMat(tex, {
        roughness: 0.38,
        metalness: 0.48,
        envMapIntensity: 1.55,
    });
    const root = new THREE.Group();
    const u = 1 / 16;

    // 100% 校验自 minecart.png (64×32)：车底 20×16×2 绕 X 轴旋转 90°（UV 0..44 × 10..28 零越界！）
    const floor = new THREE.Mesh(createMcBox(20, 16, 2, 64, 32, 0, 10), mat);
    floor.rotation.x = Math.PI * 0.5;
    floor.position.set(0, 1.8 * u, 0);

    // 前后长壁 18×8×2（沿 X 方向，UV 0..40 × 0..10）
    const sideN = new THREE.Mesh(createMcBox(18, 8, 2, 64, 32, 0, 0), mat);
    sideN.position.set(0, 6.2 * u, -7 * u);
    const sideS = new THREE.Mesh(createMcBox(18, 8, 2, 64, 32, 0, 0), mat);
    sideS.position.set(0, 6.2 * u, 7 * u);

    // 左右端壁 16×8×2（沿 Z 方向，UV 0..36 × 0..10）
    const endW = new THREE.Mesh(createMcBox(16, 8, 2, 64, 32, 0, 0), mat);
    endW.rotation.y = Math.PI * 0.5;
    endW.position.set(-9 * u, 6.2 * u, 0);
    const endE = new THREE.Mesh(createMcBox(16, 8, 2, 64, 32, 0, 0), mat);
    endE.rotation.y = Math.PI * 0.5;
    endE.position.set(9 * u, 6.2 * u, 0);

    for (const p of [floor, sideN, sideS, endW, endE]) {
        p.receiveShadow = true;
        root.add(p);
    }
    root.add(createContactShadow(0.68, 0.34));

    // 车斗内装载原煤 + 金矿 + 微光钻石碎晶
    const coalMat = new THREE.MeshStandardMaterial({ color: 0x323846, roughness: 0.84 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf4c44e, emissive: 0x7c4a08, emissiveIntensity: 0.35, roughness: 0.36, metalness: 0.68 });
    const diaMat = new THREE.MeshStandardMaterial({ color: 0x5eead4, emissive: 0x22d3ee, emissiveIntensity: 0.45, roughness: 0.22, metalness: 0.35 });
    const ore1 = new THREE.Mesh(new THREE.BoxGeometry(5.0 * u, 4.2 * u, 5.0 * u), coalMat);
    ore1.position.set(-2.6 * u, 5.0 * u, 1.4 * u);
    ore1.rotation.y = 0.32;
    const ore2 = new THREE.Mesh(new THREE.BoxGeometry(4.4 * u, 4.6 * u, 4.4 * u), goldMat);
    ore2.position.set(2.8 * u, 5.2 * u, -1.2 * u);
    ore2.rotation.y = -0.45;
    const ore3 = new THREE.Mesh(new THREE.BoxGeometry(3.0 * u, 3.2 * u, 3.0 * u), diaMat);
    ore3.position.set(0.2 * u, 4.6 * u, -2.0 * u);
    ore3.rotation.set(0.2, 0.7, 0.15);
    root.add(ore1, ore2, ore3);

    const axis = opts.axis || 'x';
    const voxelScale = opts.voxelScale ?? 0.24;
    const trackY = (opts.by ?? 3.05) * voxelScale;
    const fixedCoord = ((opts.fixedCoord ?? 10.5) - 9) * voxelScale;
    if (axis === 'z') root.rotation.y = Math.PI * 0.5;

    const brain = new RailCartBrain({
        minCoord: opts.minCoord ?? 5.1,
        maxCoord: opts.maxCoord ?? 14.9,
        startCoord: opts.startCoord ?? 9.2,
        maxSpeed: opts.maxSpeed ?? 1.48,
        accel: opts.accel ?? 1.25,
        seed: opts.seed,
    });

    const syncPos = (t) => {
        const speedNorm = clamp(Math.abs(brain.vel) / Math.max(0.1, brain.maxSpeed), 0, 1);
        // 仅在真正滑行时产生极细微的铁轨接缝震动（停靠时完全稳固，绝不悬浮离轨！）
        const railRattle = Math.sin(t * 28) * 0.0022 * speedNorm;
        const mainWorld = (brain.pos - 9) * voxelScale;
        root.position.set(
            axis === 'x' ? mainWorld : fixedCoord,
            trackY + Math.abs(railRattle),
            axis === 'z' ? mainWorld : fixedCoord
        );
        root.rotation.z = axis === 'x' ? Math.sin(t * 16) * 0.012 * speedNorm : 0;
        root.rotation.x = axis === 'z' ? Math.sin(t * 16) * 0.012 * speedNorm : 0;
    };
    syncPos(0);

    return {
        mesh: root,
        brain,
        update(t, _audio, dt) {
            brain.step(t, dt);
            syncPos(t);
        },
    };
}

/* ============================================================
 * 5. 原版三花猫（Cat — 完整坐姿四肢/双色尖耳/口鼻/双节 articulated 尾巴 + 非循环猫系状态机）
 * ============================================================ */
export async function createCatActor(opts = {}) {
    const tex = await loadEntityTexture('cat_calico.png');
    const mat = makeMat(tex);
    const root = new THREE.Group();
    const u = 1 / 16;

    const rng = createActorRng(opts.seed);
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    // 原版猫身 4×16×6 绕 X 轴呈优雅坐姿前倾
    const body = new THREE.Mesh(createMcBox(4, 16, 6, 64, 32, 20, 0), mat);
    body.rotation.x = Math.PI * 0.5 - 0.68;
    body.position.set(0, 6.2 * u, -0.4 * u);
    body.castShadow = true;
    bodyGroup.add(body);

    // 头部枢纽（含口鼻 + 左右独立可动三花尖耳）
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 11.2 * u, 3.6 * u);
    const head = new THREE.Mesh(createMcBox(5, 4, 5, 64, 32, 0, 0), mat);
    head.position.set(0, 0.8 * u, 0.4 * u);
    head.castShadow = true;
    headPivot.add(head);

    const nose = new THREE.Mesh(createMcBox(3, 2, 2, 64, 32, 0, 24), mat);
    nose.position.set(0, -0.3 * u, 3.3 * u);
    headPivot.add(nose);

    const earLPivot = new THREE.Group();
    earLPivot.position.set(1.5 * u, 2.8 * u, 0.4 * u);
    const earL = new THREE.Mesh(createMcBox(1, 1, 2, 64, 32, 0, 10), mat);
    earL.position.set(0, 0.5 * u, 0);
    earLPivot.add(earL);

    const earRPivot = new THREE.Group();
    earRPivot.position.set(-1.5 * u, 2.8 * u, 0.4 * u);
    const earR = new THREE.Mesh(createMcBox(1, 1, 2, 64, 32, 6, 10), mat);
    earR.position.set(0, 0.5 * u, 0);
    earRPivot.add(earR);
    headPivot.add(earLPivot, earRPivot);
    bodyGroup.add(headPivot);

    // 前爪直立落于地面 y=0，后腿蜷坐收拢贴地
    const fLegGeo = createMcBox(2, 10, 2, 64, 32, 40, 0);
    const fLegL = new THREE.Mesh(fLegGeo, mat);
    fLegL.position.set(1.25 * u, 4.9 * u, 3.2 * u);
    fLegL.rotation.x = -0.14;
    const fLegR = new THREE.Mesh(fLegGeo, mat);
    fLegR.position.set(-1.25 * u, 4.9 * u, 3.2 * u);
    fLegR.rotation.x = -0.14;

    const bLegGeo = createMcBox(2, 6, 2, 64, 32, 8, 13);
    const bLegL = new THREE.Mesh(bLegGeo, mat);
    bLegL.position.set(1.6 * u, 1.3 * u, -2.8 * u);
    bLegL.rotation.x = -Math.PI * 0.42;
    const bLegR = new THREE.Mesh(bLegGeo, mat);
    bLegR.position.set(-1.6 * u, 1.3 * u, -2.8 * u);
    bLegR.rotation.x = -Math.PI * 0.42;
    root.add(fLegL, fLegR, bLegL, bLegR);

    // 双节关节猫尾（精确锚定于坐姿猫臀 -Z 后方，自然微翘并柔和轻摆，绝不穿腹！）
    const tail1Pivot = new THREE.Group();
    tail1Pivot.position.set(0, 2.4 * u, -5.8 * u);
    const tail1 = new THREE.Mesh(createMcBox(1, 8, 1, 64, 32, 0, 15), mat);
    tail1.position.set(0, -4.0 * u, 0);
    tail1Pivot.add(tail1);

    const tail2Pivot = new THREE.Group();
    tail2Pivot.position.set(0, -7.8 * u, 0);
    const tail2 = new THREE.Mesh(createMcBox(1, 8, 1, 64, 32, 4, 15), mat);
    tail2.position.set(0, -4.0 * u, 0);
    tail2Pivot.add(tail2);
    tail1Pivot.add(tail2Pivot);
    root.add(tail1Pivot);

    const voxelScale = opts.voxelScale ?? 0.24;
    const cx = opts.cx ?? (opts.world ? opts.world.sizeX * 0.5 : 9);
    const cz = opts.cz ?? (opts.world ? opts.world.sizeZ * 0.5 : 9);
    if (Number.isFinite(opts.bx)) {
        root.position.set((opts.bx - cx) * voxelScale, (opts.by ?? 5.0) * voxelScale, (opts.bz - cz) * voxelScale);
    } else {
        root.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
    }
    root.rotation.y = opts.rotY || 0;

    // 轻量非循环猫系心情状态机（打盹 / 好奇观望 / 抖耳 / 轻摇尾）
    let mode = 'nap';
    let timer = 1.8 + rng() * 2.5;
    let targetHeadY = 0;
    let targetHeadX = 0.14;
    let targetHeadZ = 0;
    let earTwitchL = 0;
    let earTwitchR = 0;
    let tailEnergy = 0.45;
    let tailPhase = rng() * Math.PI * 2;
    let lastT = null;

    return {
        mesh: root,
        update(t, audio, dtArg) {
            const dt = Number.isFinite(dtArg) && dtArg > 0
                ? clamp(dtArg, 0.001, 0.08)
                : (lastT === null ? 0.016 : clamp(t - lastT, 0.001, 0.08));
            lastT = t;
            timer -= dt;

            if (timer <= 0) {
                const roll = rng();
                if (roll < 0.35) {
                    mode = 'nap';
                    timer = 2.4 + rng() * 3.2;
                    targetHeadY = (rng() - 0.5) * 0.25;
                    targetHeadX = 0.16 + rng() * 0.08;
                    targetHeadZ = (rng() - 0.5) * 0.10;
                    tailEnergy = 0.32;
                } else if (roll < 0.80) {
                    mode = 'curious';
                    timer = 1.6 + rng() * 2.4;
                    targetHeadY = (rng() - 0.5) * 1.15;
                    targetHeadX = -0.14 + rng() * 0.22;
                    targetHeadZ = (rng() - 0.5) * 0.18;
                    tailEnergy = 0.65;
                } else {
                    mode = 'alert';
                    timer = 1.2 + rng() * 1.8;
                    targetHeadY = (rng() - 0.5) * 0.8;
                    targetHeadX = -0.18;
                    targetHeadZ = (rng() - 0.5) * 0.14;
                    tailEnergy = 0.95;
                }
            }

            // 随机抖耳（或被音频低音轻触）
            if (earTwitchL <= 0 && rng() < dt * (mode === 'alert' ? 0.9 : 0.32)) earTwitchL = 1.0;
            if (earTwitchR <= 0 && rng() < dt * (mode === 'alert' ? 0.9 : 0.28)) earTwitchR = 1.0;
            earTwitchL = Math.max(0, earTwitchL - dt * 5.2);
            earTwitchR = Math.max(0, earTwitchR - dt * 5.2);

            const k = clamp(dt * 3.8, 0, 1);
            headPivot.rotation.y += (targetHeadY - headPivot.rotation.y) * k;
            headPivot.rotation.x += (targetHeadX - headPivot.rotation.x) * k;
            headPivot.rotation.z += (targetHeadZ - headPivot.rotation.z) * k;

            earLPivot.rotation.z = -Math.sin(earTwitchL * Math.PI) * 0.42;
            earRPivot.rotation.z = Math.sin(earTwitchR * Math.PI) * 0.42;

            // 轻微胸腔呼吸起伏
            const breath = Math.sin(t * 2.2) * 0.018;
            bodyGroup.scale.set(1 + breath, 1 + breath * 0.6, 1 + breath);

            // 柔性双节波浪猫尾（+X 旋转 1.72rad 指向猫臀正后方 -Z 并微离地面，尾梢轻卷上扬）
            tailPhase += dt * (1.5 + tailEnergy * 1.4 + (audio?.mid || 0) * 0.6);
            tail1Pivot.rotation.x = 1.72 + Math.sin(tailPhase * 0.65) * 0.06;
            tail1Pivot.rotation.z = Math.sin(tailPhase) * (0.12 + tailEnergy * 0.14);
            tail2Pivot.rotation.x = 0.36 + Math.cos(tailPhase * 0.8) * 0.08;
            tail2Pivot.rotation.z = Math.sin(tailPhase - 0.85) * (0.16 + tailEnergy * 0.16);
        },
    };
}

/* ============================================================
 * 6. 原版平原村民（Villager — 原版皮肤 + 平原服饰双层叠加 + 抱臂踱步 AI）
 * ============================================================ */
export async function createVillagerActor(opts = {}) {
    const [baseTex, plainsTex] = await Promise.all([
        loadEntityTexture('villager_base.png'),
        loadEntityTexture('villager_plains.png'),
    ]);
    // 将原版村民底图与平原服饰像素级合成，彻底消除双层膨胀手臂盒在腕部穿模露黑缝的问题！
    const mergedTex = compositeEntityTextures('villager_plains_merged', baseTex, plainsTex);
    const bodyMat = makeMat(mergedTex);
    const robeMat = makeMat(plainsTex, {
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
    });
    const root = new THREE.Group();
    const u = 1 / 16;

    // 头部枢纽 + 经典长鼻
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 24 * u, 0);
    const head = new THREE.Mesh(createMcBox(8, 10, 8, 64, 64, 0, 0), bodyMat);
    head.position.set(0, 5 * u, 0);
    const nose = new THREE.Mesh(createMcBox(2, 4, 2, 64, 64, 24, 0), bodyMat);
    nose.position.set(0, 1 * u, 5 * u);
    headPivot.add(head, nose);
    root.add(headPivot);

    // 躯干与外层平原长袍（仅外袍按 Mojang VillagerModel.java 保留 0.5px 膨胀层次）
    const body = new THREE.Mesh(createMcBox(8, 12, 6, 64, 64, 16, 20), bodyMat);
    body.position.set(0, 18 * u, 0);
    const robe = new THREE.Mesh(createMcBox(8.6, 18.4, 6.6, 64, 64, 0, 38), robeMat);
    robe.position.set(0, 15 * u, 0);
    root.add(body, robe, createContactShadow(0.42, 0.32));

    // 经典交叉抱臂（左右臂严格按原版 UV 镜像对齐，与中间交叠手腕无间隙、无叠盒穿模）
    const armsPivot = new THREE.Group();
    armsPivot.position.set(0, 22 * u, 0);
    armsPivot.rotation.x = -0.75;
    const armL = new THREE.Mesh(createMcBox(4, 8, 4, 64, 64, 44, 22), bodyMat);
    armL.position.set(6 * u, -2 * u, 0);
    const armR = new THREE.Mesh(createMcBox(4, 8, 4, 64, 64, 44, 22), bodyMat);
    armR.position.set(-6 * u, -2 * u, 0);
    armR.scale.x = -1;
    const hands = new THREE.Mesh(createMcBox(8, 4, 4, 64, 64, 40, 38), bodyMat);
    hands.position.set(0, -4 * u, 0);
    armsPivot.add(armL, armR, hands);
    root.add(armsPivot);

    // 髋部枢轴双腿
    const makeLeg = (sx) => {
        const piv = new THREE.Group();
        piv.position.set(sx * u, 12 * u, 0);
        const lb = new THREE.Mesh(createMcBox(4, 12, 4, 64, 64, 0, 22), bodyMat);
        lb.position.set(0, -6 * u, 0);
        piv.add(lb);
        return piv;
    };
    const legLPivot = makeLeg(2);
    const legRPivot = makeLeg(-2);
    root.add(legLPivot, legRPivot);

    const brain = new GroundWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 8.5,
        by: opts.by ?? 5.0,
        bz: opts.bz ?? 12.5,
        bounds: opts.bounds || { minX: 2.2, maxX: 15.8, minZ: 2.2, maxZ: 15.8 },
        allowedPred: opts.allowedPred,
        allowStep: opts.allowStep ?? 0,
        walkSpeed: opts.walkSpeed ?? 0.96,
        turnSpeed: 4.5,
        idleRange: [1.8, 4.2],
        actionChance: 0.45,
        actionRange: [1.5, 2.8],
        peers: opts.peers,
        peerDist: 1.45,
        seed: opts.seed,
    });

    const p0 = brain.toWorldPos();
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, _audio, dt) {
            brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos();
            const speedRatio = clamp(brain.speed / Math.max(0.1, brain.walkSpeed), 0, 1);
            root.position.set(wx, wy + Math.abs(Math.sin(brain.stridePhase)) * 0.03 * speedRatio * brain.voxelScale, wz);
            root.rotation.y = brain.yaw;

            const legSwing = Math.sin(brain.stridePhase * 0.82) * 0.48 * speedRatio;
            legLPivot.rotation.x = legSwing;
            legRPivot.rotation.x = -legSwing;

            // 驻足交谈/点头/打量集市动作
            let nodX = 0;
            if (brain.state === 'action') {
                const p = clamp(brain.actionTimer / Math.max(0.1, brain.actionDuration), 0, 1);
                nodX = Math.sin(p * Math.PI * 4) * 0.16 * Math.sin(p * Math.PI);
            }
            headPivot.rotation.y = brain.headYaw;
            headPivot.rotation.x = nodX;
            armsPivot.rotation.x = -0.75 + Math.sin(brain.stridePhase * 0.82) * 0.04 * speedRatio + nodX * 0.25;
        },
    };
}

/* ============================================================
 * 7. 原版林间灰狼（Wolf — 蓬松鬃毛/立耳/摇尾 + 巡林/嗅地/偶尔坐下休憩自主 AI）
 * ============================================================ */
export async function createWolfActor(opts = {}) {
    const tex = await loadEntityTexture('wolf.png');
    const mat = makeMat(tex);
    const root = new THREE.Group();
    const u = 1 / 16;

    const torsoGroup = new THREE.Group();
    root.add(torsoGroup);

    const mane = new THREE.Mesh(createMcBox(8, 6, 7, 64, 32, 21, 0), mat);
    mane.rotation.x = Math.PI * 0.5;
    mane.position.set(0, 10.6 * u, 2.8 * u);

    const body = new THREE.Mesh(createMcBox(6, 9, 6, 64, 32, 18, 14), mat);
    body.rotation.x = Math.PI * 0.5;
    body.position.set(0, 10.2 * u, -4.4 * u);
    torsoGroup.add(mane, body);
    root.add(createContactShadow(0.46, 0.30));

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 10.8 * u, 6.0 * u);
    const head = new THREE.Mesh(createMcBox(6, 6, 4, 64, 32, 0, 0), mat);
    head.position.set(0, 0, 2.0 * u);
    const snout = new THREE.Mesh(createMcBox(3, 3, 4, 64, 32, 0, 10), mat);
    snout.position.set(0, -1.5 * u, 5.4 * u);
    const earLPivot = new THREE.Group();
    earLPivot.position.set(2.0 * u, 3.0 * u, 1.6 * u);
    const earL = new THREE.Mesh(createMcBox(2, 2, 1, 64, 32, 16, 14), mat);
    earL.position.set(0, 1.0 * u, 0);
    earLPivot.add(earL);
    const earRPivot = new THREE.Group();
    earRPivot.position.set(-2.0 * u, 3.0 * u, 1.6 * u);
    const earR = new THREE.Mesh(createMcBox(2, 2, 1, 64, 32, 16, 14), mat);
    earR.position.set(0, 1.0 * u, 0);
    earRPivot.add(earR);
    headPivot.add(head, snout, earLPivot, earRPivot);
    torsoGroup.add(headPivot);

    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 11.0 * u, -8.8 * u);
    const tailM = new THREE.Mesh(createMcBox(2, 8, 2, 64, 32, 9, 18), mat);
    tailM.position.set(0, -4.0 * u, 0);
    tailPivot.add(tailM);
    torsoGroup.add(tailPivot);

    const makeLeg = (sx, sz) => {
        const piv = new THREE.Group();
        piv.position.set(sx * u, 8.0 * u, sz * u);
        const lm = new THREE.Mesh(createMcBox(2, 8, 2, 64, 32, 0, 18), mat);
        lm.position.set(0, -4.0 * u, 0);
        piv.add(lm);
        return piv;
    };
    const legFL = makeLeg(1.8, 3.6);
    const legFR = makeLeg(-1.8, 3.6);
    const legBL = makeLeg(1.8, -6.2);
    const legBR = makeLeg(-1.8, -6.2);
    root.add(legFL, legFR, legBL, legBR);

    const brain = new GroundWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 8.5,
        by: opts.by ?? 5.0,
        bz: opts.bz ?? 11.5,
        bounds: opts.bounds || { minX: 2.2, maxX: 15.8, minZ: 2.2, maxZ: 15.8 },
        allowedPred: opts.allowedPred,
        allowStep: opts.allowStep ?? 1,
        walkSpeed: opts.walkSpeed ?? 1.12,
        turnSpeed: 5.5,
        idleRange: [1.5, 3.6],
        actionChance: 0.55,
        actionRange: [1.8, 3.4],
        peers: opts.peers,
        peerDist: 1.4,
        seed: opts.seed,
    });

    let sitBlend = 0;
    const p0 = brain.toWorldPos();
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, _audio, dt) {
            const stepDt = brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos();
            const speedRatio = clamp(brain.speed / Math.max(0.1, brain.walkSpeed), 0, 1);

            const wantsSit = brain.state === 'action' && brain.actionVariant === 0;
            const wantsSniff = brain.state === 'action' && brain.actionVariant >= 1;
            sitBlend += ((wantsSit ? 1 : 0) - sitBlend) * clamp(stepDt * 5.0, 0, 1);

            root.position.set(wx, wy + Math.abs(Math.sin(brain.stridePhase)) * 0.035 * speedRatio * brain.voxelScale, wz);
            root.rotation.y = brain.yaw;

            // 坐姿平滑过渡（后臀下沉、后腿前收）
            torsoGroup.position.y = -2.2 * u * sitBlend;
            torsoGroup.rotation.x = -0.45 * sitBlend;

            const gait = Math.sin(brain.stridePhase) * 0.54 * speedRatio * (1 - sitBlend);
            legFL.rotation.x = gait - 0.12 * sitBlend;
            legFR.rotation.x = -gait - 0.12 * sitBlend;
            legBL.rotation.x = -gait - 1.15 * sitBlend;
            legBR.rotation.x = gait - 1.15 * sitBlend;
            legBL.position.y = (8.0 - 4.2 * sitBlend) * u;
            legBR.position.y = (8.0 - 4.2 * sitBlend) * u;

            headPivot.rotation.y = brain.headYaw;
            headPivot.rotation.x = (wantsSniff ? 0.42 + Math.sin(t * 7.5) * 0.08 : 0) + 0.35 * sitBlend;
            headPivot.rotation.z = brain.state === 'idle' ? Math.sin(t * 1.1 + brain.stridePhase * 0.1) * 0.14 : 0;

            const wagSpeed = wantsSit ? 6.5 : 4.2 + speedRatio * 3.5;
            tailPivot.rotation.x = -0.78 - 0.32 * sitBlend;
            tailPivot.rotation.z = Math.sin(t * wagSpeed) * (0.28 + 0.24 * sitBlend);
        },
    };
}

/* ============================================================
 * 8. 原版橡木小船（Oak Boat — 128×64 完整船体 + 双桨 + 非周期水波浮力系泊）
 * ============================================================ */
export async function createBoatActor(opts = {}) {
    const tex = await loadEntityTexture('boat_oak.png');
    const mat = makeMat(tex);
    const root = new THREE.Group();
    const hull = new THREE.Group();
    root.add(hull);
    const u = 1 / 16;

    // 严格遵循 Mojang BoatModel.java（128×64 展开图）：船底与四壁严密咬合零穿模、内外船板朝向正确！
    const bottom = new THREE.Mesh(createMcBox(28, 16, 3, 128, 64, 0, 0), mat);
    bottom.rotation.x = Math.PI * 0.5;
    bottom.position.set(0, 1.5 * u, 0);

    const sideL = new THREE.Mesh(createMcBox(28, 6, 2, 128, 64, 0, 43), mat);
    sideL.position.set(0, 6.0 * u, 9.0 * u);
    const sideR = new THREE.Mesh(createMcBox(28, 6, 2, 128, 64, 0, 35), mat);
    sideR.rotation.y = Math.PI;
    sideR.position.set(0, 6.0 * u, -9.0 * u);

    const bow = new THREE.Mesh(createMcBox(16, 6, 2, 128, 64, 0, 27), mat);
    bow.rotation.y = Math.PI * 0.5;
    bow.position.set(15.0 * u, 6.0 * u, 0);
    const stern = new THREE.Mesh(createMcBox(18, 6, 2, 128, 64, 0, 19), mat);
    stern.rotation.y = -Math.PI * 0.5;
    stern.position.set(-15.0 * u, 6.0 * u, 0);

    for (const p of [bottom, sideL, sideR, bow, stern]) {
        p.receiveShadow = true;
        hull.add(p);
    }

    // 原版两段式橡木船桨（2×2×18 桨杆 + 1×6×7 宽桨叶，精准采样 128×64 的 (62,0) 与 (62,20)！）
    const makePaddle = (vOff, sideSign) => {
        const g = new THREE.Group();
        const shaft = new THREE.Mesh(createMcBox(2, 2, 18, 128, 64, 62, vOff), mat);
        shaft.position.set(0, 0, 4 * u);
        const blade = new THREE.Mesh(createMcBox(1, 6, 7, 128, 64, 62, vOff), mat);
        blade.position.set(0, -1 * u, 11.5 * u);
        g.add(shaft, blade);
        g.position.set(-2 * u, 8.6 * u, sideSign * 9.5 * u);
        // 停泊自然向船尾与水面收拢倾斜（告别水平僵硬 T-pose！）
        g.rotation.set(sideSign * 0.44, sideSign > 0 ? -0.58 : Math.PI + 0.58, sideSign * -0.24);
        return g;
    };
    hull.add(makePaddle(0, 1), makePaddle(20, -1));

    const voxelScale = opts.voxelScale ?? 0.24;
    const baseBx = opts.bx ?? 11.5;
    const baseBy = opts.by ?? 3.85;
    const baseBz = opts.bz ?? 11.5;
    const baseYaw = opts.rotY ?? 0.45;
    const driftR = opts.driftRadius ?? 0.22; // 系泊绳索允许的温和漂移范围（格）

    const rng = createActorRng(opts.seed);
    let targetOffX = 0;
    let targetOffZ = 0;
    let targetYawOff = 0;
    let curOffX = 0;
    let curOffZ = 0;
    let curYawOff = 0;
    let timer = 1.5 + rng() * 2.5;
    let lastT = null;

    const applyPos = (t) => {
        const heave = (Math.sin(t * 1.45) * 0.045 + Math.sin(t * 2.35 + 1.1) * 0.022) * voxelScale;
        root.position.set(
            (baseBx + curOffX - 9) * voxelScale,
            baseBy * voxelScale + heave,
            (baseBz + curOffZ - 9) * voxelScale
        );
        root.rotation.y = baseYaw + curYawOff;
        hull.rotation.x = Math.sin(t * 1.65 + 0.5) * 0.055 + Math.sin(t * 2.7) * 0.02;
        hull.rotation.z = Math.cos(t * 1.25 + 1.4) * 0.045;
    };
    applyPos(0);

    return {
        mesh: root,
        update(t, _audio, dtArg) {
            const dt = Number.isFinite(dtArg) && dtArg > 0
                ? clamp(dtArg, 0.001, 0.08)
                : (lastT === null ? 0.016 : clamp(t - lastT, 0.001, 0.08));
            lastT = t;
            timer -= dt;
            if (timer <= 0) {
                timer = 2.4 + rng() * 4.2;
                const ang = rng() * Math.PI * 2;
                const rad = rng() * driftR;
                targetOffX = Math.cos(ang) * rad;
                targetOffZ = Math.sin(ang) * rad;
                targetYawOff = (rng() - 0.5) * 0.24;
            }
            const k = clamp(dt * 0.65, 0, 1);
            curOffX += (targetOffX - curOffX) * k;
            curOffZ += (targetOffZ - curOffZ) * k;
            curYawOff += (targetYawOff - curYawOff) * k;
            applyPos(t);
        },
    };
}

/* ============================================================
 * 9. 原版末影水晶（End Crystal — 精确 128×64 像素 Box-UV + 60° 嵌套双层玻璃符文框 + 紫晶符文核）
 *    注：end_crystal.png 实际分辨率为 128×64（原版 64×32 的 2× 像素密度）：
 *      - 玻璃框 (0,0) 占 64×32（每面 16×16 像素，中心完全透明 + 白色虚线符文边框）
 *      - 紫晶核 (64,0) 占 64×32（每面 16×16 像素，亮品红/紫曜末地符文）
 *      - 基岩座 (0,32) 占 96×32（等价 64×32 下的 12×4×12 @ 0,16）
 * ============================================================ */
export async function createEndCrystalActor(opts = {}) {
    const tex = await loadEntityTexture('end_crystal.png');
    const glassMat = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.94,
        alphaTest: 0.45,
        depthWrite: true,
        roughness: 0.14,
        metalness: 0.10,
        emissiveMap: tex,
        emissive: new THREE.Color(0xe6f2ff),
        emissiveIntensity: 0.42,
        side: THREE.DoubleSide,
    });
    const coreMat = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xffffff,
        emissiveMap: tex,
        emissive: new THREE.Color(0xff94ff),
        emissiveIntensity: 1.25,
        roughness: 0.24,
        metalness: 0.08,
    });
    const baseMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.88,
        metalness: 0.04,
    });

    const root = new THREE.Group();
    const u = 1 / 16;

    // 底部基岩座（12×4×12 @ 0,16 on 64×32 == 24×8×24 @ 0,32 on 128×64）
    if (opts.showBase !== false) {
        const base = new THREE.Mesh(createMcBox(12, 4, 12, 64, 32, 0, 16), baseMat);
        base.position.set(0, 2 * u, 0);
        root.add(base);
    }

    const floatGroup = new THREE.Group();
    floatGroup.position.set(0, 14.5 * u, 0);
    root.add(floatGroup);

    // 精确复刻 Mojang EndCrystalRenderer.java 嵌套 60° 对角轴三层陀螺旋转
    const diagAxis = new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2);
    const tilt60 = new THREE.Quaternion().setFromAxisAngle(diagAxis, Math.PI / 3);

    const outerSpin = new THREE.Group();
    const outerTilt = new THREE.Group();
    outerTilt.quaternion.copy(tilt60);
    const outerGlass = new THREE.Mesh(createMcBox(16, 16, 16, 128, 64, 0, 0), glassMat);
    outerTilt.add(outerGlass);
    outerSpin.add(outerTilt);

    const innerSpin = new THREE.Group();
    innerSpin.scale.setScalar(0.875);
    const innerTilt = new THREE.Group();
    innerTilt.quaternion.copy(tilt60);
    const innerGlass = new THREE.Mesh(createMcBox(16, 16, 16, 128, 64, 0, 0), glassMat);
    innerTilt.add(innerGlass);
    innerSpin.add(innerTilt);
    outerTilt.add(innerSpin);

    const coreSpin = new THREE.Group();
    coreSpin.scale.setScalar(0.72);
    const core = new THREE.Mesh(createMcBox(16, 16, 16, 128, 64, 64, 0), coreMat);
    coreSpin.add(core);
    innerTilt.add(coreSpin);

    floatGroup.add(outerSpin);

    const voxelScale = opts.voxelScale ?? 0.24;
    const cx = opts.cx ?? (opts.world ? opts.world.sizeX * 0.5 : 9);
    const cz = opts.cz ?? (opts.world ? opts.world.sizeZ * 0.5 : 9);
    const baseBx = opts.bx ?? cx;
    const baseBy = opts.by ?? 10;
    const baseBz = opts.bz ?? cz;
    const phase = (opts.seed || 0) * 1.37;
    root.position.set((baseBx - cx) * voxelScale, baseBy * voxelScale, (baseBz - cz) * voxelScale);

    return {
        mesh: root,
        update(t, audio) {
            const bob = Math.sin(t * 2.4 + phase) * 2.0 * u;
            floatGroup.position.y = 14.5 * u + bob;
            const spin = t * 1.35 + phase;
            outerSpin.rotation.y = spin;
            innerSpin.rotation.y = spin * 1.15;
            coreSpin.rotation.y = spin * 1.35;
            coreMat.emissiveIntensity = 1.18 + Math.sin(t * 3.8 + phase) * 0.24 + (audio?.bass || 0) * 0.30;
        },
    };
}

/* ============================================================
 * 10. 原版末影人（Enderman — 纤长黑曜身影 + 荧光紫眸 + 自主巡游 AI）
 * ============================================================ */
export async function createEndermanActor(opts = {}) {
    const [tex, eyeTex] = await Promise.all([
        loadEntityTexture('enderman.png'),
        loadEntityTexture('enderman_eyes.png'),
    ]);
    const mat = makeMat(tex, { roughness: 0.88, color: 0xe6e0f5, emissive: new THREE.Color(0x181224), emissiveIntensity: 0.55 });
    const eyeMat = new THREE.MeshBasicMaterial({
        map: eyeTex,
        color: 0xf4a8ff,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const root = new THREE.Group();
    const u = 1 / 16;

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 38 * u, 0);
    const head = new THREE.Mesh(createMcBox(8, 8, 8, 64, 32, 0, 0), mat);
    head.position.set(0, 4 * u, 0);
    const eyes = new THREE.Mesh(createMcBox(8.15, 8.15, 8.15, 64, 32, 0, 0), eyeMat);
    eyes.position.set(0, 4 * u, 0);
    headPivot.add(head, eyes);
    root.add(headPivot);

    const body = new THREE.Mesh(createMcBox(8, 12, 4, 64, 32, 32, 16), mat);
    body.position.set(0, 32 * u, 0);
    root.add(body, createContactShadow(0.36, 0.28));

    const makeLimb = (xPos, yPos) => {
        const piv = new THREE.Group();
        piv.position.set(xPos * u, yPos * u, 0);
        const m = new THREE.Mesh(createMcBox(2, 30, 2, 64, 32, 56, 0), mat);
        m.position.set(0, -14 * u, 0);
        piv.add(m);
        return piv;
    };
    const armL = makeLimb(5, 36);
    const armR = makeLimb(-5, 36);
    const legL = makeLimb(2, 26);
    const legR = makeLimb(-2, 26);
    root.add(armL, armR, legL, legR);

    const brain = new GroundWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 9,
        by: opts.by ?? 5,
        bz: opts.bz ?? 9,
        bounds: opts.bounds || { minX: 2.5, maxX: 15.5, minZ: 2.5, maxZ: 15.5 },
        allowedPred: opts.allowedPred,
        allowStep: opts.allowStep ?? 1,
        walkSpeed: opts.walkSpeed ?? 1.05,
        turnSpeed: 4.8,
        idleRange: [1.8, 4.5],
        actionChance: 0.40,
        actionRange: [1.5, 3.0],
        peers: opts.peers,
        peerDist: 1.8,
        seed: opts.seed,
    });
    const p0 = brain.toWorldPos();
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, _audio, dt) {
            brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos();
            const sr = clamp(brain.speed / Math.max(0.1, brain.walkSpeed), 0, 1);
            root.position.set(wx, wy, wz);
            root.rotation.y = brain.yaw;
            const swing = Math.sin(brain.stridePhase * 0.72) * 0.42 * sr;
            legL.rotation.x = swing;
            legR.rotation.x = -swing;
            armL.rotation.x = -swing * 0.65 - 0.12;
            armR.rotation.x = swing * 0.65 - 0.12;
            headPivot.rotation.y = brain.headYaw;
            headPivot.rotation.z = brain.state === 'action' ? Math.sin(t * 2.2) * 0.16 : 0;
        },
    };
}

/* ============================================================
 * 11. 原版猪灵（Piglin — 猪吻/扇动双耳 + 金甲配饰 + 堡垒巡逻 AI）
 * ============================================================ */
export async function createPiglinActor(opts = {}) {
    const tex = await loadEntityTexture('piglin.png');
    const mat = makeMat(tex);
    const root = new THREE.Group();
    const u = 1 / 16;

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 24 * u, 0);
    const head = new THREE.Mesh(createMcBox(10, 8, 8, 64, 64, 0, 0), mat);
    head.position.set(0, 4 * u, 0);
    const snout = new THREE.Mesh(createMcBox(4, 4, 1, 64, 64, 31, 1), mat);
    snout.position.set(0, 2 * u, 4.5 * u);
    const earLPivot = new THREE.Group();
    earLPivot.position.set(5 * u, 6 * u, 0);
    const earL = new THREE.Mesh(createMcBox(1, 5, 4, 64, 64, 51, 6), mat);
    earL.position.set(0.5 * u, -2.5 * u, 0);
    earLPivot.add(earL);
    const earRPivot = new THREE.Group();
    earRPivot.position.set(-5 * u, 6 * u, 0);
    const earR = new THREE.Mesh(createMcBox(1, 5, 4, 64, 64, 39, 6), mat);
    earR.position.set(-0.5 * u, -2.5 * u, 0);
    earRPivot.add(earR);
    headPivot.add(head, snout, earLPivot, earRPivot);
    root.add(headPivot);

    const body = new THREE.Mesh(createMcBox(8, 12, 4, 64, 64, 16, 16), mat);
    body.position.set(0, 18 * u, 0);
    root.add(body, createContactShadow(0.42, 0.34));

    const makeArm = (sx, tu, tv) => {
        const piv = new THREE.Group();
        piv.position.set(sx * u, 22 * u, 0);
        const m = new THREE.Mesh(createMcBox(4, 12, 4, 64, 64, tu, tv), mat);
        m.position.set(0, -4 * u, 0);
        piv.add(m);
        return piv;
    };
    const armL = makeArm(6, 32, 48);
    const armR = makeArm(-6, 40, 16);
    const makeLeg = (sx, tu, tv) => {
        const piv = new THREE.Group();
        piv.position.set(sx * u, 12 * u, 0);
        const m = new THREE.Mesh(createMcBox(4, 12, 4, 64, 64, tu, tv), mat);
        m.position.set(0, -6 * u, 0);
        piv.add(m);
        return piv;
    };
    const legL = makeLeg(2, 16, 48);
    const legR = makeLeg(-2, 0, 16);
    root.add(armL, armR, legL, legR);

    const brain = new GroundWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 9,
        by: opts.by ?? 5,
        bz: opts.bz ?? 10,
        bounds: opts.bounds || { minX: 2.5, maxX: 15.5, minZ: 2.5, maxZ: 15.5 },
        allowedPred: opts.allowedPred,
        allowStep: opts.allowStep ?? 1,
        walkSpeed: opts.walkSpeed ?? 1.08,
        turnSpeed: 5.0,
        idleRange: [1.4, 3.6],
        actionChance: 0.45,
        actionRange: [1.4, 2.5],
        peers: opts.peers,
        peerDist: 1.5,
        seed: opts.seed,
    });
    const p0 = brain.toWorldPos();
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, _audio, dt) {
            brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos();
            const sr = clamp(brain.speed / Math.max(0.1, brain.walkSpeed), 0, 1);
            root.position.set(wx, wy + Math.abs(Math.sin(brain.stridePhase)) * 0.03 * sr * brain.voxelScale, wz);
            root.rotation.y = brain.yaw;
            const swing = Math.sin(brain.stridePhase * 0.85) * 0.52 * sr;
            legL.rotation.x = swing;
            legR.rotation.x = -swing;
            armL.rotation.x = -swing * 0.7;
            armR.rotation.x = swing * 0.7;
            headPivot.rotation.y = brain.headYaw;
            const flap = 0.42 + Math.sin(t * 4.2 + brain.stridePhase * 0.6) * 0.16;
            earLPivot.rotation.z = flap;
            earRPivot.rotation.z = -flap;
        },
    };
}

/* ============================================================
 * 12. 原版潜影贝（Shulker — 紫壳呼吸开合旋转 + 探头窥视 AI）
 * ============================================================ */
export async function createShulkerActor(opts = {}) {
    const tex = await loadEntityTexture('shulker.png');
    const mat = makeMat(tex);
    const root = new THREE.Group();
    const u = 1 / 16;

    const baseShell = new THREE.Mesh(createMcBox(16, 8, 16, 64, 64, 0, 28), mat);
    baseShell.position.set(0, 4 * u, 0);
    const lid = new THREE.Mesh(createMcBox(16, 12, 16, 64, 64, 0, 0), mat);
    lid.position.set(0, 10 * u, 0);
    const head = new THREE.Mesh(createMcBox(6, 6, 6, 64, 64, 0, 52), mat);
    head.position.set(0, 8 * u, 0);
    root.add(baseShell, lid, head);

    const voxelScale = opts.voxelScale ?? 0.24;
    const cx = opts.cx ?? (opts.world ? opts.world.sizeX * 0.5 : 9);
    const cz = opts.cz ?? (opts.world ? opts.world.sizeZ * 0.5 : 9);
    root.position.set(((opts.bx ?? cx) - cx) * voxelScale, (opts.by ?? 6) * voxelScale, ((opts.bz ?? cz) - cz) * voxelScale);
    const rng = createActorRng(opts.seed);
    let peek = 0.72;
    let targetPeek = 0.78;
    let timer = 2.6 + rng() * 2.5;
    let headYaw = 0.45;
    let targetYaw = 0.55;
    let lastT = null;
    lid.position.y = (10 + peek * 4.8) * u;
    lid.rotation.y = peek * Math.PI * 0.48;

    return {
        mesh: root,
        update(t, _audio, dtArg) {
            const dt = Number.isFinite(dtArg) && dtArg > 0 ? clamp(dtArg, 0.001, 0.08) : (lastT === null ? 0.016 : clamp(t - lastT, 0.001, 0.08));
            lastT = t;
            timer -= dt;
            if (timer <= 0) {
                if (targetPeek > 0.2) {
                    targetPeek = 0.0;
                    timer = 1.8 + rng() * 2.4;
                } else {
                    targetPeek = 0.55 + rng() * 0.45;
                    targetYaw = (rng() - 0.5) * 2.6;
                    timer = 2.2 + rng() * 3.0;
                }
            }
            peek += (targetPeek - peek) * clamp(dt * 3.5, 0, 1);
            headYaw += (targetYaw - headYaw) * clamp(dt * 4.2, 0, 1);
            lid.position.y = (10 + peek * 4.6) * u;
            lid.rotation.y = peek * Math.PI * 0.45;
            head.rotation.y = headYaw;
        },
    };
}

/* ============================================================
 * 13. 原版蠹虫（Silverfish — 7 节金属灰扭动虫身 + 要塞巡游 AI）
 * ============================================================ */
export async function createSilverfishActor(opts = {}) {
    const tex = await loadEntityTexture('silverfish.png');
    const mat = makeMat(tex, { color: 0xd8e0e8, roughness: 0.82 });
    const root = new THREE.Group();
    const u = 1 / 16;

    const specs = [
        [3, 2, 2, 0, 0, 3.5],
        [4, 3, 2, 0, 4, 1.5],
        [6, 4, 3, 0, 9, -1.0],
        [3, 3, 3, 0, 16, -4.0],
        [2, 2, 3, 0, 22, -7.0],
        [2, 1, 2, 11, 0, -9.5],
        [1, 1, 2, 13, 4, -11.5],
    ];
    const segs = specs.map(([w, h, d, tu, tv, oz]) => {
        const m = new THREE.Mesh(createMcBox(w, h, d, 64, 32, tu, tv), mat);
        m.position.set(0, (h * 0.5) * u, oz * u);
        root.add(m);
        return m;
    });

    const brain = new GroundWanderBrain({
        world: opts.world,
        voxelScale: opts.voxelScale ?? 0.24,
        bx: opts.bx ?? 9,
        by: opts.by ?? 5,
        bz: opts.bz ?? 10,
        bounds: opts.bounds || { minX: 2.5, maxX: 15.5, minZ: 2.5, maxZ: 15.5 },
        allowedPred: opts.allowedPred,
        allowStep: 0,
        walkSpeed: opts.walkSpeed ?? 1.25,
        turnSpeed: 7.2,
        idleRange: [0.8, 2.2],
        actionChance: 0.2,
        seed: opts.seed,
    });
    const p0 = brain.toWorldPos();
    root.position.set(p0[0], p0[1], p0[2]);
    root.rotation.y = brain.yaw;

    return {
        mesh: root,
        brain,
        update(t, _audio, dt) {
            brain.step(t, dt);
            const [wx, wy, wz] = brain.toWorldPos();
            root.position.set(wx, wy, wz);
            root.rotation.y = brain.yaw;
            const wiggle = 0.35 + clamp(brain.speed, 0, 1.2) * 0.7;
            for (let i = 0; i < segs.length; i++) {
                segs[i].position.x = Math.sin(t * 9.5 + i * 0.85) * (0.45 + i * 0.14) * u * wiggle;
                segs[i].rotation.y = Math.cos(t * 9.5 + i * 0.85) * 0.16 * wiggle;
            }
        },
    };
}
