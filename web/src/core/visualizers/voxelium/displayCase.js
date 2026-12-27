import { THREE } from '../hakoniwa/threeRef.js';

import { reliefGeometry } from './reliefLetters.js';

const CASE_WIDTH = 4.58;
const CORNER = 0.265;
const LID_HEIGHT = 4.07;
export const BASE_HEIGHT = 0.55;

// 沿同一圆角轮廓扫出玻璃、底座和转场光带。水平圆角和上下倒圆独立控制。
function shell(width, height, topBevel, bottomBevel = 0) {
    const positions = [];
    const normals = [];
    const uv = [];
    const indices = [];
    const radius = CORNER + (width - CASE_WIDTH) / 2;
    const center = width / 2 - radius;
    const steps = 12;
    const stride = 4 * (steps + 1);

    function ring(y, inset, tilt) {
        const start = positions.length / 3;
        for (let corner = 0; corner < 4; corner++) {
            const cx = corner === 0 || corner === 3 ? center : -center;
            const cz = corner < 2 ? center : -center;
            for (let i = 0; i <= steps; i++) {
                const angle = (corner + i / steps) * Math.PI / 2;
                const x = Math.cos(angle);
                const z = Math.sin(angle);
                positions.push(cx + (radius - inset) * x, y, cz + (radius - inset) * z);
                normals.push(x * Math.cos(tilt), Math.sin(tilt), z * Math.cos(tilt));
                uv.push((corner + i / steps) / 4, y / height + 0.5);
            }
        }
        if (!start) return;
        for (let i = 0; i < stride; i++) {
            const a = start + i;
            const b = start + (i + 1) % stride;
            indices.push(a - stride, a, b, a - stride, b, b - stride);
        }
    }

    function edge(sign, bevel) {
        const slices = bevel ? 6 : 0;
        for (let i = 0; i <= slices; i++) {
            const tilt = (sign < 0 ? i - slices : i) * Math.PI / 12;
            const y = sign * (height / 2 - bevel) + bevel * Math.sin(tilt);
            ring(y, bevel * (1 - Math.cos(tilt)), tilt);
        }
    }

    edge(-1, bottomBevel);
    edge(1, topBevel);
    const last = positions.length / 3 - stride;
    for (let i = 1; i < stride - 1; i++) {
        if (topBevel) indices.push(last, last + i + 1, last + i);
        if (bottomBevel) indices.push(0, i, i + 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    return geometry;
}

export function scanGeometry(height) {
    return shell(CASE_WIDTH + 0.01, height, 0);
}

const vertexShader = /* glsl */ `
    varying vec3 vPos;
    varying vec3 vNormalW;
    varying vec3 vEye;
    void main() {
        vPos = position;
        vNormalW = mat3(modelMatrix) * normal;
        vec4 world = modelMatrix * vec4(position, 1.);
        vEye = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

// 只在掠射角和弧面上显出厚度，中央接缝让开主体。
export function createGlassCover() {
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
            uTint: { value: new THREE.Color(0xb4dbe1) },
            uOpacity: { value: 1 },
        },
        vertexShader,
        fragmentShader: /* glsl */ `
            uniform vec3 uTint;
            uniform float uOpacity;
            varying vec3 vPos;
            varying vec3 vNormalW;
            varying vec3 vEye;
            void main() {
                vec3 n = normalize(vNormalW);
                vec3 eye = normalize(vEye);
                vec3 reflected = reflect(-eye, n);
                float grazing = 1. - min(1., abs(dot(n, eye)));
                float fresnel = grazing * grazing * grazing;
                float lid = smoothstep(0.95, 1., n.y);
                float height = smoothstep(-1.8, 2.0, vPos.y);
                float corner = abs(2. * n.x * n.z);
                float outside = smoothstep(0.36, 0.95, grazing);
                // 通过倒圆处的法线定位抛光边，宽度随屏幕像素变化。
                float aa = max(fwidth(n.y), 0.05);
                float lip = 1. - smoothstep(0., aa + 0.065, abs(n.y - 0.67));
                float sweep = dot(reflected, vec3(0.68, 0.18, -0.71));
                float width = max(fwidth(sweep), 0.018);
                float gleam = 1. - smoothstep(0., width + 0.048, abs(sweep - 0.42));
                float soft = 1. - smoothstep(0., 0.43, abs(sweep + 0.48));
                float side = (1. - lid) * (0.10 * fresnel + 0.065 * outside);
                float stripe = gleam * (0.012 + side) + soft * height * 0.022;
                float polish = lip * (0.16 + 0.16 * soft) + corner * 0.009;
                float alpha = 0.003 + side + stripe + polish + 0.033 * lid;
                vec3 color = mix(uTint, vec3(1.1, 1.15, 1.18), min(1., stripe * 3. + lip * 0.71));
                if (!gl_FrontFacing) {
                    alpha *= 0.60;
                    color *= vec3(0.28, 0.52, 0.55);
                }
                gl_FragColor = vec4(color, alpha * uOpacity);
                #include <colorspace_fragment>
            }
        `,
    });
    const cover = new THREE.Mesh(shell(CASE_WIDTH, LID_HEIGHT, 0.092), material);
    cover.name = 'voxelium_glass_case';
    cover.position.y = LID_HEIGHT / 2;
    cover.renderOrder = 10;
    return cover;
}

// 实木纹理以木料坐标为准。沿 X 轴锯开的两面呈长纹，端面露出同一组年轮。
const surfaceNoise = /* glsl */ `
    float hash(vec2 p) {
        vec3 v = fract(p.xyx * vec3(.1031, .1030, .0973));
        v += dot(v, v.yzx + 33.33);
        return fract((v.x + v.y) * v.z);
    }
    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
                   mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
    }
`;

function walnutMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: { uVoid: { value: false } },
        vertexShader,
        fragmentShader: /* glsl */ `
            ${surfaceNoise}
            uniform bool uVoid;
            varying vec3 vPos;
            varying vec3 vNormalW;
            varying vec3 vEye;
            void main() {
                vec3 n = normalize(vNormalW);
                vec3 eye = normalize(vEye);
                vec3 p = vPos;
                // 末地的星空内衬仅覆盖玻璃罩内侧，保留外沿和底脚的木纹。
                if (uVoid && p.y > 0.2 && n.y > 0.98) {
                    vec2 corner = max(abs(p.xz) - vec2(1.98), vec2(0.));
                    if (length(corner) < 0.27) {
                        vec2 q = p.xz * 14.;
                        float star = smoothstep(0.94, 1., hash(floor(q))) *
                            (1. - smoothstep(0.02, 0.19, length(fract(q) - 0.5)));
                        float haze = noise(p.xz * 1.6 + 0.9 * noise(p.xz * 4.2));
                        vec3 color = vec3(0.006,0.003,0.018) + vec3(0.045,0.012,0.084) * haze * haze;
                        gl_FragColor = vec4(color + star * vec3(0.44,0.33,0.75), 1.);
                        #include <colorspace_fragment>
                        return;
                    }
                }
                // 偏心木芯与纵向缓弯形成弦切山纹。两端的年轮随木芯连续变化。
                vec2 center = vec2(-0.56, 0.53) + vec2(0.12 * sin(p.x * 1.24), 0.08 * cos(p.x * 1.6));
                vec2 end = p.yz - center;
                float radius = length(end * vec2(1.44, 0.83));
                float bend = noise(vec2(p.x * 1.25, radius * 4.)) - 0.5;
                float ring = radius * 24. + bend * 1.17 + 0.28 * noise(p.yz * 8.);
                float latewood = smoothstep(0.25, 1., sin(6.283185 * ring));
                latewood = mix(latewood, 0.35, smoothstep(0.18, 0.76, fwidth(ring)));
                float fiber = noise(vec2(p.x * 3., ring * 6.));
                float pores = noise(vec2(p.x * 24. + p.z * 7., ring * 14.));
                float stain = noise(vec2(p.x * 1.3, radius * 6.));
                float value = 0.23 + 0.40 * stain + 0.28 * fiber - 0.19 * latewood + 0.14 * (pores - 0.5);
                vec3 wood = mix(vec3(0.016, 0.005, 0.002), vec3(0.196, 0.065, 0.027), clamp(value, 0., 1.));
                float light = dot(n, normalize(vec3(-0.3, 0.72, 0.85)));
                float gloss = pow(max(0., dot(n, normalize(eye + vec3(-0.35, 0.65, 0.85)))), 22.);
                float bevel = max(0., 4. * n.y * (1. - n.y));
                vec3 color = wood * (0.65 + 0.48 * light) + vec3(1.,0.8,0.59) * (0.036 * gloss + 0.025 * bevel);
                gl_FragColor = vec4(color, 1.);
                #include <colorspace_fragment>
            }
        `,
    });
}

const PLATE_WIDTH = 2.66;
const PLATE_HEIGHT = 0.4;

// 黄铜牌的切角、卷边和暗槽都沿实体轮廓生成，转到侧面仍能看见厚度。
// 两片独立弧面沿槽口截断。切面向下接到槽底，侧看能透过槽口看到另一侧。
function screwHead() {
    const vertices = [];
    const indices = [];
    const gap = 0.006;
    const steps = 36;
    const profile = [[gap, 0.025], [0.015, 0.024], [0.026, 0.021], [0.036, 0.016],
        [0.041, 0.011], [0.043, 0.006], [0.043, 0]];
    const add = (x, y, z) => {
        vertices.push(x, y, z);
        return vertices.length / 3 - 1;
    };
    for (const sign of [-1, 1]) {
        let previous;
        for (const [r, z] of profile) {
            const angle = Math.asin(gap / r);
            const row = [];
            for (let i = 0; i <= steps; i++) {
                const a = angle + (Math.PI - angle * 2) * i / steps;
                row.push(r === gap && i ? row[0] : add(sign * r * Math.cos(a), sign * r * Math.sin(a), z));
                if (i && previous) {
                    indices.push(previous[i - 1], row[i - 1], row[i]);
                    if (previous[i - 1] !== previous[i]) indices.push(previous[i - 1], row[i], previous[i]);
                }
            }
            previous = row;
        }
        for (const side of [-1, 1]) {
            let last;
            for (const [r, z] of profile) {
                const x = sign * side * Math.sqrt(r * r - gap * gap);
                const top = add(x, sign * gap, z);
                const bottom = add(x, sign * gap, 0);
                if (last) {
                    const [a, b] = last;
                    if (side > 0) indices.push(a, b, top, b, bottom, top);
                    else indices.push(a, top, b, b, top, bottom);
                }
                last = [top, bottom];
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const head = new THREE.Mesh(geometry, reliefMetal(false));
    head.name = 'voxelium_slotted_screw';
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.049, 0.006, 48),
        new THREE.MeshBasicMaterial({ color: 0x361d10 }));
    seat.rotation.x = Math.PI / 2;
    seat.position.z = -0.003;
    head.add(seat);
    return head;
}

function reliefMetal(letters) {
    return new THREE.ShaderMaterial({
        uniforms: { uLetters: { value: letters } },
        vertexShader,
        fragmentShader: /* glsl */ `
            uniform bool uLetters;
            varying vec3 vPos;
            varying vec3 vNormalW;
            varying vec3 vEye;
            void main() {
                vec3 n = normalize(vNormalW);
                vec3 lamp = normalize(vec3(-0.48, 0.86, 0.62));
                float light = max(dot(lamp, n), 0.);
                float glint = pow(max(dot(n, normalize(lamp + normalize(vEye))), 0.), 30.);
                vec3 bronze = vec3(0.61, 0.33, 0.11) * (0.15 + 0.86 * light);
                bronze += vec3(1., 0.81, 0.52) * glint;
                if (uLetters) {
                    // 仿发黑铜字，只有凸起的切边露出抛光黄铜。
                    bronze = mix(bronze * (0.56 + light * 0.94), vec3(0.027, 0.011, 0.005),
                        smoothstep(0.91, 0.99, n.z));
                } else {
                    // 槽内壁背光，和面向外侧的弧面区分开。
                    float cavity = (1. - smoothstep(0.006, 0.007, abs(vPos.y))) * (1. - abs(n.z));
                    bronze *= (0.26 + 0.74 * smoothstep(0., 0.016, vPos.z)) * (1. - 0.91 * cavity);
                }
                gl_FragColor = vec4(bronze, 1.);
                #include <colorspace_fragment>
            }
        `,
    });
}

export function updateInscription(base, image) {
    const mesh = base.userData.letters;
    const geometry = reliefGeometry(image, PLATE_WIDTH);
    mesh.geometry.dispose();
    mesh.geometry = geometry;
}

function brassPlate() {
    const x = PLATE_WIDTH / 2;
    const y = PLATE_HEIGHT / 2;
    const cut = 0.064;
    const profile = new THREE.Shape();
    profile.moveTo(-x + cut, -y);
    for (const [px, py] of [
        [x - cut, -y], [x, -y + cut], [x, y - cut], [x - cut, y],
        [-x + cut, y], [-x, y - cut], [-x, -y + cut],
    ]) {
        profile.lineTo(px, py);
    }
    profile.closePath();
    const geometry = new THREE.ExtrudeGeometry(profile, {
        depth: 0.019, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3,
    });
    const material = new THREE.ShaderMaterial({
        uniforms: {
            uHalf: { value: new THREE.Vector2(x, y) },
            uCut: { value: cut },
        },
        vertexShader,
        fragmentShader: /* glsl */ `
            ${surfaceNoise}
            uniform vec2 uHalf;
            uniform float uCut;
            varying vec3 vPos;
            varying vec3 vNormalW;
            varying vec3 vEye;
            void main() {
                vec2 p = vPos.xy;
                vec3 n = normalize(vNormalW);
                vec3 eye = normalize(vEye);
                vec2 inset = uHalf - abs(p);
                float d = min(min(inset.x, inset.y), (inset.x + inset.y - uCut) * 0.7071);
                float aa = max(0.001, fwidth(d) * 0.59);
                float border = 1. - smoothstep(0.002, 0.005 + aa, abs(d - 0.026));
                float patina = noise(p * 6.2) * 0.68 + noise(p * 28.) * 0.32;
                float brush = noise(p * vec2(22., 210.));
                float polish = 0.355 + 0.18 * sin(4.2 * p.x + 2.4 * eye.x + p.y * 3.) + 0.20 * patina;
                vec3 brass = mix(vec3(0.18,0.070,0.021), vec3(0.80,0.485,0.202), polish);
                brass *= 0.96 + 0.08 * brush;
                brass *= 0.33 + 0.67 * smoothstep(0., 0.105, d + 0.054 * (patina - 0.44));
                brass *= 1. - 0.57 * border;
                vec3 lamp = normalize(vec3(-0.55, 0.9, 0.65));
                float spec = pow(max(0., dot(reflect(-eye, n), lamp)), 12.);
                brass += vec3(1.,0.87,0.57) * 0.55 * spec;
                brass *= 0.42 + 0.58 * max(0., n.z);

                // 钉头在铜板上的接触阴影。
                float r = length(vec2(abs(p.x) - uHalf.x + 0.118, p.y));
                brass *= 0.37 + 0.63 * smoothstep(0.042, 0.063, r);
                gl_FragColor = vec4(brass, 1.);
                #include <colorspace_fragment>
            }
        `,
    });
    const plate = new THREE.Mesh(geometry, material);
    plate.name = 'voxelium_engraved_brass';
    return plate;
}

export function createPlinth() {
    const base = new THREE.Group();
    base.name = 'voxelium_plinth';
    const walnut = walnutMaterial();
    base.userData.voidSurface = walnut.uniforms.uVoid;
    const body = new THREE.Mesh(shell(4.69, BASE_HEIGHT, 0.06, 0.035), walnut);
    body.position.y = -BASE_HEIGHT / 2;
    base.add(body);

    const foot = new THREE.Mesh(shell(4.77, 0.09, 0.033, 0.029), walnut);
    foot.position.y = -BASE_HEIGHT - 0.045;
    base.add(foot);

    const plate = brassPlate();
    plate.position.set(0, body.position.y - 0.008, 4.69 / 2 - 0.006);
    base.add(plate);
    for (const side of [-1, 1]) {
        const screw = screwHead();
        screw.position.set(side * (PLATE_WIDTH / 2 - 0.118), 0, 0.036);
        screw.rotation.z = side < 0 ? 0.52 : -0.38;
        plate.add(screw);
    }
    const letters = new THREE.Mesh(new THREE.BufferGeometry(), reliefMetal(true));
    letters.name = 'voxelium_raised_letters';
    letters.position.z = 0.031;
    plate.add(letters);
    base.userData.letters = letters;
    return base;
}
