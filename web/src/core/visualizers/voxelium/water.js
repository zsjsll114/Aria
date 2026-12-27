import { ATLAS_TILES, ATLAS_CELL, ATLAS_TILE, ATLAS_W, ATLAS_H } from './atlasMeta.js';

const columns = ATLAS_W / ATLAS_CELL;
const [waterX, waterY] = ATLAS_TILES.water_still;
function tileId(name) {
    const [x, y] = ATLAS_TILES[name] || ATLAS_TILES.stone;
    return 1 + y * columns + x;
}

// 体素按 X、Y、Z 排列，与 Data3DTexture 一致。0 表示光线可穿过。
export function storeWaterCell(volume, world, x, y, z, def, light) {
    if (!def.tiles || (!def.solid && !def.aoOpaque && !def.light && def.shape !== 'path')) return;
    const i = 4 * (x + world.sizeX * (y + world.sizeY * z));
    volume[i] = tileId(def.tiles.top);
    volume[i + 1] = tileId(def.tiles.south);
    volume[i + 2] = Math.min(255, 190 * (light[0] + light[1] + light[2]) / 3);
    volume[i + 3] = def.light ? 255 : 0;
}

export function createWaterMaterial(THREE, compiled, atlases, uniforms, detailed) {
    const volume = new THREE.Data3DTexture(compiled.waterCells, ...compiled.size);
    volume.needsUpdate = true;
    Object.assign(uniforms, {
        uCells: { value: volume },
        uBlocks: { value: atlases.diffuse },
        uGrid: { value: new THREE.Vector3(...compiled.size) },
    });
    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        // 水帘内角和石柱共边。半像素斜率偏移让抗锯齿采样点优先覆盖水面。
        polygonOffset: true,
        polygonOffsetFactor: -0.5,
        polygonOffsetUnits: -1,
        defines: { MAX_STEPS: detailed ? 22 : 8 },
        vertexShader: /* glsl */ `
            uniform vec3 uGrid;
            uniform float uTime;
            attribute vec3 color;
            varying vec3 vColor, vP, vEye, vNormal;
            varying float vFalling;
            void main() {
                vColor = color;
                vFalling = max(0., -uv.x);
                vNormal = normal;
                vec3 pos = position;
                vec2 xz = pos.xz + 0.5 * uGrid.xz;
                // uv.y 存储波浪权重：水面与侧面顶沿共用同一波高方程，彻底消除水面与侧面分离；瀑布衔接缝为 0 保证严丝合缝！
                float waveMask = clamp(uv.y, 0.0, 1.0);
                if (waveMask > 0.001) {
                    pos.y += waveMask * (
                        0.015 * sin(dot(xz, vec2(2.3, 1.2)) + uTime * 1.45)
                      + 0.008 * sin(dot(xz, vec2(-1.4, 3.7)) - uTime * 1.8)
                    );
                }
                vP = vec3(xz.x, pos.y, xz.y);
                vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz - pos;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform highp sampler3D uCells;
            uniform sampler2D uBlocks;
            uniform vec3 uGrid, uSunDir, uSkyTop, uSkyHorizon, uSunColor, uCloudColor;
            uniform vec3 uShallowColor, uDeepColor, uBounceColor;
            uniform float uSpecGain, uTime, uCloudStrength;
            varying vec3 vColor, vP, vEye, vNormal;
            varying float vFalling;

            // 沿网格边界前进，返回命中方块的颜色和水中的实际行程。
            vec4 trace(vec3 p, vec3 ray, vec3 miss) {
                vec3 cell = floor(p);
                vec3 stepDir = sign(ray);
                vec3 delta = 1. / max(abs(ray), vec3(0.00001));
                vec3 next = (0.5 + stepDir * (cell + 0.5 - p)) * delta;
                for (int i = 0; i < MAX_STEPS; i++) {
                    float d = min(next.x, min(next.y, next.z));
                    vec3 axis = step(next, vec3(d));
                    cell += axis * stepDir;
                    next += axis * delta;
                    if (any(lessThan(cell, vec3(0.))) || any(greaterThanEqual(cell, uGrid))) break;
                    vec4 info = texelFetch(uCells, ivec3(cell), 0);
                    if (info.x == 0.) continue;
                    vec3 hit = fract(p + ray * d);
                    vec2 uv = axis.y > 0. ? hit.xz : vec2(axis.x > 0. ? hit.z : hit.x, 1. - hit.y);
                    float id = floor(mix(info.y, info.x, axis.y) * 255. + 0.5) - 1.;
                    vec2 tile = vec2(mod(id, ${columns}.), floor(id / ${columns}.));
                    vec2 st = (tile * ${ATLAS_CELL}. + 1. + uv * 16.) / vec2(${ATLAS_W}., ${ATLAS_H}.);
                    vec4 block = textureLod(uBlocks, vec2(st.x, 1. - st.y), 0.);
                    if (block.a < 0.42) continue;
                    vec3 light = vec3((0.52 + 0.44 * axis.y) * info.z * 1.06) + info.w * vec3(1.55, 1.20, 0.78);
                    return vec4(block.rgb * light, d);
                }
                return vec4(miss, 30.);
            }

            // 取图集原有水纹的蓝通道作为明暗遮罩。定位到像素中心，避免读到相邻方块。
            float waterPattern(vec2 uv) {
                vec2 pixel = floor(fract(uv) * ${ATLAS_TILE}.) + 0.5;
                vec2 st = (vec2(${waterX * ATLAS_CELL + 1}., ${waterY * ATLAS_CELL + 1}.) + pixel)
                          / vec2(${ATLAS_W}., ${ATLAS_H}.);
                return smoothstep(0.26, 0.68, textureLod(uBlocks, vec2(st.x, 1. - st.y), 0.).b);
            }

            void main() {
                vec2 p = vP.xz;
                float t = uTime;
                vec3 V = normalize(vEye);
                vec3 N = normalize(vNormal);
                float top = step(0.42, N.y);
                vec2 slope = vec2(2.3, 1.2) * 0.016 * cos(dot(p, vec2(2.3, 1.2)) + t * 1.45)
                           + vec2(-1.4, 3.7) * 0.009 * cos(dot(p, vec2(-1.4, 3.7)) - t * 1.8);
                float ripple = sin(6.3 * p.x + 2.1 * p.y + t);
                slope += vec2(0.023, -0.027) * sin(dot(p, vec2(7., -10.)) + ripple + t * 2.4)
                       + vec2(0.009, 0.019) * sin(dot(p, vec2(12., 14.)) - 3. * t - ripple);
                N = normalize(N - top * vec3(slope.x, 0., slope.y));
                vec3 R = reflect(-V, N);
                float fresnel = 0.035 + 0.94 * pow(1. - max(dot(N,V), 0.), 4.);
                vec3 sky = mix(uSkyHorizon, uSkyTop, smoothstep(-0.1, 0.85, R.y));
                sky = mix(sky, uCloudColor, uCloudStrength * 0.12);
                vec3 origin = vP - vNormal * 0.003;
                vec3 mirror = sky;
                if (top > 0.) {
                    vec4 reflection = trace(origin, R, sky);
                    // 远处的倒影跨越多个波面，沿反射方向两侧采样，避免洞顶在水中形成硬边。
                    vec3 reflected = reflection.rgb;
                    #if MAX_STEPS > 8
                        vec3 tilt = vec3(0.012, 0.046, -0.016);
                        vec3 left = trace(origin, normalize(R - tilt), sky).rgb;
                        vec3 right = trace(origin, normalize(R + tilt), sky).rgb;
                        reflected = reflected * 0.5 + 0.25 * (left + right);
                    #endif
                    float haze = smoothstep(2., 10., reflection.w);
                    mirror = mix(reflected, sky, 0.12 + 0.64 * haze);
                    float glint = pow(max(dot(R, uSunDir), 0.), 110.);
                    mirror += uSunColor * glint * uSpecGain * 4. * smoothstep(4., 12., reflection.w);
                }
                // 真实深潭水光学：兼顾透射行程与垂向落差，近岸浅滩澄澈见底、深槽随深度快速沉入幽碧深蓝！
                vec3 through = refract(-V, normalize(mix(vNormal, N, 0.58)), mix(0.84, 0.80, top));
                vec4 bed = trace(origin, through, uDeepColor);
                float pathD = min(bed.w, 8.0);
                float vertD = max(0.0, origin.y - (origin + through * pathD).y);
                float effDepth = mix(pathD * 0.96, pathD * 1.18 + vertD * 0.82, top);
                vec3 extinct = mix(vec3(1.55, 0.78, 0.50), vec3(2.35, 1.15, 0.72), top);
                vec3 trans = exp(-effDepth * extinct);
                vec3 body = mix(uShallowColor, uDeepColor, 1.0 - exp(-effDepth * 0.95));
                vec2 q = p + through.xz * pathD;
                vec2 flow = q + 0.17 * sin(q.yx * 3.4 + vec2(t, -t) * 0.63);
                float net = sin(dot(flow, vec2(5.6, -2.4)) - 0.7 * t)
                          + sin(dot(flow, vec2(2.7, 5.1)) + 0.88 * t)
                          + sin(dot(flow, vec2(3.6, -7.8)) - t);
                float band = 1. - smoothstep(0., 0.35, abs(net));
                vec3 light = mix(vec3(0.62), vColor, 0.68);
                float bedShadow = exp(-0.28 * effDepth);
                vec3 submergedBed = bed.rgb * (0.78 + band * 0.38 * exp(-0.20 * effDepth)) * bedShadow;
                vec3 water = mix(body * light, submergedBed, trans);
                water += uBounceColor * (band * 0.036 + 0.014) * exp(-0.52 * effDepth);
                vec3 col = mix(water, mirror, top * (0.085 + 0.74 * fresnel));
                float alpha = mix(0.92, 0.96, top);
                if (vFalling > 0.5) {
                    float across = abs(vNormal.x) > abs(vNormal.z) ? p.y : p.x;
                    // 静水瓦片的波纹横向延展，转向后沿落差流动。错开相邻水柱的重复纹理。
                    float phase = floor(across) * 0.4375;
                    float pattern = waterPattern(vec2(-vP.y - t * 0.75 + phase, across));
                    float foam = smoothstep(1.86, 2., vFalling) * pattern;
                    float sun = max(0., dot(vNormal, uSunDir));
                    vec3 curtain = mix(uDeepColor, uShallowColor, 0.39 + 0.36 * pattern + 0.18 * sun);
                    curtain *= mix(vec3(1.), light, 0.35);
                    curtain = mix(curtain, uSkyHorizon, 0.15 * pattern + 0.12 * foam);
                    col = mix(col, curtain, mix(0.84, 0.55, top));
                    alpha = 0.84;
                } else if (top > 0.5) {
                    col *= 0.98 + 0.14 * waterPattern(p);
                }
                gl_FragColor = vec4(col, alpha);
                #include <colorspace_fragment>
            }
        `,
    });
    material.addEventListener('dispose', () => volume.dispose());
    return material;
}
