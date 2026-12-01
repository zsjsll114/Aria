/* ============================================================
 * hakoniwa/threeRef.js — 本地化 Three.js 模块统一入口
 * 仅在用户切换到「箱庭 · Hakoniwa」模式时随动态 import() 懒加载，
 * 保证冷启动阶段 0 KB 开销。
 * ============================================================ */
import * as THREE from '../../../vendor/three/three.module.min.js';

export { THREE };
