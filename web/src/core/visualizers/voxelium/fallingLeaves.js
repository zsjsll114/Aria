/* ============================================================
 * voxelium/fallingLeaves.js — 原版像素树冠飘落花瓣与落叶粒子
 *
 * 严格遵循原版 Minecraft 生态与材质：
 *   - 樱花树（cherry_leaves）采样原版 `cherry_0..3.png` 樱瓣粒子像素贴图；
 *   - 橡树 / 白桦 / 杜鹃采样原版 `leaf_0..3.png` 落叶粒子像素贴图；
 *   - 针叶云杉（spruce_leaves）不产生空中飘落针叶，改为地表铺设原版枯叶 `leaf_litter`。
 * ============================================================ */

// row=0 对应 particles_leaves.png 上排 cherry_0..3（3×3 原版小樱瓣）；row=1 对应下排 leaf_0..3（5×5 原版落叶）
const foliage = {
    cherry_leaves: { color: [1.04, 1.0, 1.02], size: 0.23, speed: 0.74, row: 0 },
    birch_leaves: { color: [0.95, 0.80, 0.28], size: 0.26, speed: 1.08, row: 1 },
    oak_leaves: { color: [0.46, 0.78, 0.24], size: 0.27, speed: 1.02, row: 1 },
    azalea_leaves: { color: [0.92, 0.56, 0.80], size: 0.24, speed: 0.78, row: 1 },
};

export function collectLeafPaths(world) {
    const paths = [];
    const { sizeX, sizeY, sizeZ } = world;
    const directions = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]];
    for (let y = 2; y < sizeY; y++) {
        for (let z = 0; z < sizeZ; z++) {
            for (let x = 0; x < sizeX; x++) {
                const cell = world.get(x, y, z);
                const species = cell && foliage[cell.id];
                if (!species) continue;
                // 先找树冠下方的空隙，再尝试探出树冠的侧枝。
                const seed = (x * 197 + z * 97 + y * 61) % 997;
                for (let i = 0; i < directions.length; i++) {
                    const [dx, dz] = directions[i === 0 ? 0 : 1 + (i + seed) % 4];
                    const sx = x + dx;
                    const sz = z + dz;
                    if (!world.inBounds(sx, y, sz) || (i && world.get(sx, y, sz))) continue;
                    let floor = y;
                    while (floor > 0 && !world.get(sx, floor - 1, sz)) floor--;
                    if (y - floor < 2) continue;

                    // 落点可以顺风偏向相邻空列，屋顶、树枝、水面会截住飘落轨迹。
                    const windX = dx || (dz ? 0 : seed % 2 ? 1 : -1);
                    const windZ = dz;
                    let drift = 0;
                    for (let j = 1; j <= 2; j++) {
                        const tx = sx + windX * j;
                        const tz = sz + windZ * j;
                        if (!world.inBounds(tx, y, tz)) break;
                        let level = y;
                        while (level > floor && !world.get(tx, level - 1, tz)) level--;
                        if (level > floor || !world.get(tx, floor - 1, tz)) break;
                        drift = j;
                    }
                    paths.push({
                        origin: [sx + 0.5 - dx * 0.4 - sizeX / 2, y, sz + 0.5 - dz * 0.4 - sizeZ / 2],
                        motion: [windX * drift + dx * 0.4, y - floor, windZ * drift + dz * 0.4],
                        species,
                        variant: seed % 4,
                        seed: seed / 997,
                    });
                    break;
                }
            }
        }
    }
    // 不按扫描顺序截取，避免低画质下粒子集中在最矮的树上。
    return paths.sort((a, b) => a.seed - b.seed);
}

export function createLeafDrift(THREE, paths, spriteTex = null) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    ], 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
        0, 0, 1, 0, 1, 1, 0, 1,
    ], 2));

    const origins = [];
    const motions = [];
    const colors = [];
    const sprites = [];
    const count = Math.min(48, paths.length);
    for (let i = 0; i < count; i++) {
        const path = paths[Math.floor(i * paths.length / count)];
        origins.push(...path.origin, path.seed);
        motions.push(...path.motion, path.species.speed);
        colors.push(...path.species.color, path.species.size);
        sprites.push(path.variant, path.species.row);
    }
    geometry.instanceCount = count;
    geometry.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(new Float32Array(origins), 4));
    geometry.setAttribute('aMotion', new THREE.InstancedBufferAttribute(new Float32Array(motions), 4));
    geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(colors), 4));
    geometry.setAttribute('aSprite', new THREE.InstancedBufferAttribute(new Float32Array(sprites), 2));

    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
            uTime: { value: 0 },
            uSpriteMap: { value: spriteTex || null },
            uHasSprite: { value: spriteTex ? 1.0 : 0.0 },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            attribute vec4 aOrigin;
            attribute vec4 aMotion;
            attribute vec4 aColor;
            attribute vec2 aSprite;
            varying vec2 vSpriteUv;
            varying vec4 vColor;
            void main() {
                float seed = aOrigin.w;
                float duration = aMotion.y / aMotion.w;
                float phase = fract(seed * 53.7 + uTime / (duration + 2.2 + 3.0 * seed));
                float t = min(1., phase * (duration + 2.2 + 3.0 * seed) / duration);
                float flutter = uTime * (2.6 + seed * 1.7) + 45.0 * seed;
                vec3 center = aOrigin.xyz + aMotion.xyz * vec3(t, -t, t);
                center.xz += vec2(sin(flutter), cos(0.72 * flutter)) * 0.28 * sin(t * 3.14159);
                vec4 view = modelViewMatrix * vec4(center, 1.);
                float angle = flutter * 0.42 + 0.65 * sin(flutter);
                vec2 quad = position.xy * aColor.w;
                vec2 rotated = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * quad;
                view.xy += rotated * length(modelMatrix[0].xyz);

                // 4x2 精灵图定位（3% 内缩防边缘采样渗漏）：row=0 顶排 cherry_0..3，row=1 底排 leaf_0..3
                float col = aSprite.x;
                float rowFromBot = 1.0 - aSprite.y;
                vec2 cellUv = uv * 0.94 + 0.03;
                vSpriteUv = vec2((col + cellUv.x) * 0.25, (rowFromBot + cellUv.y) * 0.5);

                float fade = smoothstep(0., 0.08, t) * (1. - smoothstep(0.86, 1., t));
                vColor = vec4(aColor.rgb * (0.88 + 0.14 * sin(flutter)), fade);
                gl_Position = projectionMatrix * view;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform sampler2D uSpriteMap;
            uniform float uHasSprite;
            varying vec2 vSpriteUv;
            varying vec4 vColor;
            void main() {
                vec4 tex = uHasSprite > 0.5 ? texture2D(uSpriteMap, vSpriteUv) : vec4(1.0);
                if (tex.a < 0.25) discard;
                gl_FragColor = vec4(tex.rgb * vColor.rgb, tex.a * vColor.a);
                #include <colorspace_fragment>
            }
        `,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'voxel_falling_leaves';
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    return mesh;
}
