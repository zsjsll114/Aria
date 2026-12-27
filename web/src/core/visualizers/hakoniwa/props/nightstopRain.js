/* Wet street and a short-wheelbase delivery van, in the same metre system
 * as the stop. Both pass through the diorama's cut planes, not the void. */
import { THREE } from '../threeRef.js';
import { CraftBatch, pressedBox } from './nightstopSubwayCraft.js';

export function mountRainGlaze(road, vanPose = new THREE.Vector4(0, 0, 0, 0)) {
    const geo = road.geometry.clone();
    // Keep the same curved cross-section and UVs as the asphalt. A small
    // positive depth bias keeps the gutters and drains in front of the glaze.
    geo.translate(0, 0.0025, 0);
    const surface = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uWet: { value: road.material.roughnessMap },
            uVan: { value: vanPose },
        },
        transparent: true,
        depthWrite: false,
        // RGB adds the wet reflections; alpha attenuates the asphalt below
        // the van. One surface covers both lamps and all four tire contacts.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: /* glsl */ `
            varying vec3 ground;
            varying vec2 vUv;
            void main() {
                vec4 wp = modelMatrix * vec4(position, 1.0);
                ground = wp.xyz;
                vUv = uv;
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform sampler2D uWet;
            uniform vec4 uVan;
            varying vec3 ground;
            varying vec2 vUv;
            float hash(vec2 v) { return fract(52.982 * fract(dot(v, vec2(0.06711, 0.005837)))); }
            // Mirrored point lights sampled along the view ray. Broader in
            // depth than across the road, like a film of water on aggregate.
            float glint(vec3 lamp, vec3 ray) {
                vec3 p = lamp - ground;
                float span = max(0.35, length(p.xz));
                vec2 q = p.xz / span;
                float crossDist = dot(ray.xz, vec2(-q.y, q.x));
                float height = p.y / length(p) - ray.y;
                float align = smoothstep(-0.02, 0.32, dot(ray.xz, q));
                return align * exp(-46.0 * crossDist * crossDist - 4.8 * height * height) / (1.0 + span * 0.28);
            }
            void main() {
                vec3 ray = normalize(ground - cameraPosition);
                ray.y = abs(ray.y);
                float wet = 1.0 - texture2D(uWet, vUv).g;
                vec2 cell = ground.xz * 2.78;
                vec2 id = floor(cell);
                vec2 delta = fract(cell) - 0.5 + (vec2(hash(id + 0.48), hash(id.yx - 0.13)) - 0.5) * 0.24;
                float elapsed = fract(hash(id) + uTime * (0.65 + hash(id.yx - 1.21) * 0.48));
                float r = length(delta);
                float ring = (1.0 - smoothstep(0.0, max(fwidth(r), 0.022), abs(r - 0.34 * elapsed)))
                    * (1.0 - elapsed) * step(0.54, hash(id + 0.2));
                float grain = hash(floor(ground.xz * vec2(62.0, 73.0)));
                float detail = 0.65 + 0.35 * grain;
                vec2 flow = vec2(0.36 * sin(23.0 * ground.x + 7.0 * ground.z), 0.48 * sin(26.0 * ground.z));
                ray.xz += 0.028 * (flow + vec2(grain - 0.5, ring));
                vec3 color = vec3(1.0, 0.54, 0.235) * (glint(vec3(0.58, 4.68, 1.56), ray)
                    + glint(vec3(0.98, 4.71, 5.17), ray) + glint(vec3(-0.05, 4.92, -4.59), ray));
                color += vec3(0.42, 0.87, 0.93) * glint(vec3(-1.86, 1.72, -4.27), ray);
                color += vec3(0.95, 0.67, 0.42) * glint(vec3(-1.18, 2.29, -1.62), ray);
                color *= (0.09 + 0.72 * wet * wet) * detail;
                color += vec3(0.55, 0.71, 0.94) * ring * (0.032 + wet * 0.16);
                float shadow = 0.0;
                if (dot(uVan.zw, uVan.zw) > 0.5) {
                    vec2 toRoad = ground.xz - uVan.xy;
                    vec2 along = uVan.zw;
                    vec2 across = vec2(along.y, -along.x);
                    float x = dot(toRoad, across);
                    float z = dot(toRoad, along);
                    vec2 axles = vec2(abs(x) - 0.642, abs(z + 1.5345) - 0.9615);
                    float contact = exp(-dot(axles, axles * vec2(47.0, 19.0)));
                    vec2 under = abs(vec2(x, z + 1.51)) - vec2(0.508, 1.211);
                    float chassis = 1.0 - smoothstep(0.0, 0.43, length(max(under, vec2(0.0))));
                    shadow = 1.0 - (1.0 - 0.79 * chassis) * (1.0 - 0.88 * contact);
                    // A low-angle, rippled red streak belongs behind the van.
                    // Gate both pairs at the cut plane, independently of the cab.
                    float lamps = abs(x) - 0.559 + (grain - 0.5) * 0.09;
                    float front = 1.0 - smoothstep(5.45, 5.74, abs(uVan.y));
                    float rear = 1.0 - smoothstep(5.45, 5.74, abs(uVan.y - 3.04 * along.y));
                    float f = max(z, 0.0);
                    float back = max(-3.02 - z, 0.0);
                    float response = (0.34 + wet * 1.84) * detail;
                    color += response * front * vec3(0.66, 0.53, 0.32) * smoothstep(-0.16, 0.24, z)
                        * exp(-lamps * lamps / (0.027 + 0.024 * f * f) - 0.57 * f);
                    color += response * rear * vec3(0.64, 0.045, 0.008) * smoothstep(0.0, 0.18, back)
                        * exp(-lamps * lamps / (0.012 + back * 0.022) - 1.58 * back);
                }
                gl_FragColor = vec4(0.74 * color * (1.0 - shadow), shadow);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
    // Preview replaces the road with Lambert, dropping roughnessMap. Keep a
    // direct reference for disposeObject3D: it deduplicates scene textures,
    // but does not descend into GLSL uniforms (which may be externally owned).
    surface.wetnessTexture = surface.uniforms.uWet.value;
    const mist = new THREE.Mesh(geo, surface);
    mist.name = 'nightstop_wet_road_lights';
    mist.userData.noOutline = mist.userData.noMerge = true;
    mist.renderOrder = 1;
    road.add(mist);
    return surface.uniforms.uTime;
}

const PAINT = 0x4c8c82;
const MILK = 0xede0b9;
const CHROME = 0xc3cbc5;
const GASKET = 0x17232c;
const GLASS = 0x516974;

/** One shared wheel profile. Absolute travel, not frame deltas, drives the hubs
 * so jumping to a different lyric cannot desynchronise the rolling stock. */
function mountWheelsets(rig, clip) {
    const b = new CraftBatch();
    b.turned(0, 0, 0, [
        [-0.092, 0.116, GASKET], [-0.086, 0.241, GASKET], [-0.067, 0.268, 0x2c3235],
        [-0.048, 0.272, GASKET], [0.047, 0.272, GASKET], [0.079, 0.255, 0x303638],
        [0.094, 0.214, GASKET], [0.091, 0.168, GASKET], [0.102, 0.163, CHROME],
        [0.101, 0.15, MILK], [0.086, 0.141, MILK], [0.089, 0.081, 0x929790],
        [0.116, 0.055, CHROME], [0.118, 0.008, GASKET],
    ], 20);
    for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        b.stud(GASKET, 0.101 * Math.cos(a), 0.096, 0.101 * Math.sin(a), 0.018, 0.018);
    }
    const base = b.mesh('wheel_profile', { metalness: 0.14, roughness: 0.62,
        side: THREE.DoubleSide, clippingPlanes: clip });
    const wheels = new THREE.InstancedMesh(base.geometry, base.material, 4);
    wheels.name = 'nightstop_delivery_wheels';
    wheels.userData.noOutline = wheels.userData.noMerge = true;
    wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const anchors = [];
    for (const side of [-1, 1]) {
        for (const z of [-0.573, -2.496]) {
            anchors.push({ tilt: new THREE.Matrix4().makeRotationZ(-side * Math.PI / 2),
                at: new THREE.Vector3(0.642 * side, 0.234, z) });
        }
    }
    const m = new THREE.Matrix4();
    const roll = distance => {
        for (let i = 0; i < anchors.length; i++) {
            const { tilt, at } = anchors[i];
            m.makeRotationX(distance / 0.272).multiply(tilt).setPosition(at);
            wheels.setMatrixAt(i, m);
        }
        wheels.instanceMatrix.needsUpdate = true;
    };
    roll(0);
    rig.add(wheels);
    return roll;
}

/** Arch cutouts in both steel side skins leave the tires fully exposed.
 * Build on the longitudinal Z/Y section, then extrude across the vehicle. */
function bodyShell(paint) {
    const profile = new THREE.Shape();
    profile.moveTo(-3.022, 0.276);
    profile.quadraticCurveTo(-3.022, 0.202, -2.954, 0.202);
    for (const z of [-2.496, -0.573]) {
        profile.lineTo(z - 0.299, 0.202);
        // absarc inserts its own exact tangent. A separate line to 0.234
        // left duplicate vertices after conversion to Float32.
        profile.absarc(z, 0.234, 0.299, Math.PI, 0, true);
        profile.lineTo(z + 0.299, 0.202);
    }
    profile.lineTo(-0.078, 0.202);
    profile.quadraticCurveTo(-0.018, 0.202, -0.018, 0.262);
    profile.lineTo(-0.018, 0.81);
    profile.quadraticCurveTo(-0.018, 0.921, -0.098, 0.921);
    profile.lineTo(-2.97, 0.921);
    profile.quadraticCurveTo(-3.022, 0.921, -3.022, 0.869);
    profile.closePath();
    const lower = new THREE.ExtrudeGeometry(profile, { depth: 1.372, curveSegments: 6,
        bevelSegments: 1, bevelThickness: 0.016, bevelSize: 0.012 });
    lower.rotateY(-Math.PI / 2).translate(0.686, 0, 0);
    paint.add(lower, PAINT, 0, 0, 0);
    paint.box(GASKET, 0, 0.231, -1.53, 0.996, 0.17, 2.74);
}

function passengerCab(paint, glass, ultra) {
    const rubber = 0x243031;
    const dark = 0x293535;
    const seal = (x, y, z, w, h, d) => paint.box(rubber, x, y, z, w, h, d);
    const pane = (w, h, x, y, z, yaw) => {
        const geo = new THREE.PlaneGeometry(w, h).rotateY(yaw);
        glass.add(geo, GLASS, x, y, z);
    };
    // A windscreen with an actual air gap behind it. Faces have no depth
    // write, while the rubber surround, pillars and dashboard remain opaque.
    paint.rim(MILK, 0, 1.207, -0.12, 1.38, 0.621, 0.062, 0.109);
    paint.rim(rubber, 0, 1.207, -0.084, 1.272, 0.523, 0.022, 0.047);
    pane(1.242, 0.485, 0, 1.207, -0.076, 0);
    paint.box(dark, 0, 0.954, -0.303, 1.253, 0.108, 0.283);
    paint.box(0x9d8262, 0, 1.192, -1.035, 1.289, 0.597, 0.082);
    seal(0, 1.365, -1.002, 0.884, 0.154, 0.024);
    for (const s of [-1, 1]) {
        const x = s * 0.654;
        // Leave only the B-pillar and the sill rather than a solid side panel.
        paint.box(MILK, x, 1.193, -1.021, 0.084, 0.604, 0.126);
        paint.box(MILK, x, 1.463, -0.583, 0.072, 0.067, 0.88);
        paint.box(MILK, x, 0.932, -0.583, 0.072, 0.038, 0.88);
        paint.local([s * 0.688, 1.194, -0.581, s * Math.PI / 2], b => b.rim(rubber, 0, 0, 0, 0.845, 0.499, 0.022, 0.031));
        pane(0.808, 0.459, s * 0.682, 1.194, -0.581, s * Math.PI / 2);
        seal(s * 0.68, 1.194, -0.365, 0.024, 0.472, 0.025);
        paint.add(pressedBox(0.449, 0.378, 0.138, 0.049), 0x855542, s * 0.328, 1.076, -0.808);
        paint.add(pressedBox(0.244, 0.157, 0.106, 0.038), 0xbd865e, s * 0.328, 1.303, -0.805);
    }
    paint.add(new THREE.TorusGeometry(0.159, 0.016, 5, 17).rotateX(-0.55), rubber, -0.315, 1.071, -0.486);
    paint.rod(rubber, 0.024, [-0.315, 1.071, -0.489], [-0.315, 0.974, -0.317]);
    seal(0.01, 1.383, -0.212, 0.186, 0.058, 0.042);
    seal(0.01, 1.444, -0.219, 0.014, 0.084, 0.015);
    // Backlight and cargo bay. The split doors have a real jamb, cargo and
    // milky seals, with the tail lamps outboard of the door clearances.
    for (const s of [-1, 1]) {
        paint.box(MILK, s * 0.646, 1.197, -1.997, 0.086, 0.607, 1.893);
        paint.rim(MILK, s * 0.326, 1.195, -2.977, 0.647, 0.602, 0.068, 0.09);
        paint.rim(rubber, s * 0.326, 1.193, -3.016, 0.543, 0.482, 0.026, 0.035);
        pane(0.506, 0.447, s * 0.326, 1.196, -3.018, Math.PI);
        paint.box(0x28534f, s * 0.48, 0.659, -3.029, 0.014, 0.547, 0.017);
        paint.box(0x9ac0aa, s * 0.253, 0.481, -3.029, 0.419, 0.018, 0.019);
        for (const y of [0.468, 0.765]) paint.box(CHROME, s * 0.482, y, -3.041, 0.085, 0.034, 0.041);
    }
    seal(0, 0.93, -3.039, 0.015, 1.121, 0.009);
    seal(-0.126, 0.747, -3.043, 0.167, 0.047, 0.026);
    paint.box(CHROME, -0.126, 0.755, -3.057, 0.127, 0.024, 0.012);
    if (!ultra) return;
    for (const [x, y, w, h] of [[-0.252, 1.067, 0.472, 0.274], [0.243, 1.011, 0.486, 0.153], [0.304, 1.194, 0.305, 0.205]]) {
        paint.box(0x9d6d47, x, y, -2.688, w, h, 0.407);
        paint.box(0xe2be75, x, y, -2.893, 0.051, h, 0.008);
        paint.box(0xf1deae, x + w * 0.24, y + 0.022, -2.893, 0.069, 0.041, 0.009);
    }
    paint.rod(rubber, 0.01, [0.085, 0.931, -3.045], [0.303, 1.033, -3.047]);
    paint.rod(rubber, 0.011, [0.142, 1.045, -3.047], [0.492, 1.024, -3.048]);
    paint.rod(GASKET, 0.003, [0.117, 1.447, -0.247], [0.117, 1.283, -0.255]);
    paint.stud(0xc77637, 0.117, 1.272, -0.255, 0.033, 0.015, 'z');
}

/** Four clipped batches, including the instanced tires. */
export function mountNightDelivery(rig, ultra = true) {
    const clip = [new THREE.Plane(new THREE.Vector3(0, 0, 1), 5.744),
        new THREE.Plane(new THREE.Vector3(0, 0, -1), 5.744)];
    const paint = new CraftBatch();
    const glass = new CraftBatch();
    const lamps = new CraftBatch();
    const panel = (batch, c, x, y, z, w, h, d, r) => {
        batch.add(pressedBox(w, h, d, r), c, x, y, z);
    };
    // Front faces local +Z. Tire centres Y=.234, road surface Y=.012.
    bodyShell(paint);
    passengerCab(paint, glass, ultra);
    panel(paint, MILK, 0, 1.537, -1.545, 1.412, 0.117, 2.946, 0.049);
    paint.box(0x8a957f, 0, 1.486, -1.545, 1.43, 0.023, 2.973);
    lamps.box(0xbe2715, 0, 1.531, -3.033, 0.319, 0.051, 0.033);
    for (let i = -3; i <= 3; i++) paint.box(0xd6cba8, i * 0.161, 1.598, -1.665, 0.024, 0.019, 2.30);
    paint.box(0xbac7b8, 0, 0.865, -1.517, 1.427, 0.031, 2.954);
    paint.box(GASKET, 0, 0.544, -0.006, 0.838, 0.225, 0.041);
    for (let k = 0; k < 5; k++) paint.box(CHROME, 0, 0.46 + k * 0.042, 0.017, 0.806, 0.014, 0.009);
    if (ultra) {
        for (const z of [-2.62, -0.649]) paint.box(CHROME, 0, 1.652, z, 1.09, 0.032, 0.042);
    }
    for (const s of [-1, 1]) {
        if (ultra) {
            paint.rod(CHROME, 0.017, [s * 0.548, 1.673, -2.731], [s * 0.548, 1.673, -0.51]);
            for (const z of [-2.68, -1.60, -0.563]) {
                paint.box(GASKET, s * 0.548, 1.628, z, 0.056, 0.083, 0.079);
            }
        }
        panel(paint, PAINT, s * 0.696, 1.172, -1.994, 0.03, 0.492, 1.738, 0.014);
        panel(paint, MILK, s * 0.71, 1.172, -1.994, 0.015, 0.433, 1.687, 0.0065);
        // A two-tone mountain courier insignia, stamped onto both sides.
        paint.stud(0xd0773c, s * 0.721, 1.251, -2.19, 0.082, 0.012, 'x');
        for (const [z, offset] of [[-1.92, 0.046], [-2.157, -0.032]]) {
            paint.rod(PAINT, 0.02, [s * 0.726, 1.054, z - 0.211], [s * 0.726, 1.231 + offset, z]);
            paint.rod(PAINT, 0.02, [s * 0.726, 1.231 + offset, z], [s * 0.726, 1.054, z + 0.23]);
        }
        paint.box(PAINT, s * 0.725, 1.054, -2.034, 0.019, 0.027, 0.852);
        paint.box(0xe4c77d, s * 0.704, 0.695, -1.532, 0.014, 0.026, 2.873);
        paint.box(GASKET, s * 0.711, 0.629, -1.103, 0.015, 0.42, 0.014);
        paint.box(GASKET, s * 0.712, 0.777, -0.921, 0.021, 0.043, 0.139);
        paint.box(CHROME, s * 0.725, 0.784, -0.922, 0.018, 0.025, 0.129);
        paint.rod(GASKET, 0.016, [s * 0.64, 0.925, -0.26], [s * 0.816, 1.011, -0.255]);
        panel(paint, GASKET, s * 0.821, 1.054, -0.252, 0.119, 0.148, 0.053, 0.024);
        paint.rod(GASKET, 0.008, [s * 0.19, 0.921, -0.043], [s * 0.32, 1.041, -0.044]);
        paint.rod(GASKET, 0.011, [s * 0.32 - 0.174, 1.005, -0.042], [s * 0.32 + 0.174, 1.076, -0.042]);
        paint.stud(CHROME, s * 0.552, 0.536, -0.013, 0.123, 0.079, 'z');
        paint.stud(GASKET, s * 0.552, 0.536, 0.03, 0.103, 0.014, 'z');
        lamps.stud(0xffe9b9, s * 0.552, 0.536, 0.044, 0.091, 0.023, 'z');
        lamps.box(0xef8d3e, s * 0.605, 0.735, -0.009, 0.099, 0.049, 0.033);
        paint.box(GASKET, s * 0.581, 0.611, -3.032, 0.133, 0.324, 0.041);
        lamps.box(0xc52213, s * 0.58, 0.605, -3.057, 0.108, 0.138, 0.027);
        lamps.box(0xd97921, s * 0.58, 0.716, -3.057, 0.108, 0.057, 0.026);
        paint.box(CHROME, s * 0.58, 0.492, -3.057, 0.108, 0.057, 0.026);
        paint.box(GASKET, s * 0.617, 0.155, -2.842, 0.17, 0.176, 0.026);
        for (const z of [-0.573, -2.496]) {
            paint.add(new THREE.TorusGeometry(0.292, 0.025, 5, 18, Math.PI).rotateY(Math.PI / 2),
                0x2c5e58, s * 0.707, 0.237, z);
        }
    }
    for (const z of [0.026, -3.032]) {
        panel(paint, CHROME, 0, 0.295, z, 1.47, 0.149, 0.122, 0.038);
        paint.box(0xe7b955, 0, 0.338, z + Math.sign(z) * 0.067, 0.316, 0.137, 0.022);
        for (const s of [-1, 1]) paint.box(GASKET, s * 0.479, 0.308, z + Math.sign(z) * 0.058, 0.092, 0.151, 0.047);
        const side = Math.sign(z);
        // Readable 10-06 stamped registration, correctly oriented at both ends.
        paint.local([0, 0.332, z + side * 0.081, side > 0 ? 0 : Math.PI], plate => {
            plate.box(GASKET, -0.108, 0, 0, 0.009, 0.058, 0.005);
            for (const x of [-0.06, 0.036, 0.095]) {
                for (const d of [-1, 1]) {
                    plate.box(GASKET, x, 0.026 * d, 0, 0.034, 0.008, 0.005);
                    const half = x > 0.08 && d > 0;
                    plate.box(GASKET, x + d * 0.014, half ? -0.011 : 0, 0, 0.008, half ? 0.025 : 0.046, 0.005);
                }
            }
            plate.box(GASKET, 0.095, 0, 0, 0.031, 0.007, 0.005);
            plate.box(GASKET, -0.011, 0, 0, 0.025, 0.008, 0.005);
        });
    }
    const outer = paint.surface('nightstop_delivery_van', { clippingPlanes: clip, clipShadows: true, roughness: 0.442, metalness: 0.23 });
    const glazing = glass.mesh('nightstop_delivery_glass', { clippingPlanes: clip, roughness: 0.364,
        metalness: 0.041, side: THREE.DoubleSide, transparent: true, opacity: 0.37, depthWrite: false });
    glazing.material.forceSinglePass = true;
    const headlights = lamps.mesh('nightstop_delivery_lamps');
    headlights.material.dispose();
    headlights.material = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.1, 1.85, 1.7), clippingPlanes: clip });
    rig.add(outer, glazing, headlights);
    return mountWheelsets(rig, clip);
}
