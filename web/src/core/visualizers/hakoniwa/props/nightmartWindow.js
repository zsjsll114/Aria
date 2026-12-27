/* 有人在这里吃了一半夜宵。杯盖掀起，筷套折了角，靠窗还放着茶瓶和小票。 */
import {windowJoinery} from './nightmartJoinery.js';
import {midnightSupper} from './nightmartSupper.js';

const FERN = 0x327665,
    STONE = 0xabc1bd,
    CHOC = 0x673f2c;

function seat({wood, steel, enamel}, z, pulled, ultra) {
    const x = pulled ? -2.233 : -2.449;
    steel.turned(
        x,
        0,
        z,
        [
            [0, 0.23, 0x253131],
            [0.02, 0.237, 0x455254],
            [0.036, 0.224, STONE],
            [0.067, 0.105, STONE],
            [0.077, 0.058, 0x6a817f],
            [0.543, 0.049, STONE],
            [0.572, 0.152, 0x788582],
            [0.589, 0.177, 0x26383a],
        ],
        ultra ? 14 : 12
    );
    steel.rim(STONE, x, 0.209, z, 0.178, 0.014, ultra ? 13 : 11);
    for (let i = 0; i < 3; i++) {
        const a = (i * 2 * Math.PI) / 3;
        steel.rod(STONE, [x, 0.21, z], [x + 0.174 * Math.cos(a), 0.21, z + 0.174 * Math.sin(a)], 0.009, 6);
    }
    wood.turned(
        x,
        0.584,
        z,
        [
            [0, 0.177, CHOC],
            [0.017, 0.234, 0xc88442],
            [0.048, 0.237, 0xdca163],
        ],
        ultra ? 16 : 14
    );
    const color = pulled ? 0xca6a38 : FERN;
    enamel.turned(
        x,
        0.632,
        z,
        [
            [0, 0.233, color],
            [0.061, 0.234, color],
            [0.076, 0.218, color],
            [0.082, 0.13, color],
            [0.082, 0.001, color],
        ],
        ultra ? 16 : 14
    );
    // 缝边贴着坐垫，直接按坐垫分段包一圈，省去嵌在内部的圆环背面。
    enamel.turned(x, 0.668, z, [[0, 0.236, 0xffd293], [0.008, 0.236, 0xffd293]], ultra ? 16 : 14);
    const path = [
        [x + 0.053, 0.605, z - 0.156],
        [x + 0.206, 0.645, z - 0.16],
        [x + 0.246, 0.851, z - 0.142],
        [x + 0.263, 0.893, z + 0.016],
        [x + 0.246, 0.851, z + 0.142],
        [x + 0.206, 0.645, z + 0.16],
        [x + 0.053, 0.605, z + 0.156],
    ];
    steel.pipe(0xb3aa90, 0.014, path, 12);
    wood.soft(0xc78346, x + 0.253, 0.863, z, 0.052, 0.119, 0.395, 0.025, 1);
    if (ultra) {
        for (const d of [-1, 1])
            steel.rod(STONE, [x + 0.277, 0.864, z + d * 0.149], [x + 0.285, 0.864, z + d * 0.149], 0.011, 8);
    }
}

// 胡椒罐与酱油壶靠窗放置，前沿仍能摆下托盘和小票。
function condiments({wood, enamel, steel, glass}, ultra) {
    const x = -3.266,
        z = -1.039;
    wood.soft(0x8c4932, x, 0.966, z, 0.213, 0.032, 0.375, 0.021, 2);
    const soy = z + 0.073;
    glass.turned(
        x,
        0.981,
        soy,
        [
            [0, 0.064, STONE],
            [0.02, 0.073, STONE],
            [0.095, 0.066, STONE],
            [0.164, 0.034, STONE],
            [0.187, 0.032, STONE],
        ],
        14
    );
    enamel.turned(
        x,
        0.983,
        soy,
        [
            [0, 0.05, CHOC],
            [0.014, 0.068, CHOC],
            [0.091, 0.061, 0x612e1b],
            [0.118, 0.051, 0x864115],
            [0.118, 0.002, CHOC],
        ],
        14
    );
    enamel.turned(
        x,
        1.095,
        soy,
        [
            [0, 0.05, 0x905a32],
            [0.047, 0.032, 0xd6a979],
            [0.06, 0.033, 0xe4c399],
        ],
        14
    );
    enamel.turned(
        x,
        1.148,
        soy,
        [
            [0, 0.036, 0x9e2d1a],
            [0.04, 0.058, 0xc2341e],
            [0.056, 0.041, 0xe44d24],
            [0.058, 0.002, 0xcf331b],
        ],
        16
    );
    enamel.rod(0xad2e1e, [x, 1.188, soy], [x + 0.076, 1.198, soy + 0.018], 0.016, 10);
    const shake = z - 0.091;
    enamel.turned(
        x,
        0.981,
        shake,
        [
            [0, 0.048, 0xe3cb9c],
            [0.023, 0.056, 0xffedcb],
            [0.11, 0.052, 0xf6e3bc],
            [0.138, 0.047, 0xf3bf65],
        ],
        14
    );
    enamel.rod(FERN, [x, 1.067, shake], [x, 1.078, shake], 0.055, 14);
    steel.rod(0xb5b6a9, [x, 1.107, shake], [x, 1.134, shake], 0.051, 14);
    if (ultra)
        for (let i = 0; i < 7; i++) {
            const a = i * 2.4;
            steel.box(
                0x293538,
                x + Math.sin(a) * 0.031,
                1.135,
                shake + Math.cos(a) * 0.031,
                0.009,
                0.002,
                0.008
            );
        }
}

export function buildWindowBar(buckets, _ink, ultra, retail) {
    const {wood, steel} = buckets;
    wood.soft(0xb9773f, -3.119, 0.899, -0.047, 0.646, 0.084, 3.551, 0.054);
    wood.soft(0xedd09d, -3.119, 0.944, -0.047, 0.648, 0.011, 3.553, 0.053);
    steel.box(0xe5ae6c, -2.788, 0.898, -0.047, 0.018, 0.013, 3.421);
    for (const z of [-1.689, 0.557, 1.598]) {
        steel.box(FERN, -3.381, 0.441, z, 0.083, 0.872, 0.106);
        steel.rod(FERN, [-3.372, 0.421, z], [-2.847, 0.862, z], 0.023);
    }
    for (const z of [-1.286, -0.344, 1.109]) seat(buckets, z, z === -0.344, ultra);
    windowJoinery(buckets, ultra);
    midnightSupper(buckets, retail, ultra);
    condiments(buckets, ultra);
}
