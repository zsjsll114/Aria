/* 石窟水钟 · 漏壶内的水与铜口的接触线、断颈和水面回弹。
 * 四个落点共用两份几何，着色器只接收当前节拍，不依赖上一帧。 */
import { THREE } from '../threeRef.js';

const ease = x => {
    const s = Math.max(0, Math.min(1, x));
    return s * s * (3 - 2 * s);
};

// Each row stores radii for the free, pendant and pinched states. Keeping
// both poles fixed lets the lower pole touch the actual moving water plane.
function dropGeometry(ultra) {
    const g = new THREE.SphereGeometry(1, ultra ? 22 : 14, 16);
    g.translate(0, 1, 0).scale(1, 0.5, 1);
    const p = g.attributes.position;
    const shapes = [], slopes = [];
    function radius(h, stage) {
        const circle = 2 * Math.sqrt(h * (1 - h));
        if (!stage) return circle;
        const neck = ease((h - 0.2) / 0.62);
        const shoulder = stage === 1 ? 0.85 : 1.14;
        const lip = stage === 1 ? 0.61 : 0.13;
        return (1.19 - shoulder * neck) * circle + lip * ease((h - 0.79) / 0.2) * ease((1 - h) / 0.009);
    }
    for (let i = 0; i < p.count; i++) {
        const h = p.getY(i), lo = Math.max(0, h - 0.006), hi = Math.min(1, h + 0.006);
        for (let k = 0; k < 3; k++) {
            shapes.push(radius(h, k));
            slopes.push((radius(lo, k) - radius(hi, k)) / (hi - lo));
        }
    }
    g.setAttribute('shapes', new THREE.Float32BufferAttribute(shapes, 3));
    g.setAttribute('slopes', new THREE.Float32BufferAttribute(slopes, 3));
    return g;
}

// An annular sheet, its returning central column and three tiny secondary
// droplets share a draw. 'flight' is zero on the sheet, otherwise stores
// azimuth, maximum height and time aloft for an individual spray particle.
function splashGeometry(ultra) {
    const disk = new THREE.RingGeometry(0.0001, 1, ultra ? 40 : 24, ultra ? 16 : 12);
    disk.rotateX(-Math.PI / 2);
    const vertices = Array.from(disk.attributes.position.array);
    const indices = Array.from(disk.index.array);
    const flight = new Array(vertices.length).fill(0);
    const sphere = new THREE.SphereGeometry(1, ultra ? 8 : 6, 5);
    for (const [angle, apex, duration] of [[0.34, 0.174, 0.161], [2.8, 0.221, 0.194], [4.45, 0.138, 0.134]]) {
        const offset = vertices.length / 3;
        for (const j of sphere.index.array) indices.push(offset + j);
        vertices.push(...sphere.attributes.position.array);
        for (let i = 0; i < sphere.attributes.position.count; i++) flight.push(angle, apex, duration);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    g.setAttribute('flight', new THREE.Float32BufferAttribute(flight, 3));
    g.setIndex(indices);
    return g;
}

const varyings = `
    varying vec3 viewNormal;
    varying vec3 toEye;
    varying float film;
`;

const dropVertex = varyings + `
    attribute vec3 shapes;
    attribute vec3 slopes;
    uniform vec3 weights;
    void main() {
        vec2 radial = position.xz / max(0.0001, length(position.xz));
        vec3 p = vec3(radial.x, position.y, radial.y);
        p.xz *= dot(shapes, weights);
        viewNormal = normalize(normalMatrix * vec3(radial.x, dot(slopes, weights), radial.y));
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        toEye = -view.xyz;
        film = 1.0;
        gl_Position = projectionMatrix * view;
    }`;

const splashVertex = varyings + `
    attribute vec3 flight;
    uniform float phase;
    void main() {
        vec3 p, n;
        if (flight.z > 0.0) {
            float t = clamp((phase - 0.035) / flight.z, 0.0, 1.0);
            float arc = 4.0 * t * (1.0 - t);
            float radius = 0.014 * smoothstep(0.0, 0.42, arc);
            p = position * radius * vec3(1.0, 1.32, 1.0);
            p.xz += vec2(cos(flight.x), sin(flight.x)) * (0.093 + 0.224 * t);
            p.y += flight.y * arc;
            n = position;
            film = arc;
        } else {
            float u = length(position.xz);
            vec2 dir = position.xz / u;
            float a = atan(dir.y, dir.x);
            float span = 0.125 + 0.255 * smoothstep(0.0, 0.19, phase);
            float petals = 0.77 + 0.22*cos(5.0*a - 1.68) + 0.13*cos(3.0*a + 0.51);
            float rise = smoothstep(0.0, 0.057, phase) * (1.0 - smoothstep(0.057, 0.16, phase));
            float returnFlow = smoothstep(0.056, 0.123, phase) * (1.0 - smoothstep(0.123, 0.267, phase));
            float rim = (u - 0.56) * 6.7;
            float crown = 0.129 * rise * petals * exp(-rim*rim);
            float jet = 0.137 * returnFlow * exp(-24.0*u*u);
            float slope = (13.4 * rim * crown + 48.0 * u * jet) / span;
            p = vec3(position.x * span, crown + jet - 0.002, position.z * span);
            n = vec3(dir.x * slope, 1.0, dir.y * slope);
            film = 0.86 * smoothstep(0.0, 0.045, p.y);
        }
        viewNormal = normalize(normalMatrix * n);
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        toEye = -view.xyz;
        gl_Position = projectionMatrix * view;
    }`;

// A compressed, inverted reflection of the warm lamp and cool pool. A
// transparent core lets the actual dial and stone show through, without
// a screen-space refraction pass, emissive halos or camera-facing sprites.
const glassFragment = varyings + `
    void main() {
        vec3 n = normalize(viewNormal), eye = normalize(toEye);
        float angle = max(dot(eye, n), 0.0);
        vec3 ray = refract(-eye, n, 0.751);
        float pool = smoothstep(-0.014, 0.115, ray.y + eye.y + 0.055 * n.x);
        vec3 c = mix(vec3(0.001, 0.042, 0.061), vec3(0.012, 0.43, 0.45), pool);
        // Split the transmitted pool light into a curved lower caustic
        // and a much thinner warm line from the bronze reservoir rim.
        vec2 lens = n.xy - eye.xy * angle;
        float band = lens.y + 0.64 - 0.17*lens.x - 0.23*lens.x*lens.x;
        float caustic = 1.0 - smoothstep(0.024, 0.125, abs(band));
        float copper = 1.0 - smoothstep(0.015, 0.063, abs(band + 0.125));
        c += vec3(0.19, 0.56, 0.51) * caustic + vec3(0.39, 0.18, 0.03) * copper;
        float rim = 1.0 - smoothstep(0.06, 0.51, angle);
        c = mix(c, vec3(0.40, 0.89, 0.95), rim);
        vec2 shine = lens + vec2(0.39, -0.52);
        float pixel = clamp(length(fwidth(lens)), 0.02, 0.25);
        float spec = length(vec2(shine.x + shine.y, 1.65*(shine.y - shine.x)));
        float glint = 1.0 - smoothstep(0.095, 0.165 + pixel, spec);
        glint += 0.74 * (1.0 - smoothstep(0.032, 0.094 + 0.36 * pixel, length(shine + vec2(0.18, 0.18))));
        glint += 0.45 * (1.0 - smoothstep(0.01, 0.09, abs(angle - 0.55))) * smoothstep(0.16, 0.64, lens.y);
        c += vec3(1.49, 1.38, 1.14) * glint;
        float alpha = 0.62 + 0.21 * pool + 0.32 * caustic + 0.59 * rim + glint;
        gl_FragColor = vec4(c, film * min(1.0, alpha));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }`;

function waterMesh(root, name, tip, geometry, vertexShader, uniforms) {
    const material = new THREE.ShaderMaterial({
        uniforms, vertexShader, fragmentShader: glassFragment, transparent: true, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.noMerge = mesh.userData.noOutline = true;
    mesh.name = 'waterclock_' + name;
    mesh.position.fromArray(tip);
    root.add(mesh);
    return mesh;
}

export function buildDrops(root, vessels, ultra) {
    const bead = dropGeometry(ultra), crown = splashGeometry(ultra);
    return vessels.map(({ tip }, i) => {
        const weights = new THREE.Vector3();
        const phase = { value: 0 };
        const drop = waterMesh(root, 'drop_' + i, tip, bead, dropVertex, { weights: { value: weights } });
        const splash = waterMesh(root, 'splash_' + i, tip, crown, splashVertex, { phase });
        return { drop, splash, weights, phase };
    });
}

const drawn = 0.271;
const diameter = 0.174;

export function updateDrop(parts, tipY, level, phase, period, surge) {
    const { drop, splash, weights } = parts;
    const height = tipY - level;
    // Free fall starts later at a lower spout. Solve backwards from the
    // metering beat; seeking or changing quality never advances a hidden clock.
    const duration = Math.sqrt(2 * (height - drawn) / 9.81) / period;
    const fall = Math.max(0, 1 - (1 - phase) / duration);
    const gather = Math.min(1, (phase - 0.047) / (1 - duration - 0.047));
    const pressure = 1 - ease(surge / 0.32);
    let width, length, bottom;
    if (phase < 0.047) {
        // The same bead is swallowed by the surface over the first 50 ms.
        const sink = phase / 0.047;
        width = diameter * 0.5 * (1 + 0.32 * ease(sink));
        length = diameter * (1 - 0.73 * ease(sink));
        bottom = level - diameter * sink;
        weights.set(1, 0, 0);
    } else {
        const full = ease(gather / 0.92);
        const pull = ease((gather - 0.32) / 0.56);
        const pinch = ease((gather - 0.86) / 0.14);
        const snap = 1 - ease(fall / 0.22);
        const wobble = (1 - snap) * Math.sin(18 * fall) * (1 - fall) ** 3;
        // Surface tension pulls back the detached neck quickly. A softer
        // axial oscillation remains until the lower pole meets the pool.
        const stretch = ease(fall / 0.22) * (1 - ease((fall - 0.71) / 0.29));
        const pendant = (0.65 + 0.35 * pull) * snap + 0.19 * stretch;
        weights.set(1 - pendant, pendant * (1 - pinch), pendant * pinch);
        width = (0.019 + 0.068 * Math.sqrt(full)) * (1 - 0.053 * pull * snap - 0.057 * stretch - 0.052 * wobble);
        const hanging = 0.016 + 0.161 * full + 0.048 * pull + 0.046 * pinch;
        length = diameter + (hanging - diameter) * snap + 0.028 * stretch + 0.015 * wobble;
        bottom = tipY - hanging - (height - hanging) * fall * fall;
    }
    drop.position.y = bottom;
    drop.scale.set(width * pressure, length, width * pressure);
    drop.visible = pressure > 0.01 && bottom + length > level;
    parts.phase.value = phase;
    splash.position.y = level;
    splash.visible = phase > 0 && phase < 0.267 && pressure > 0.01;
    splash.scale.y = pressure;
    const proximity = phase < 0.047 ? phase / 0.047 : (bottom - level) / 0.48;
    return pressure * (1 - ease(proximity));
}
