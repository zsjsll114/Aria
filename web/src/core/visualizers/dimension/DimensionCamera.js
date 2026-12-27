/**
 * DimensionCamera.js
 * 3D 真实空间多维平滑阻尼摄像机控制器
 * 支持 3D 位置 (X, Y, Z) 与 3D 欧拉角 (Pitch, Yaw, Roll)
 *
 * ★ 2026-12-27 帧率无关指数平滑（dt-independent exponential damping）：
 *   旧版每帧直接乘固定 damping=0.08，在 240~300Hz 高刷屏上每秒执行 5 倍次数，
 *   导致句间切镜在 ~120ms 内瞬间“弹飞”过快；改为 1 - exp(-speed * dt) 后，
 *   在 60Hz / 120Hz / 240Hz / 300Hz 下均保持约 1.35s 从容丝滑的电影级纵深穿行节奏。
 */

export class DimensionCamera {
    constructor() {
        this.pos = { x: 0, y: 0, z: 0 };
        this.targetPos = { x: 0, y: 0, z: 0 };
        this.rot = { x: 0, y: 0, z: 0 }; // x: pitch, y: yaw, z: roll (in degrees)
        this.targetRot = { x: 0, y: 0, z: 0 };
        this.damping = 0.08;     // 兼容字段
        this.posSmooth = 2.75;   // 位移平滑速率（1/s，τ ≈ 364ms，既从容柔滑又能紧跟活跃歌词起拍，60~300Hz 完全一致）
        this.rotSmooth = 2.25;   // 旋转角平滑速率（略柔于位移，营造电影机摇移惯性）
        this.shake = { x: 0, y: 0 };
    }

    setTarget(x, y, z = 0, rx = 0, ry = 0, rz = 0) {
        this.targetPos.x = x;
        this.targetPos.y = y;
        this.targetPos.z = z;
        this.targetRot.x = rx;
        this.targetRot.y = ry;
        this.targetRot.z = rz;
    }

    addImpulse(energy = 0.5) {
        this.shake.x += (Math.random() - 0.5) * 4.2 * energy;
        this.shake.y += (Math.random() - 0.5) * 4.2 * energy;
    }

    update(dt = 0.016) {
        const safeDt = Math.max(0.001, Math.min(0.08, (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) ? dt : 0.016));
        const kPos = 1 - Math.exp(-this.posSmooth * safeDt);
        const kRot = 1 - Math.exp(-this.rotSmooth * safeDt);
        const kShake = Math.exp(-7.5 * safeDt);

        // 帧率无关指数缓动追踪目标位置
        this.pos.x += (this.targetPos.x - this.pos.x) * kPos;
        this.pos.y += (this.targetPos.y - this.pos.y) * kPos;
        this.pos.z += (this.targetPos.z - this.pos.z) * kPos;

        // 帧率无关指数缓动追踪旋转角度 (Pitch, Yaw, Roll)
        this.rot.x += (this.targetRot.x - this.rot.x) * kRot;
        this.rot.y += (this.targetRot.y - this.rot.y) * kRot;
        this.rot.z += (this.targetRot.z - this.rot.z) * kRot;

        // 震颤指数衰减
        this.shake.x *= kShake;
        this.shake.y *= kShake;
    }

    /**
     * 生成作用于 3D 场景根节点的逆向摄像机变换矩阵
     * 顺序：Roll(Z) -> Pitch(X) -> Yaw(Y) -> Translate(-X, -Y, -Z)
     */
    getViewMatrixTransform() {
        const px = this.pos.x + this.shake.x;
        const py = this.pos.y + this.shake.y;
        const pz = this.pos.z;

        const rx = this.rot.x;
        const ry = this.rot.y;
        const rz = this.rot.z;

        return `rotateZ(${(-rz).toFixed(2)}deg) rotateX(${(-rx).toFixed(2)}deg) rotateY(${(-ry).toFixed(2)}deg) translate3d(${(-px).toFixed(2)}px, ${(-py).toFixed(2)}px, ${(-pz).toFixed(2)}px)`;
    }
}
