import { THREE } from '../threeRef.js';
import { layers, lighting, TAU, plaque, lifecycle } from '../props/fieldCraft.js';
import { atlasDesk, ephemeris } from '../props/observatoryDesk.js';
import { headland } from '../props/observatoryTerrain.js';
import { oakSurface, skyChart } from '../assets/fieldFinishes.js';
import { instrument } from '../props/observatoryInstrument.js';

import { X, Z, rad, P, gallery, parquet, crown } from '../props/observatoryArchitecture.js';
function drum(b, ultra) {
    const { rock, metal, panel } = b;
    rock.turned(
        X,
        0.73,
        Z,
        [
            [0, 2.5, 0x69687a],
            [0.08, 2.57, 0xaca399],
            [0.18, 2.55, 0xa49b91],
            [0.23, 2.43, 0x777480],
            [0.31, 2.42, 0xa09588],
            [0.31, 0.001, 0x968f86],
        ],
        52
    );
    gallery(b, ultra);
    parquet(b, ultra);
    // Brass graduation circle inlaid into a raised observing floor.
    panel.turned(
        X,
        1.025,
        Z,
        [
            [0, 2.18, 0x585c66],
            [0.075, 2.18, 0x503022],
            [0.075, 0.001, 0x40302b],
        ],
        52
    );
    metal.rim(0xcfb185, X, 1.105, Z, 1.41, 0.017, 64);
    for (let i = 0; i < 72; i++) {
        const a = (i * TAU) / 72;
        metal.beam(
            i % 6 ? 0xaeb4a5 : 0xf1bc7b,
            P(a, i % 6 ? 1.42 : 1.4, 1.108),
            P(a, i % 6 ? 1.5 : 1.57, 1.108),
            0.013,
            0.012
        );
    }
    metal.turned(
        X,
        1.102,
        Z,
        [
            [0, 0.64, 0x565d64],
            [0.08, 0.69, 0xa4a298],
            [0.16, 0.63, 0x717c7f],
            [0.23, 0.41, 0x455163],
            [1.06, 0.28, 0x697c83],
            [1.17, 0.36, 0xbf9b69],
            [1.24, 0.32, 0x496468],
            [1.26, 0.001, 0x4e6065],
        ],
        28
    );
    for (let i = 0; i < 6; i++) {
        const p = P((i * TAU) / 6, 0.53, 1.275);
        metal.rod(0xb7a28f, p, [p[0], 1.31, p[2]], 0.046, 6);
    }
}

function dome({ panel, metal }, ultra) {
    const n = ultra ? 28 : 22,
        m = ultra ? 12 : 9;
    // Rolled metal gores terminate on a true open arch. Dark soffit, raised
    // seams and brass lips bound the slit even when viewed from the interior.
    const D = (a, p, offset = 0) => P(a, (rad + offset) * Math.cos(p), 2.78 + (2.26 + offset) * Math.sin(p));
    const first = 1.18,
        last = TAU - 0.63,
        top = 1.553;
    for (let i = 0; i < n; i++) {
        const a = first + ((last - first) * i) / n,
            b = first + ((last - first) * (i + 1)) / n;
        for (let j = 0; j < m; j++) {
            const c = (top * j) / m,
                d = (top * (j + 1)) / m;
            panel.face([0x66908c, 0x5e8581, 0x72968c, 0x789b92][i % 4], D(a, c), D(b, c), D(b, d), D(a, d));
            panel.face(0x294457, D(b, c, -0.065), D(a, c, -0.065), D(a, d, -0.065), D(b, d, -0.065));
            if (i % 2 === 0 || i === n - 1)
                metal.beam(
                    i === 0 ? 0xcdab77 : 0x88a79c,
                    D(a, c, 0.013),
                    D(a, d, 0.013),
                    i === 0 ? 0.072 : 0.027,
                    0.035
                );
            if (i % 4 === 0 && j < m - 1) {
                metal.beam(0x755437, D(a, c, -0.088), D(a, d, -0.088), 0.055, 0.064);
            }
            if (i === 0 || i === n - 1) {
                const ang = i === 0 ? a : b;
                metal.face(0xb69b70, D(ang, c), D(ang, c, -0.066), D(ang, d, -0.066), D(ang, d));
                metal.beam(0xe1a75e, D(ang, c, -0.102), D(ang, d, -0.102), 0.08, 0.054);
                metal.beam(0x25404c, D(ang, c, 0.046), D(ang, d, 0.046), 0.118, 0.072);
                if (ultra && j < m - 1) {
                    const p = D(ang, (c + d) / 2, 0.057);
                    const shaft = [
                        Math.cos(ang) * (i === 0 ? -1 : 1),
                        0,
                        -Math.sin(ang) * (i === 0 ? -1 : 1),
                    ];
                    const axle = (l) => p.map((v, k) => v + l * shaft[k]);
                    metal.rod(0xba834a, axle(0.049), axle(0.091), 0.051, 10);
                    metal.rod(0xe9c381, axle(0.091), axle(0.104), 0.023, 6);
                }
            }
            if (j === Math.floor(m * 0.47))
                metal.beam(0xb28855, D(a, c, -0.092), D(b, c, -0.092), 0.058, 0.041);
            if (j === 4) metal.beam(0x7a9893, D(a, c, 0.008), D(b, c, 0.008), 0.022, 0.025);
        }
        metal.beam(0x405d62, D(a, 0), D(b, 0), 0.27, 0.16);
        metal.beam(0xd2a16b, D(a, 0, 0.139), D(b, 0, 0.139), 0.025, 0.04);
    }
}
export function buildObservatoryScene({ density = 'ultra', isPreview = false } = {}) {
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_observatory';
    const ultra = !isPreview && density === 'ultra';
    const [b, flush] = layers(root, 'observatory', {
        rock: { roughness: 0.96 },
        turf: { roughness: 1 },
        wood: { roughness: 0.7 },
        metal: { roughness: 0.43, metalness: 0.43 },
        panel: { roughness: 0.65, metalness: 0.16 },
        glow: { emissive: 0xff9b43, emissiveIntensity: 1.62 },
    });
    headland(b, ultra);
    drum(b, ultra);
    dome(b, ultra);
    crown(b, ultra);
    atlasDesk(b, ultra);
    ephemeris(b, ultra);
    skyChart(root);
    const board = [2.95, 1.51, 1.61];
    for (const dx of [-0.61, 0.61]) b.metal.box(0x62676a, board[0] + dx, 1.1, board[2], 0.074, 0.87, 0.08);
    b.panel.soft(0x5b5c60, ...board, 1.52, 0.48, 0.095, 0.03);
    flush();
    oakSurface(root.getObjectByName('observatory_wood'), ultra);
    const animate = instrument(root, ultra);
    lighting(root, isPreview, true);
    const warm = new THREE.PointLight(0xffbf83, 3.3, 4.55, 1.7);
    warm.position.set(-0.66, 3.28, 0.27);
    root.add(warm);
    const label = plaque(root, {
        position: [board[0], board[1], board[2] + 0.05],
        width: 1.46,
        height: 0.42,
        name: 'observatory_session',
        legend: '山脊观测日志',
        sub: 'MERIDIAN / FIELD STATION 27',
        dark: '#343e50',
        light: '#e5bf82',
    });
    const bg = 0x17243b;
    return {
        id: 'observatory',
        root,
        isLight: false,
        bgColor: bg,
        fog: new THREE.Fog(bg, 23, 52),
        envMood: 'night',
        exposure: 1.02,
        defaultOutline: false,
        framingAspect: 1.45,
        fov: 30,
        orbitDist: 18.7,
        orbitHeight: 7.9,
        initialOrbitAngle: 1.08,
        postFx: {
            aoStrength: 0.75,
            aoRadius: 0.33,
            aoBias: 0.014,
            bloomStrength: 0.13,
            bloomThreshold: 1.32,
            vignette: 0.25,
            saturation: 0.99,
        },
        shots: [
            { pos: [7.65, 7.15, 16.16], target: [0.25, 1.84, 0] },
            { pos: [4.01, 4.17, 6.13], target: [0.44, 2.99, -0.5], macro: true },
            { pos: [3.53, 5.46, 4.14], target: [0.36, 3.52, -0.25], macro: true },
            { pos: [-0.78, 2.45, 2.07], target: [-0.835, 2.064, -1.51], macro: true },
        ],
        ...lifecycle(root, isPreview, animate, label),
    };
}
