/* ============================================================
 * voxelium/portalShaders.js — 维度传送门、灵魂光灵与末影龙首特效套件
 *
 *   1. createNetherPortalMesh：多层流动紫韵下界传送门涡旋着色器 + 飘散紫晶颗粒
 *   2. createEndPortalMesh：原版 10 层视角视差星渊末地传送门着色器（随镜头转动深度移位）
 *   3. createSoulWispGroup：加载原版 sculk_soul_0..10 精灵条带驱动幽魂森林青蓝灵魂上升消散
 *   4. createDragonHeadProp：1:1 原版 dragon.png 像素末影龙首（专供末地船船首装饰）
 * ============================================================ */
import { THREE } from '../hakoniwa/threeRef.js';
import { loadParticleTexture, loadEntityTexture } from './atlasLoader.js';
import { createMcBox } from './mobActors.js';

/** 多层漩涡紫韵下界传送门平面（含双层错位深度与飘散粒子） */
export function createNetherPortalMesh(widthWorld, heightWorld, centerPos = [0, 0, 0], rotY = 0) {
    const group = new THREE.Group();
    group.position.set(centerPos[0], centerPos[1], centerPos[2]);
    group.rotation.y = rotY;

    const uniforms = {
        uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms,
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            varying vec2 vUv;

            float hash(vec2 p) {
                p = fract(p * vec2(127.1, 311.7));
                p += dot(p, p + 34.5);
                return fract(p.x * p.y);
            }
            float noise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                return mix(
                    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
                    f.y
                );
            }

            void main() {
                // 像素化网格 + 流动漩涡扭曲（既有 MC 16px 像素味又有高光影通透流动感）
                vec2 pUv = floor(vUv * vec2(32.0, 48.0)) / vec2(32.0, 48.0);
                vec2 c = pUv - 0.5;
                float r = length(c);
                float ang = atan(c.y, c.x);

                vec2 swirl1 = vec2(ang * 1.6 + r * 5.2 - uTime * 1.15, r * 4.4 - uTime * 0.65);
                vec2 swirl2 = vec2(ang * 2.4 - r * 4.0 + uTime * 0.85, r * 6.0 + uTime * 0.52);
                float n1 = noise(swirl1 * 1.8) * 0.6 + noise(swirl1 * 3.8 + 4.1) * 0.4;
                float n2 = noise(swirl2 * 2.1 + 7.3) * 0.65 + noise(pUv * 10.0 + vec2(0.0, uTime * 0.8)) * 0.35;
                float v = clamp(n1 * 0.58 + n2 * 0.48, 0.0, 1.0);

                vec3 deepCol = vec3(0.14, 0.01, 0.30);
                vec3 midCol = vec3(0.48, 0.07, 0.82);
                vec3 brightCol = vec3(0.84, 0.36, 1.14);
                vec3 col = mix(deepCol, midCol, smoothstep(0.24, 0.68, v));
                col = mix(col, brightCol, smoothstep(0.68, 0.94, v));

                // 边框微亮折射边缘
                vec2 edgeD = min(vUv, 1.0 - vUv);
                float rim = 1.0 - smoothstep(0.0, 0.10, min(edgeD.x, edgeD.y));
                col += vec3(0.22, 0.06, 0.38) * rim;
                float alpha = 0.84 + 0.12 * smoothstep(0.3, 0.85, v);
                gl_FragColor = vec4(col, alpha);
                #include <colorspace_fragment>
            }
        `,
    });

    const plane = new THREE.Mesh(new THREE.PlaneGeometry(widthWorld, heightWorld), mat);
    plane.renderOrder = 4;
    group.add(plane);

    // 从传送门溢散的紫罗兰能量颗粒
    const pCount = 26;
    const pPos = new Float32Array(pCount * 3);
    const pSeeds = [];
    for (let i = 0; i < pCount; i++) {
        pSeeds.push({
            x: (Math.random() - 0.5) * widthWorld * 0.92,
            y: (Math.random() - 0.5) * heightWorld * 0.90,
            dir: Math.random() < 0.5 ? 1 : -1,
            spd: 0.35 + Math.random() * 0.55,
            ph: Math.random() * Math.PI * 2,
        });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({
        color: 0xd06bff,
        size: 0.055,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(pGeo, pMat);
    pts.renderOrder = 6;
    group.add(pts);

    return {
        group,
        update(t) {
            uniforms.uTime.value = t;
            const attr = pGeo.attributes.position;
            for (let i = 0; i < pCount; i++) {
                const s = pSeeds[i];
                const prog = (t * s.spd + s.ph) % 1.0;
                const zOff = s.dir * (0.04 + prog * 0.42);
                const xOff = s.x + Math.sin(t * 2.2 + s.ph) * 0.06;
                const yOff = s.y + (prog - 0.3) * 0.16;
                attr.setXYZ(i, xOff, yOff, zOff);
            }
            attr.needsUpdate = true;
        },
    };
}

/** 黑色深空门面，分层的像素星点随视线移动。 */
export function createEndPortalMesh(widthWorld, depthWorld, centerPos = [0, 0, 0]) {
    const uniforms = {
        uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
        uniforms,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
            varying vec3 vWorldPos;
            void main() {
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vWorldPos = wp.xyz;
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            varying vec3 vWorldPos;
            float starLayer(vec2 p) {
                vec3 h = fract(floor(p).xyx * vec3(0.1031, 0.1030, 0.0973));
                h += dot(h, h.yzx + 33.33);
                h = fract((h.xxy + h.yzz) * h.zyx);
                vec2 q = abs(fract(p) - (0.2 + 0.6 * h.xy));
                float d = max(q.x, q.y);
                return (1.0 - smoothstep(0.065, 0.12, d)) * smoothstep(0.78, 1.0, h.z);
            }
            void main() {
                // 在相机平面取样，避免俯视时两套反向 UV 叠加把星点拉成长线。
                vec3 ray = mat3(viewMatrix) * (vWorldPos - cameraPosition);
                vec2 proj = ray.xy / max(0.01, -ray.z);
                vec3 col = vec3(0.001, 0.002, 0.004);
                for (int i = 0; i < 10; i++) {
                    float fi = float(i);
                    float ang = fi * 2.4;
                    mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
                    vec2 p = rot * (proj * (76.0 + fi * 23.0) + cameraPosition.xz * (0.4 + fi * 0.14));
                    float s = starLayer(p + vec2(13.7 * fi, uTime * (0.18 + fi * 0.05)));
                    vec3 tint = mix(vec3(0.08, 0.21, 0.43), vec3(0.23, 0.88, 0.7), fract(fi * 0.618));
                    col += tint * s / (1.0 + fi * 0.16);
                }
                gl_FragColor = vec4(col, 1.0);
                #include <colorspace_fragment>
            }
        `,
    });

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthWorld, depthWorld), mat);
    mesh.rotation.x = -Math.PI * 0.5;
    mesh.position.set(centerPos[0], centerPos[1], centerPos[2]);
    mesh.name = 'voxelium_end_portal_void';

    return {
        mesh,
        update(t) {
            uniforms.uTime.value = t;
        },
    };
}

/** 幽魂森林原版 sculk_soul_0..10 上升青蓝灵魂粒子群 */
export async function createSoulWispGroup(originsWorld = [], opts = {}) {
    const tex = await loadParticleTexture('soul_wisp.png');
    const frames = 11;
    const group = new THREE.Group();
    group.name = 'voxelium_soul_wisps';
    const sprites = [];
    const rise = opts.rise ?? 0.85;
    const speed = opts.speed ?? 0.22;
    const baseScale = opts.scale ?? 0.20;

    for (let i = 0; i < originsWorld.length; i++) {
        const origin = originsWorld[i];
        const tClone = tex.clone();
        tClone.needsUpdate = true;
        tClone.repeat.set(1 / frames, 1);
        tClone.offset.set(0, 0);
        const mat = new THREE.SpriteMaterial({
            map: tClone,
            transparent: true,
            opacity: 0.94,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            color: 0x7ef6ff,
        });
        mat.userData.ownMap = true;
        const sp = new THREE.Sprite(mat);
        sp.renderOrder = 6;
        group.add(sp);
        sprites.push({
            sprite: sp,
            tex: tClone,
            mat,
            origin,
            phase: i / Math.max(1, originsWorld.length),
            driftSeed: i * 2.13 + 0.7,
        });
    }

    return {
        group,
        update(t) {
            for (let i = 0; i < sprites.length; i++) {
                const s = sprites[i];
                const prog = (t * speed + s.phase) % 1.0;
                const frameIdx = Math.min(frames - 1, Math.floor(prog * frames));
                s.tex.offset.x = frameIdx / frames;
                const swayX = Math.sin(t * 1.4 + s.driftSeed) * 0.08 * prog;
                const swayZ = Math.cos(t * 1.15 + s.driftSeed) * 0.08 * prog;
                s.sprite.position.set(
                    s.origin[0] + swayX,
                    s.origin[1] + prog * rise,
                    s.origin[2] + swayZ
                );
                const sc = baseScale * (0.72 + prog * 0.55);
                s.sprite.scale.set(sc, sc, 1);
                const fadeIn = Math.min(1, prog / 0.16);
                const fadeOut = Math.min(1, (1 - prog) / 0.28);
                s.mat.opacity = 0.86 * fadeIn * fadeOut;
            }
        },
    };
}

/** 原版末地船船首末影龙首（采样 entity/dragon.png 256×256 展开图） */
export async function createDragonHeadProp(worldPos = [0, 0, 0], rotY = 0, scale = 0.24) {
    const tex = await loadEntityTexture('dragon.png');
    const mat = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xd0cce2,
        emissive: new THREE.Color(0x281e3a),
        emissiveIntensity: 0.55,
        roughness: 0.82,
        metalness: 0.08,
        alphaTest: 0.3,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf472ff });
    const root = new THREE.Group();
    const u = 1 / 16;

    // 龙颅 (16×16×16 @ 112,30) + 上吻 (12×5×16 @ 176,44) + 鼻孔 + 可动下颌 (12×4×16 @ 176,65) + 双角
    const skull = new THREE.Mesh(createMcBox(16, 16, 16, 256, 256, 112, 30), mat);
    skull.position.set(0, 8 * u, 0);
    const upperSnout = new THREE.Mesh(createMcBox(12, 5, 14, 256, 256, 176, 44), mat);
    upperSnout.position.set(0, 7 * u, 14 * u);
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, 4 * u, 7 * u);
    const lowerJaw = new THREE.Mesh(createMcBox(12, 4, 14, 256, 256, 176, 65), mat);
    lowerJaw.position.set(0, -1.5 * u, 7 * u);
    jawPivot.add(lowerJaw);

    for (const sx of [-4.5, 4.5]) {
        const horn = new THREE.Mesh(createMcBox(2, 4, 6, 256, 256, 0, 0), mat);
        horn.position.set(sx * u, 17.2 * u, -2 * u);
        root.add(horn);
        const nostril = new THREE.Mesh(createMcBox(2, 2, 4, 256, 256, 112, 0), mat);
        nostril.position.set(sx * 0.72 * u, 10.2 * u, 18.2 * u);
        root.add(nostril);
        const eye = new THREE.Mesh(new THREE.BoxGeometry(2.8 * u, 2.2 * u, 1.4 * u), eyeMat);
        eye.position.set(sx * 1.15 * u, 9.6 * u, 8.2 * u);
        root.add(eye);
    }

    root.add(skull, upperSnout, jawPivot);
    root.position.set(worldPos[0], worldPos[1], worldPos[2]);
    root.rotation.y = rotY;
    root.scale.setScalar(scale * 0.96);

    return {
        mesh: root,
        update(t) {
            jawPivot.rotation.x = 0.08 + Math.max(0, Math.sin(t * 2.1)) * 0.22;
        },
    };
}
