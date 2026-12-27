/* 漏刻水路。壶口、落点和水面统一用场景坐标，杜绝低模换挡时落水悬空。
 * 每十滴抬升一刻，虹吸回落时棘爪止逆。所有状态从时刻直接求得。 */
import { THREE } from '../threeRef.js';
import { buildDrops, updateDrop } from './waterclockDrops.js';
import { WaterclockParts, TAU } from '../assets/waterclockCraft.js';

export const PITCH = 0.042;
export const PINION = 10 * PITCH / (TAU / 4);
export const VESSELS = [
    // x/z: basin centre / r: inside radius / floor: bottom of visible water
    // tip: the mouth directly ABOVE this basin / delay: impact in drop periods
    { x: 3.42, z: 0.18, r: 0.89, floor: 4.32, rim: 4.82, tip: [3.36, 5.94, 0.32], delay: -0.52 },
    { x: 0.66, z: 1.19, r: 1.39, floor: 2.20, rim: 2.91, tip: [1.32, 4.25, 1.17], delay: 0 },
    { x: -2.00, z: 2.02, r: 0.91, floor: 0.81, rim: 1.33, tip: [-1.78, 2.07, 1.93], delay: 0.36 },
    { x: 0, z: 0, r: 6.14, depth: 4.06, floor: -0.19, rim: 0, tip: [-1.66, 0.76, 3.41], delay: 0.71 },
];

const period = 1.08;
const unit = x => x - Math.floor(x);
const ease = x => {
    const s = Math.min(1, Math.max(0, x));
    return s * s * (3 - 2 * s);
};

const waterVertex = `
    varying vec2 plane;
    varying float level;
    varying float side;
    void main() {
        plane = position.xz;
        level = position.y;
        side = 1.0 - abs(normal.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;

const waterFragment = `
    varying vec2 plane;
    varying float level;
    varying float side;
    uniform float time;
    uniform float phase;
    uniform vec2 strike;
    uniform vec2 radius;
    uniform float surge;
    uniform float approach;
    void main() {
        float edge = length(plane / radius);
        float d = length(plane - strike);
        // Fine refracted light under a slow travelling surface. Restrict
        // the high values to the pinned meniscus and the droplet's origin.
        vec2 p = plane * 3.8;
        p += 0.42 * vec2(sin(2.8*p.y + 0.64*time), cos(2.2*p.x - time));
        float f = sin(p.x + cos(2.4*p.y) - 0.8*time) + sin(3.4*p.y + time + 2.1*p.x);
        f += 0.41 * sin(5.8*p.x + 4.4*p.y + 0.97*time);
        float caustic = pow(max(0.0, 1.0 - abs(f) * 0.64), 5.0);
        float light = 0.53 + 0.18*sin(p.x + 0.42*time) + 0.15*cos(p.y + p.x);
        vec3 dark = vec3(0.003,0.034,0.064);
        vec3 cyan = vec3(0.024,0.389,0.40);
        vec3 c = mix(dark,cyan, light * (1.0 - 0.57*edge));
        c += caustic * light * vec3(0.089,0.28,0.249);
        // Contact shadow around the three masonry piers. The wide pool
        // stays deep blue except under the discharge and the lamp.
        if (radius.x > 3.0) {
            float support = min(length(plane - vec2(0.66,1.19)) - 1.0,
                min(length(plane - vec2(3.42,0.18)) - 0.67, length(plane - vec2(-2.0,2.02)) - 0.66));
            float shore = smoothstep(0.001,0.59,support + f*0.022);
            c *= 0.23 + shore * (0.31 + 0.35 * (1.0-smoothstep(0.06,1.12,d)));
            c += vec3(0.24,0.165,0.05) * (1.0 - smoothstep(0.01,0.14,support)) * light;
        } else {
            c += vec3(0.21,0.12,0.019)*smoothstep(0.86,0.995,edge)*light*(1.0 - side);
            c += vec3(0.021,0.18,0.197) * (1.0 - smoothstep(0.0,0.77,d));
        }
        c *= 1.0 + side * (0.65 + 0.72*level);
        c += vec3(0.07,0.36,0.32) * smoothstep(0.971,1.0,edge) * (1.0 - side);
        c += vec3(0.23,0.8,0.73) * smoothstep(-0.11,0.0,level) * side;
        // Dark trough and glancing light travel as one, including across
        // the beat boundary. Widen just enough to keep a subpixel crest
        // stable in the establishing shot and the low-density preview.
        float pixel = clamp(fwidth(d), 0.006, 0.11);
        float wave = 0.0, trough = 0.0;
        for (int i=0; i<2; i++) {
            float age = phase + float(i);
            float travel = age * (1.81 - 0.42 * age);
            float r = d + 0.005 * f * smoothstep(0.02, 0.6, age) - travel;
            float fade = smoothstep(0.0, 0.04, age) * (1.0 - smoothstep(0.05, 1.41, age));
            float width = 0.026 + 0.47 * pixel + 0.014 * age;
            float crest = 1.0 - smoothstep(0.0, width, abs(r));
            float wake = 1.0 - smoothstep(0.0, width * 0.85, abs(r + 0.098 + 0.095 * age));
            wave += fade * (crest + 0.47 * wake * smoothstep(0.06, 0.17, age));
            trough += fade * (1.0 - smoothstep(0.0, width * 1.08, abs(r - width)));
        }
        float under = 1.0 - smoothstep(0.0, 0.17, d);
        c *= 1.0 - (1.0 - side) * (0.48 * approach * under + 0.53 * trough);
        wave += under * (0.57 * surge + 0.41 * approach);
        c += (1.0 - side) * wave * vec3(0.21, 0.59, 0.51);
        gl_FragColor = vec4(c,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }`;

function makePool(root, vessel, index, segments) {
    const { x, z, tip, r, depth = r } = vessel;
    const geometry = new THREE.CylinderGeometry(1, 1, 1, segments);
    geometry.scale(r, 1, depth).translate(0, -0.5, 0);
    const material = new THREE.ShaderMaterial({
        uniforms: {
            time: { value: 0 }, phase: { value: 0 }, surge: { value: 0 }, approach: { value: 0 },
            strike: { value: new THREE.Vector2(tip[0] - x, tip[2] - z) },
            radius: { value: new THREE.Vector2(r, depth) },
        },
        vertexShader: waterVertex, fragmentShader: waterFragment,
    });
    const water = new THREE.Mesh(geometry, material);
    water.position.set(x, 0, z);
    water.userData.noMerge = water.userData.noOutline = true;
    water.name = 'waterclock_water_' + index;
    root.add(water);
    return water;
}

function buildSiphon(root) {
    const spout = new WaterclockParts();
    spout.turned(0, 0, 0, [
        [-1, 0.091, 0xacfdfa], [-0.82, 0.047, 0x2aa6aa], [-0.1, 0.058, 0x8eeee9], [0, 0.085, 0xeeffff],
    ], 12);
    const stream = spout.finish(root, 'siphon', { roughness: 0.13, metalness: 0.25 }, false);
    stream.position.fromArray(VESSELS[2].tip);
    return stream;
}

export function buildWatercourse(root, mechanism, ultra) {
    const pools = VESSELS.map((v, i) => makePool(root, v, i, ultra ? 64 : 36));
    const stream = buildSiphon(root);
    const drops = buildDrops(root, VESSELS, ultra);
    const levels = new Float32Array(VESSELS.length);
    return time => {
        // A twelve-beat cycle: ten metering drops then a two-beat drain.
        // The pinion reverses with the rack, but the dial stays indexed.
        const clock = time / period + 3.77;
        const cycle = clock % 12;
        const progress = Math.min(10, Math.floor(cycle) + ease(unit(cycle) / 0.21));
        const lift = PITCH * progress * (1 - ease((cycle - 10) / 1.88));
        const flush = ease((cycle - 10) / 0.23) * (1 - ease((cycle - 11.47) / 0.38));
        const index = 10 * (Math.floor(clock / 12) % 4) + progress;
        levels[0] = 4.68 + 0.044 * Math.sin(TAU * (clock + 0.52));
        levels[1] = 2.38 + lift;
        levels[2] = 1.08 + 0.12 * flush + 0.034 * Math.sin(TAU * (clock - 0.36));
        levels[3] = -0.01;
        mechanism.rack.position.y = levels[1];
        mechanism.pinion.rotation.z = -lift / PINION;
        mechanism.hand.rotation.z = -index * TAU / 40;
        stream.visible = flush > 0.001;
        stream.scale.set(flush, stream.position.y - levels[2], flush);
        for (let i = 0; i < pools.length; i++) {
            const { tip, delay, floor } = VESSELS[i];
            const water = pools[i], uniforms = water.material.uniforms;
            const phase = unit(clock - delay);
            water.position.y = levels[i];
            water.scale.y = levels[i] - floor;
            uniforms.phase.value = phase;
            uniforms.time.value = time;
            uniforms.surge.value = i === 2 ? flush : 0;
            uniforms.approach.value = updateDrop(drops[i], tip[1], levels[i], phase, period, uniforms.surge.value);
        }
    };
}
