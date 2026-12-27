// 走马影 · 台口与前四折。坐标均以亮子为准，活动关节使用所在分组的局部坐标。
// Shared dies are expanded once on import. Scope paint servers last so the same
// puppet can be mounted in two acts without cross-document paint references.
const repeat = (n, draw) => Array.from({length: n}, (_, i) => draw(i)).join('');
const round = (v) => Math.round(v * 100) / 100;
const point = (x, y) => `${round(x)} ${round(y)}`;
const ink = '#1a0d09';
const gold = '#f2bf58';
const paint = (dye) => (dye === 'none' || dye.startsWith('#') ? dye : `url(#@${dye})`);
const path = (d, dye, stroke = ink, width = 1) =>
    `<path d="${d}" fill="${paint(dye)}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${width}"/>`;
const line = (d, color = ink, width = 0.8) => path(d, 'none', color, width);
const dot = (x, y, r, dye = gold, stroke = ink, width = 0.75) =>
    `<circle cx="${round(x)}" cy="${round(y)}" r="${r}" fill="${paint(dye)}" stroke="${stroke}" stroke-width="${width}"/>`;
const at = (x, y, art, angle = 0, sx = 1, sy = sx) =>
    `<g transform="translate(${point(x, y)}) rotate(${round(angle)}) scale(${point(sx, sy)})">${art}</g>`;
const pair = (half) => half + at(0, 0, half, 0, -1, 1);
const hide = (art) => `<g class="sp-hide-layer">${art}</g>`;
const glow = (art) => `<g class="sp-glow-layer">${art}</g>`;
const pivot = (type, x, y, amp, freq, phase, art) =>
    `<g data-anim="${type}" data-pivot="${x} ${y}" data-amp="${amp}" data-freq="${freq}" data-phase="${phase}">${art}</g>`;
const bob = (x, y, freq, phase, art) =>
    `<g data-anim="bob" data-amp-x="${x}" data-amp-y="${y}" data-freq="${freq}" data-phase="${phase}">${art}</g>`;

const minerals = {
    red: ['#ef5a29', '#be2c1e', '#8c1812', '#571016'],
    amber: ['#ffd475', '#dd9a2c', '#9f5c18', '#733412'],
    jade: ['#48a678', '#22785a', '#104634', '#0a3532'],
    blue: ['#448399', '#23587c', '#122f4a', '#101929'],
    wood: ['#884224', '#502217', '#3b1e16', '#1c0e0a'],
    silk: ['#350813', '#85111b', '#bc2422', '#6a0e17', '#300810'],
    ivory: ['#fff5c4', '#f4d991', '#be8141'],
};
function gradient(dyeKey, colors, direction = 'x2="32%" y2="100%"') {
    return `<linearGradient id="@${dyeKey}" ${direction}>${colors
        .map(
            (color, i) => `<stop offset="${round(i / (colors.length - 1))}" stop-color="${color}" stop-opacity="0.94"/>`
        )
        .join('')}</linearGradient>`;
}
function svg(name, art, defs = '', w = 1200, h = 600) {
    const palette = Object.entries(minerals)
        .filter(([key]) => art.includes(`#@${key})`))
        .map(([key, colors]) => gradient(key, colors, key === 'silk' ? 'x2="0" y2="100%"' : undefined))
        .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${name === 'pros' ? ' preserveAspectRatio="none"' : ''} stroke-linecap="round" stroke-linejoin="round">
        <defs>${palette}${defs}</defs>${art}</svg>`.replaceAll('@', name + '-');
}
const bamboo = `<linearGradient id="@rod" x2="0" y2="100%"><stop stop-color="#301409" stop-opacity="0.70"/><stop offset="1" stop-color="#642e0e" stop-opacity="0.14"/></linearGradient>`;
const rod = (x, y, endX, endY = 600) => line(`M${x} ${y}L${endX} ${endY}`, paint('rod'), 1.1);
const pin = (x, y, r = 2.5) => dot(x, y, r, 'amber') + dot(x - 0.25, y - 0.45, r * 0.4, '#ffe391', ink, 0.5);

// 雪花凿、柳叶凿。Return closed subpaths for actual light holes in the hide.
function rose(x, y, r, n = 6) {
    const p = (i, d) => point(x + r * d * Math.sin((i * 2 * Math.PI) / n), y - r * d * Math.cos((i * 2 * Math.PI) / n));
    return repeat(n, (i) => `M${p(i, 0.19)}Q${p(i - 0.48, 0.68)} ${p(i, 1)}Q${p(i + 0.48, 0.68)} ${p(i, 0.19)}Z`);
}
const slit = (x, y, w, h, bend = 0) =>
    `M${point(x, y)}q${point(w + bend, h / 2)} ${point(bend, h)}q${point(-w, -h / 2)} ${point(-bend, -h)}Z`;
const diamond = (x, y, r, h = r) => `M${point(x - r, y)}l${point(r, -h)} ${point(r, h)} ${point(-r, h)}Z`;
const jewel = (x, y, r, dye = 'amber') =>
    dot(x, y, r, dye) + path(rose(x, y, r * 0.83), '#ffe6a1', ink, 0.44) + dot(x, y, r * 0.19, 'red');
function tassel(dye) {
    return (
        line('M0 -9V10', ink, 1.3) +
        pair(path('M0 -4C-10 -16 -12 1 -3 -3Q-11 6 0 3L-4 0Q-8 0 -7 -6Q-4 -6 0 -1Z', dye)) +
        path('M-4 9Q-7 24 -10 38L-6 36L-6 40L-3 38L0 42L2 38L6 40L6 36L10 38Q6 24 4 9Z', dye) +
        line(
            repeat(7, (i) => `M${i - 3} 12L${(i - 3) * 2} ${39 - Math.abs(i - 3)}`),
            '#ffce65',
            0.72
        ) +
        path('M-4 7Q0 1 4 7L5 12Q0 15 -5 12Z', 'amber') +
        line('M-4 9H4') +
        jewel(0, 0, 4, 'jade')
    );
}
function ruyi() {
    const curl =
        'M0 29C22 29 37 13 57 20C66 7 78 12 84 15C94 -2 116 -3 124 10C132 3 147 4 151 15C162 16 167 24 200 18Q181 28 150 25C135 24 128 39 103 31C86 24 80 39 67 30C53 40 36 24 0 29Z';
    return (
        path(
            curl +
                'M16 26Q40 17 56 23Q39 21 16 26ZM113 28Q133 28 143 20Q137 31 113 28ZM155 19Q169 24 188 21Q169 26 155 19Z',
            'amber'
        ) +
        line(
            'M56 23C70 35 83 24 74 18C66 13 60 24 69 23M80 31C98 26 81 12 103 6C127 1 123 25 107 22C95 20 103 9 111 14M120 22C132 24 127 7 140 10Q150 12 145 18Q140 22 138 16',
            '#643118',
            1.1
        ) +
        line('M27 31C54 28 48 47 84 35M91 17C100 -2 119 2 120 13M93 26C111 34 122 32 129 29', gold, 1.2)
    );
}

// 台口 · five gathered swags with couched gold thread and knotted fringe.
function swag() {
    const scroll = path(
        'M0 0C15 19 31 -5 20 -9C9 -13 7 1 17 -2C12 -4 18 -10 21 -5C25 6 7 10 0 0ZM19 6Q33 -5 40 0Q31 0 19 6Z',
        'amber',
        '#ffcf66',
        0.65
    );
    const hemY = (x) => 26 + 4 * 34 * (x / 240) * (1 - x / 240);
    return (
        path('M0 0H240V26Q120 94 0 26Z', 'silk') +
        repeat(4, (i) =>
            path(
                `M0 ${i * 5}Q120 ${42 + i * 11} 240 ${i * 5}Q120 ${59 + i * 9} 0 ${i * 5}Z`,
                i % 2 ? '#6e0d15' : '#ab1b1e',
                'none'
            )
        ) +
        line('M0 8Q120 76 240 8M0 22Q120 90 240 22M0 26Q120 94 240 26', gold, 1.35) +
        repeat(6, (i) => at(20 + i * 40, hemY(20 + i * 40) - 12, pair(scroll), 23 - i * 9.2, 0.54, 0.84)) +
        repeat(24, (i) =>
            at(
                5 + i * 10,
                hemY(5 + i * 10),
                path('M-5 0Q0 15 5 0Q0 9 -5 0Z', 'amber', '#672211', 0.7) + dot(0, 6, 1.55, 'ivory'),
                28 - i * 2.43
            )
        ) +
        jewel(120, 46, 8, 'red')
    );
}
export const PROSCENIUM_PELMET_SVG = svg(
    'pros',
    hide(
        repeat(5, (i) => at(i * 240, 0, swag())) +
            repeat(4, (i) =>
                at(
                    240 + i * 240,
                    0,
                    path('M-21 0H21L7 34Q0 39 -7 34Z', 'silk') +
                        line('M-15 0L-5 30M15 0L5 30M0 0V52', gold, 1.4) +
                        jewel(0, 28, 10, 'amber') +
                        at(0, 50, tassel('amber'), 0, 1.24, 1.4)
                )
            )
    ),
    '',
    1200,
    110
);

// 雀替 · the bat's wings run along the two stepped key borders.
function spandrel() {
    const edge =
        path('M0 0H120L112 10H92L83 19H57L45 30H0Z M7 5H53L41 24H7Z M57 4H88L81 14H54Z', 'wood') +
        line('M1 2H115M8 28H42L55 17H82L91 8H109', gold) +
        repeat(4, (i) => at(4 + i * 20, 4, line('M0 0H17V10H5V5H12M0 0V15H17', '#36150e', 1.55)));
    const wing =
        path(
            'M0 0C18 -23 30 -4 47 4Q57 13 73 16Q55 32 40 19Q36 10 26 24Q14 12 0 32Z M9 1Q20 -8 32 0L13 8Z M22 5Q40 1 52 15Q36 6 22 12Z M40 9Q56 19 66 17Q56 25 40 9Z',
            'wood'
        ) + line('M4 0C25 -22 40 14 67 16M8 15Q24 3 27 19M28 16Q41 5 44 18', gold);
    return (
        edge +
        `<g transform="matrix(0 1 1 0 0 0)">${edge}</g>` +
        at(
            45,
            45,
            pair(wing) +
                pair(path('M0 -7L7 -16Q7 -6 11 -1C15 14 7 19 0 26L-1 16Q6 7 0 -7Z', 'red') + dot(5, -2, 1.7, 'amber')) +
                jewel(0, 9, 7) +
                at(
                    0,
                    34,
                    pair(
                        path('M0 -4C17 -23 34 -8 24 2C20 7 10 1 16 -4Q20 -7 21 -2Q25 -12 13 -8L0 6Z', 'wood') +
                            line('M1 1C16 -17 30 -8 23 0', gold)
                    )
                ),
            -45
        )
    );
}
export const PROSCENIUM_CORNER_SVG = svg('prosc', hide(spandrel()), '', 120, 120);

// 人物 · head and costume face stage left. The scholar is reflected as a unit.
function profile() {
    return (
        path(
            'M-8 386Q-19 390 -17 400L-22 410L-18 411L-17 416Q-19 422 -10 421L-5 430L8 424L5 413Q20 404 10 390Z M-14 395L3 393Q1 400 6 405Q1 417 -14 419L-16 410L-19 409Z',
            'ivory',
            ink,
            1.25
        ) +
        path('M-17 400Q-8 394 -3 398Q-10 397 -17 401ZM-17 404L-5 400Q-10 406 -17 404Z', ink) +
        dot(-13, 403, 1.1, ink) +
        path('M-18 413L-12 414Q-16 418 -18 413Z', '#b71910', ink, 0.45) +
        path(
            'M-19 396Q-16 377 6 382C25 386 18 416 7 420L8 408Q4 401 5 395Q-2 390 -19 396Z M9 397Q16 405 10 414Q13 403 9 397Z',
            'wood'
        ) +
        line('M-9 419Q-4 417 -2 414M2 405Q8 398 6 407L2 411')
    );
}
function crown() {
    const plume =
        path('M0 0C15 -56 57 -44 54 -3C49 -30 24 -45 3 1Z M8 -14Q27 -46 46 -23Q27 -41 8 -14Z', 'jade') +
        line('M0 1C18 -45 52 -41 55 0', gold) +
        repeat(6, (i) => at(8 + i * 6, -14 - 16 * Math.sin(i * 0.54) - i * 1.2, sliver(), -38 + i * 14, 0.68));
    return (
        at(8, 380, plume, -8, 0.86) +
        at(3, 381, plume, -24, 0.76) +
        path(
            'M-21 393L-25 381L-17 384L-15 372L-9 379L-4 367L4 378L13 371L14 383L24 379L19 399Q2 387 -21 393Z' +
                rose(-6, 383, 5) +
                rose(8, 385, 5),
            'blue'
        ) +
        line('M-21 390Q0 383 19 395M-24 382L-12 386L-4 371L4 387L14 376', gold, 1.25) +
        repeat(9, (i) => dot(-19 + i * 4.5, 392 - 3 * Math.sin((i * Math.PI) / 8) + i * 0.45, 1.48, 'ivory')) +
        jewel(-16, 383, 5, 'jade') +
        jewel(0, 378, 6, 'red') +
        jewel(14, 389, 7, 'jade') +
        [0, 1]
            .map((i) =>
                at(
                    18 + i * 5,
                    393,
                    line(`M0 0V${26 + i * 7}`, gold) +
                        repeat(7 + i * 2, (j) => dot(0, j * 3.5, 1.4, 'ivory')) +
                        path(slit(0, 24 + i * 7, 3.5, 8), 'red'),
                    -4 - i * 5
                )
            )
            .join('') +
        dot(3, 411, 2.4, 'amber') +
        dot(3, 416, 2, 'ivory')
    );
}
function sliver() {
    return path('M0 0Q-6 -4 0 -10Q6 -4 0 0Z', 'amber', ink, 0.7);
}
function gauzeCap() {
    return (
        path('M9 385C29 390 43 363 53 373Q50 396 13 393Z M18 389Q35 385 47 375Q40 388 18 389Z', 'blue') +
        line('M19 391Q43 387 51 374', gold) +
        path(
            'M-20 394L-19 382Q-13 378 -13 366Q4 358 17 369L15 381L22 385L18 399Q1 388 -20 394Z' + rose(2, 376, 8),
            'blue'
        ) +
        line('M-19 385Q0 378 19 388M-18 391Q0 385 17 395M-10 367L-9 381M13 369L11 383', gold) +
        jewel(-13, 387, 4)
    );
}
// Pierce a stack of overlapping skins through to the linen, not just the top dye.
function punchMask(key, holes) {
    return `<mask id="@${key}" maskUnits="userSpaceOnUse" x="-300" y="-300" width="1600" height="1100">
        <rect x="-300" y="-300" width="1600" height="1100" fill="white"/>${path(holes, '#000', 'none')}</mask>`;
}
const punched = (key, art) => `<g mask="url(#@${key})">${art}</g>`;
const apronCuts = rose(-2, 545, 9) + slit(0, 486, 6, 40, -3);
const apronMask = punchMask('apron', apronCuts);
function pleats(dye) {
    const flares = repeat(9, (i) => {
        const x = i - 4;
        const a = point(3.3 * x, 480),
            b = point(9 * x, 579 - Math.abs(x) * 1.7);
        return path(
            `M${a}L${b}l8 1L${point(3.3 * x + 3, 480)}Z` +
                slit(x * 3.7 + 1.8, 487, 2.4, 25, x * 1.4) +
                diamond(x * 5.8 + 2.4, 521, 2.1, 6) +
                slit(x * 6.4 + 3, 531, 4.1, 25, x * 1.34) +
                rose(x * 8.35 + 3.5, 565 - Math.abs(x), 3.95),
            i === 4 ? 'amber' : i % 3 === 0 ? 'jade' : dye,
            ink,
            0.8
        );
    });
    return (
        path(
            'M-20 577Q-20 586 -35 588Q-47 584 -44 594Q-26 598 -9 594L-7 579ZM8 581L7 590Q-2 585 -7 595H26L24 580Z',
            'wood'
        ) +
        line('M-42 592Q-29 596 -11 591M-3 593H24', gold, 1.3) +
        punched('apron', flares) +
        path(
            'M-36 570Q1 580 44 571L46 583Q0 594 -38 582Z' +
                repeat(13, (i) => diamond(-33 + i * 6.1, 578 + 5 * Math.sin((Math.PI * i) / 12), 2.4, 3.1)),
            'amber'
        ) +
        line('M-36 579Q0 590 45 580', '#8f1c10', 1.45) +
        path('M-4 478Q-10 528 -17 554L-4 568L10 556L6 478Z' + apronCuts, dye) +
        line('M-4 484L-14 553L-4 563L7 555L4 484', gold) +
        jewel(-2, 531, 5, 'jade') +
        line('M-10 550Q-10 555 -4 557Q2 555 3 549M-5 497L-8 523M5 502V526', gold) +
        repeat(5, (i) => dot(-9 + i * 2.8, 557 + 4 * Math.sin(i * 0.785), 0.95, 'ivory', ink, 0.42))
    );
}
function collar() {
    const lobe =
        path('M-8 0Q-16 9 -8 13Q-10 17 0 23Q10 17 8 13Q16 9 8 0Z' + rose(0, 10, 7), 'amber') +
        line('M-8 3Q-12 11 -5 12L0 19L5 12Q12 11 8 3', '#9b2713') +
        dot(0, 20, 1.3, 'ivory');
    return [-64, -21, 21, 64].map((a) => at(0, 424, lobe, a, 0.92)).join('') + jewel(0, 428, 6, 'jade');
}
function fan() {
    const edge = repeat(16, (i) =>
        at(0, 0, path('M-4 -20Q0 -29 4 -20L2 -16H-2Z' + slit(0, -23, 2.8, 6), 'amber', ink, 0.7), i * 22.5)
    );
    return (
        path('M-1 19L-1.5 55L1.5 55L1 19Z', 'amber') +
        at(0, 56, tassel('red'), 0, 0.42) +
        edge +
        path('M0 -18A18 18 0 1 1 -0.01 -18Z' + rose(0, 0, 16, 8), 'jade') +
        repeat(8, (i) => at(0, 0, line('M0 -5L0 -17', gold, 0.9) + dot(0, -14, 1.45, 'red'), 22.5 + i * 45)) +
        jewel(0, 0, 6, 'red')
    );
}
function sash() {
    return (
        path(
            'M-10 432C45 425 57 449 41 485C25 520 60 532 56 553C49 535 21 538 22 505C24 480 65 434 -10 444Z M25 440C73 466 1 500 44 529C13 497 79 458 25 440Z',
            'jade'
        ) + line('M11 436C84 451 4 497 47 532M11 441Q52 446 34 481', gold, 1.05)
    );
}
function actor(scholar = false) {
    const dye = scholar ? 'blue' : 'red';
    const sleeve =
        path(
            'M-32 452Q-22 463 -26 474C-37 486 -53 514 -73 510Q-54 488 -68 454L-57 445Z' +
                rose(-47, 468, 10) +
                slit(-62, 459, 3.7, 15, 3) +
                slit(-54, 480, 4, 19, -6) +
                diamond(-42, 454, 3, 5),
            scholar ? 'blue' : 'jade'
        ) +
        path('M-68 448L-54 444L-51 454L-68 459Z' + diamond(-60, 451, 4, 4), 'amber') +
        line('M-67 506Q-47 499 -35 477M-64 462Q-48 482 -68 507M-52 455Q-28 458 -29 469', gold, 1.1) +
        path('M-65 449L-68 443L-74 440L-75 435L-67 437L-71 431Q-70 429 -67 432L-59 438L-57 446Z', 'ivory') +
        line('M-73 438L-66 441M-69 435L-63 439') +
        pin(-61, 447, 2) +
        line('M-42 458Q-31 464 -33 474M-54 483Q-45 487 -42 479', gold) +
        path(rose(-48, 484, 4.3) + rose(-56, 495, 3.1), '#ffd889', ink, 0.45);
    const prop = scholar
        ? hide(
              path('M-58 474L-80 367Q-82 357 -91 365L-96 363Q-80 349 -77 365L-55 474Z', 'amber') +
                  line('M-80 368L-67 432', gold) +
                  jewel(-91, 362, 3.3)
          ) + at(-92, 363, palaceLamp(3, 0.96, 2.2), 0, 0.39)
        : hide(at(-65, 395, fan(), 4));
    return (
        hide(
            rod(3, 429, 11) +
                pleats(dye) +
                path(
                    'M-6 425Q-30 432 -13 456L-13 481L17 481Q13 451 24 440Q20 431 6 424Z' +
                        rose(0, 457, 10) +
                        diamond(10, 466, 3, 6),
                    dye
                ) +
                path(
                    'M10 433C41 434 20 477 39 501Q13 504 8 470Z' + rose(23, 487, 7) + slit(16, 446, 6, 30, 3),
                    scholar ? 'jade' : 'red'
                ) +
                line('M12 445Q15 492 35 499M-16 436Q-9 450 11 466', gold, 1.3) +
                (scholar ? '' : sash()) +
                profile() +
                (scholar ? gauzeCap() : crown()) +
                collar() +
                path('M-15 471H18L19 481H-16Z' + repeat(5, (i) => diamond(-12 + i * 6, 476, 2, 3)), 'jade') +
                pin(2, 476, 4) +
                pin(-6, 424) +
                path(
                    'M4 438Q-8 429 -39 455L-31 475Q-1 468 7 451Z' + rose(-12, 450, 8) + slit(-29, 451, 6, 15, 4),
                    dye
                ) +
                line('M-34 469Q1 459 5 442', gold, 1.2) +
                pin(0, 443, 3.2)
        ) +
        pivot(
            'sway',
            -33,
            463,
            scholar ? 2 : 5,
            1.2,
            0.7,
            hide(rod(-66, 440, -86, 611)) + prop + hide(sleeve + pin(-33, 463, 3))
        )
    );
}

// 园石与远山
function taihu() {
    return (
        path(
            `M0 152L9 117L30 108Q8 82 42 65L50 28L79 2L113 0L118 17L104 36Q99 58 136 44L145 26L177 23L186 43L173 71L192 89L193 115L215 126L224 152Z
        M69 55C56 47 73 15 94 17Q106 20 86 40Q87 53 69 55Z
        M44 98Q33 75 53 73C74 79 75 56 96 64Q112 79 71 86L57 105Z
        M106 106C96 84 124 72 142 68Q163 64 146 87L125 94L119 112Z
        M150 53Q160 23 174 37Q172 60 150 53Z
        M163 121Q135 113 164 92Q186 84 181 112Z
        M24 135Q31 111 67 117L50 128Z M66 143L83 106L97 99Q89 142 66 143Z
        M105 143Q127 117 145 131L152 143Q131 133 105 143Z`,
            'blue',
            ink,
            1.5
        ) +
        line(
            'M12 135L18 120L40 110L34 85M40 81L59 64L61 34L83 10L107 7M100 29Q74 84 145 55L162 29M56 110Q115 68 98 116M78 149L94 124L123 117L141 97M157 76L172 81L186 100L185 116L210 133M150 146L157 128L195 123',
            '#c5914a',
            1.35
        ) +
        line(
            'M21 148L56 136L77 105L90 90M86 58L108 55M110 134Q149 96 183 132M102 93L127 72L160 62M61 58L43 71',
            ink,
            1.2
        ) +
        line(
            'M7 142L15 122L33 113M39 101Q25 79 49 69L57 44M47 112Q22 80 55 71L69 27L83 15M88 54L104 12M98 62Q104 52 132 54M134 58L149 38L159 31M132 77Q150 55 171 61L166 70L182 90M117 116L134 115L153 90M99 115L82 145M152 139L175 134L198 146',
            '#6f9b95',
            0.96
        ) +
        repeat(11, (i) => at(9 + i * 18, 151, path('M0 0Q-2 -14 11 -24Q5 -8 7 0Z', 'jade'), i % 2 ? 25 : -10, 0.85))
    );
}
function hills() {
    return (
        `<g opacity="0.34">` +
        path(
            'M0 388L86 368L137 396L200 375Q246 425 312 431L373 465L415 460Q515 515 645 499L779 464L820 468L877 425L899 433L970 390L1015 403L1110 351L1150 374L1200 369V600H0Z',
            'mist',
            'none'
        ) +
        path(
            'M0 431Q115 390 259 479L304 476Q401 536 527 521Q633 507 704 523L850 483L906 493L1008 454L1084 469L1200 401V600H0Z',
            'mist',
            'none'
        ) +
        line('M170 477Q317 470 423 499L284 488M753 499L913 479L797 498M456 531L780 525L668 537', '#94652f', 0.9) +
        '</g>'
    );
}
const mist =
    '<linearGradient id="@mist" x2="0" y2="100%"><stop stop-color="#6a5740"/><stop offset="0.68" stop-color="#b6894a" stop-opacity="0.18"/></linearGradient>';
function distantTower(levels) {
    const floor =
        path(
            'M-52 0Q-27 7 -5 -18L0 -28L5 -18Q27 7 52 0Q44 11 29 9V28H35V32H-35V28H-29V9Q-44 11 -52 0Z' +
                repeat(5, (i) => `M${-26 + i * 11} 10h8v16h-8Z`),
            'wood'
        ) + line('M-44 3Q0 9 44 3M-34 24H34M-42 6V14M42 6V14', ink, 1.4);
    return (
        repeat(levels, (i) => at(0, 31 * i, floor, 0, 1 + i * 0.23, 1)) +
        path('M-48 60H48L58 87H-58Z' + diamond(0, 75, 13, 16), 'wood')
    );
}

// 第一折 · 铁骨梅。The first point of each twig is a fork on a larger bough.
function blossom(scale, angle) {
    const petal = path(
        'M0 1C-12 -6 -7 -15 -2 -12Q4 -16 7 -10Q10 -5 0 1Z M-2 -3Q-9 -10 -3 -10Q-5 -8 -2 -3Z M2 -2Q7 -9 3 -10Q4 -7 2 -2Z',
        'red',
        ink,
        0.95
    );
    return at(
        0,
        0,
        repeat(5, (i) => at(0, 0, petal, i * 72)) +
            repeat(10, (i) => at(0, 0, line('M0 0V-6', gold, 0.75) + dot(0, -6, 1, 'ivory', ink, 0.35), i * 36)) +
            pin(0, 0),
        angle,
        scale
    );
}
function plum() {
    const limbs =
        path(
            `M-5 585L16 458L8 438L29 443L69 374L91 361L117 304L100 252L108 215L85 190L108 204L155 143L177 138L209 103L247 90L213 109L174 153L158 157L122 214L126 243L115 254L140 288L135 325L108 369L149 350L185 297L224 274L261 277L220 284L197 300L162 365L94 402L73 442L51 447L36 511L63 543Z
        M17 518Q18 460 71 394L36 457Z M58 426L93 373L115 354L82 397Z M122 330L121 277L133 299Z M115 208L139 170L123 201Z M102 383L151 355L129 374Z`,
            'wood',
            ink,
            1.5
        ) +
        path(
            'M116 283L73 252L55 193L22 154L60 188L81 248L122 267ZM135 177L132 112L97 85L139 108L143 161ZM80 397L51 370L16 303L57 364L88 381ZM196 120L226 128L268 155L229 134L190 126Z',
            'wood'
        ) +
        line(
            'M7 541L22 468L47 425L81 379L95 371L124 315L111 257M92 392L156 359L187 311M112 226L115 206L158 149L170 146M80 375L105 340',
            '#bf7734',
            1.4
        );
    const twigs = [
        [
            [22, 154],
            [44, 163],
            [62, 149],
            [69, 123],
        ],
        [
            [58, 190],
            [38, 207],
            [17, 202],
        ],
        [
            [76, 248],
            [75, 217],
            [92, 191],
        ],
        [
            [107, 213],
            [84, 184],
            [82, 153],
        ],
        [
            [134, 114],
            [153, 91],
            [183, 85],
            [197, 66],
        ],
        [
            [100, 87],
            [74, 85],
            [51, 63],
        ],
        [
            [169, 147],
            [190, 146],
            [206, 159],
            [216, 187],
        ],
        [
            [209, 106],
            [221, 79],
            [247, 69],
            [274, 63],
        ],
        [
            [223, 129],
            [242, 116],
            [270, 118],
        ],
        [
            [266, 154],
            [249, 162],
            [245, 184],
        ],
        [
            [157, 356],
            [146, 324],
            [166, 280],
            [166, 246],
        ],
        [
            [186, 301],
            [209, 258],
            [244, 239],
            [259, 215],
        ],
        [
            [214, 285],
            [238, 303],
            [258, 304],
            [272, 322],
        ],
        [
            [57, 368],
            [46, 326],
            [55, 297],
        ],
        [
            [197, 300],
            [193, 326],
            [221, 347],
        ],
        [
            [16, 303],
            [32, 289],
            [36, 266],
        ],
    ];
    const bark =
        path(
            'M18 451Q35 423 57 406L37 441Q49 448 37 467L28 491L31 462Z M75 417Q73 393 113 372Q74 383 75 417Z M99 244Q119 259 118 236L105 222Q94 224 99 244Z M113 329Q132 348 99 362Q115 349 113 329Z M146 160Q149 137 166 135L160 148Z',
            'wood'
        ) +
        line(
            'M30 454C50 432 9 434 39 432Q55 432 47 418M37 445L23 474M32 446Q39 436 33 436M111 337Q120 353 99 359M102 239Q114 254 112 237L105 228M148 154L161 140M119 271Q142 282 130 306M125 291L130 282M43 354L67 380M58 201L75 244M92 371Q101 369 102 377',
            '#c88a43',
            1.05
        ) +
        [
            [43, 429],
            [99, 372],
            [110, 249],
            [126, 268],
            [150, 154],
            [37, 455],
            [156, 351],
        ]
            .map(([x, y], i) =>
                at(
                    x,
                    y,
                    path('M-5 1Q-3 -8 5 -6Q9 -3 2 2Z M-2 0Q1 -5 5 -4Z', 'amber', ink, 0.7) +
                        dot(-6, 3, 1.6, 'jade') +
                        dot(-8, 0, 1, 'jade'),
                    i * 61
                )
            )
            .join('');
    return (
        limbs +
        bark +
        twigs
            .map((twig, i) => {
                const [[x, y], ...rest] = twig;
                const [u, v] = rest[rest.length - 1];
                return (
                    line('M' + twig.map(([a, b]) => point(a, b)).join('L'), ink, 1.45) +
                    path(`M${x - 2} ${y}L${point(...rest[0])}L${x + 2} ${y}Z`, 'wood', ink, 0.65) +
                    at(
                        u,
                        v,
                        path('M0 2C-13 0 -4 -15 0 -9Q7 -6 2 1Z', 'red') + line('M-4 -2L0 0L2 -4', gold),
                        i * 53,
                        0.76
                    ) +
                    rest
                        .slice(0, -1)
                        .map(([a, b], j) => at(a, b, blossom(0.58 + ((i * 3 + j * 2) % 5) * 0.105, i * 47 + j * 11)))
                        .join('')
                );
            })
            .join('') +
        [
            [113, 216],
            [134, 159],
            [81, 381],
            [193, 300],
            [224, 280],
            [242, 92],
            [126, 291],
            [53, 187],
            [190, 126],
            [102, 363],
        ]
            .map(([x, y], i) => at(x, y, blossom(i % 2 ? 1.1 : 0.85, i * 34)))
            .join('')
    );
}
function crane() {
    const wing =
        repeat(7, (i) =>
            at(
                0,
                0,
                path(
                    'M-6 1Q-17 -30 -4 -57L-1 -52L2 -68L4 -60L9 -73Q15 -39 6 -5Z' +
                        slit(-3, -47, 5, 39, 1) +
                        slit(4, -56, 4, 42, -1),
                    i < 3 ? 'blue' : 'ivory'
                ) + path('M-6 -52L-4 -57L-1 -52L2 -68L4 -60L9 -73L9 -47L5 -56L2 -44L1 -51L-4 -40Z', 'wood'),
                68 - i * 9,
                0.76,
                0.81 + i * 0.037
            )
        ) +
        path(
            'M-7 3Q-18 -17 -4 -41Q0 -30 9 -34Q10 -24 19 -26Q20 -16 30 -13Q19 5 -7 3Z' +
                rose(6, -13, 10) +
                slit(-5, -33, 5, 13, 3) +
                slit(9, -30, 5, 11, 4) +
                slit(19, -21, 4, 12, 4),
            'ivory'
        ) +
        line('M-7 -31Q-3 -15 5 -4Q15 -3 26 -12', '#a35a26');
    return bob(
        4,
        6,
        0.88,
        0.3,
        '<g opacity="0.48">' +
            rod(966, 174, 860, 610) +
            '</g>' +
            line('M1020 196L1162 209M1022 201L1155 216M1152 208L1169 206M1146 215L1163 220', ink, 1.2) +
            at(1015, 192, wing, -44, 0.75) +
            path(
                'M924 175L956 167Q966 160 977 170C1000 193 1021 171 1035 184L1075 174L1058 191L1076 195Q1034 219 1003 197Q980 169 958 177Z M981 177Q1014 199 1046 185Q1022 209 981 177Z',
                'ivory',
                ink,
                1.2
            ) +
            path(
                'M946 170L959 167Q977 163 996 185L975 176L967 173L961 177Z M1035 185L1078 172L1061 190L1084 191L1053 203L1061 196L1032 200Z',
                'wood'
            ) +
            path('M955 167Q965 157 974 168Z', 'red') +
            dot(962, 171, 2, 'ivory') +
            dot(962, 171, 0.85, ink) +
            pivot('flap', 1019, 192, 10, 2.1, 1, at(1019, 192, wing, 4, 1.18, 1.02)) +
            pin(1019, 192, 3)
    );
}
function bough() {
    return svg(
        'bough',
        hide(
            hills() +
                '<g opacity="0.34">' +
                at(1113, 505, distantTower(2), 0, 1.08) +
                '</g>' +
                at(971, 66, ruyi(), -4, 0.88) +
                plum() +
                at(0, 452, taihu(), 0, 1.05) +
                crane() +
                [
                    [181, 211],
                    [252, 379],
                    [408, 412],
                    [701, 490],
                    [826, 370],
                    [310, 510],
                    [91, 313],
                ]
                    .map(([x, y], i) =>
                        bob(
                            8,
                            13,
                            0.57,
                            i * 2.4,
                            at(x, y, path('M0 0Q-10 -1 -7 -7Q2 -10 0 0Z', 'red', '#7e2317', 0.7), i * 65)
                        )
                    )
                    .join('')
        ) + at(1012, 0, actor()),
        mist + bamboo + apronMask
    );
}

// 木作 · the lattice pattern has no backing, including in the boat windows.
const fret = `<pattern id="@fret" width="24" height="24" patternUnits="userSpaceOnUse">
    ${line('M0 0H24V24H0ZM0 12H6V6H18V12H24M12 0V6M12 24V18H6V12M18 12V18H12', '#36170e', 1.65)}
    ${path(diamond(12, 12, 4) + diamond(12, 12, 2), 'amber', ink, 0.65)}</pattern>`;
const light = `<radialGradient id="@light"><stop stop-color="#fffde0"/><stop offset=".53" stop-color="#ffdf78"/><stop offset="1" stop-color="#f5831f"/></radialGradient>
    <radialGradient id="@aura"><stop stop-color="#ffd66e" stop-opacity=".85"/><stop offset="1" stop-color="#ffad30" stop-opacity="0"/></radialGradient>`;
function lattice(x, y, w, h) {
    return at(x, y, path(`M0 0h${w}v${h}H0Z`, 'fret', ink, 1.5) + line(`M3 3H${w - 3}V${h - 3}H3Z`, '#a55d20', 1.4));
}
function column(h) {
    return (
        path(`M-6 0H6V${h}H-6Z`, 'red', ink, 1.4) +
        line(`M-3 0V${h}M4 0V${h}`, gold, 0.95) +
        [0, h - 15]
            .map((y) =>
                at(0, y, path('M-9 0H9L7 7L9 14H-9L-7 7Z' + diamond(0, 7, 4, 5), 'amber') + line('M-8 2H8M-8 12H8'))
            )
            .join('')
    );
}
function bracket() {
    return (
        pair(path('M0 0H30L27 6H20L17 13H10L8 18H0Z M4 3H20L4 10Z', 'jade') + line('M2 13L19 4M14 2H27', gold, 1.3)) +
        jewel(0, 10, 5)
    );
}
function roof() {
    const half =
        path('M-1 -42C27 -32 60 -4 105 -14L127 -31Q120 -7 94 5L87 11H-1Z', 'blue', ink, 1.45) +
        repeat(13, (i) => {
            const x = i * 7.9;
            return line(
                `M${point(x * 0.45, -40 + x * 0.23)}Q${point(x * 0.62, -17)} ${point(x, 4 - (x * x) / 790)}`,
                '#eeb960',
                1.1
            );
        }) +
        path(
            'M0 -46C35 -35 73 -4 111 -19L103 -23Q116 -27 118 -19L132 -41Q130 -14 112 -11C64 -3 37 -30 0 -38Z',
            'jade'
        ) +
        line('M0 -44C31 -34 72 -6 109 -16Q123 -15 129 -32', gold, 1.5) +
        path(
            'M0 0Q89 2 117 -14L108 -2Q92 13 0 11Z' + repeat(11, (i) => diamond(4 + 9 * i, 5 - i * i * 0.068, 3.2, 3.2)),
            'amber'
        ) +
        line('M0 9Q81 10 105 -1', ink) +
        at(
            112,
            -6,
            line('M0 0V14M0 20V32') +
                path('M-7 22Q-5 19 -4 13L0 10L4 13L7 22Z' + diamond(0, 17, 2.8), 'amber') +
                dot(0, 25, 1.8, 'red') +
                dot(0, 33, 1.6, 'jade')
        );
    return pair(half) + jewel(0, -40, 5, 'red');
}
const finial =
    path('M-7 0Q-12 -7 -4 -12Q-9 -18 -2 -21L0 -30L2 -21Q9 -18 4 -12Q12 -7 7 0Z' + rose(0, -6, 5), 'amber') +
    line('M-6 -12H6M-9 -2H9');
function pavilion() {
    const floor =
        pair(at(68, 14, column(86)) + at(34, 14, column(86)) + at(68, 9, bracket()) + at(34, 9, bracket())) +
        lattice(-26, 19, 52, 67) +
        lattice(-80, 69, 160, 21) +
        path('M-91 88H91L82 99H-82Z' + repeat(17, (i) => diamond(-80 + 10 * i, 93, 4, 3.6)), 'red') +
        repeat(7, (i) => at(i * 26 - 78, 67, rectPost())) +
        roof();
    return at(
        148,
        190,
        at(0, -43, finial) +
            repeat(3, (i) => at(0, i * 84, floor, 0, 0.71 + i * 0.145, 1)) +
            path('M-78 262H78L107 283H-108Z' + repeat(9, (i) => diamond(i * 20 - 80, 272, 7, 8)), 'wood') +
            line('M-87 267H87M-98 279H98', gold)
    );
}
function rectPost() {
    return path('M-2 0H2V21H-2Z', 'amber') + dot(0, -1, 3, 'ivory');
}
function palaceLamp(amp, freq, phase) {
    const core = 'M-36 50L-19 39H19L36 50L30 97L15 107H-15L-30 97Z';
    const cap = pair(
        path('M0 24Q13 41 35 40L31 34Q39 33 40 39L46 30Q45 50 30 49H0Z M8 34L26 42L11 42Z', 'red') +
            line('M3 30Q23 49 41 41M0 46H34', gold, 1.3) +
            dot(35, 39, 1.7, 'amber')
    );
    return pivot(
        'sway',
        0,
        0,
        amp,
        freq,
        phase,
        glow(dot(0, 72, 69, 'aura', 'none') + path(core, 'light', 'none')) +
            hide(
                line('M0 0V32', ink, 1.4) +
                    jewel(0, 16, 5, 'jade') +
                    path(core, 'none', ink, 1.5) +
                    pair(
                        path('M14 45H19L17 105H12Z M32 48H36L31 98H27Z', 'wood') +
                            line('M18 57L32 68L16 82L30 94M33 55L17 69L30 81L16 94', '#772214', 1.3) +
                            at(28, 97, tassel('red'), 0, 0.54)
                    ) +
                    lattice(-13, 48, 26, 12) +
                    lattice(-13, 88, 26, 13) +
                    path(diamond(0, 74, 12, 14) + rose(0, 74, 10), 'red') +
                    cap +
                    at(0, 130, cap, 0, 0.77, -0.66) +
                    pivot('sway', 0, 109, 6, 1.6, phase + 1, at(0, 113, tassel('red')))
            )
    );
}

// 第二折 · 船舷、缆绳、篙与桨都是船体的局部坐标。
function waves() {
    const crest =
        path(
            `M0 53C28 45 20 4 55 5Q73 6 75 23Q57 9 52 27Q50 39 68 33C91 24 96 43 118 42L142 59V80H0Z
        M6 55Q19 52 31 29Q23 53 6 55Z M18 58C38 43 29 14 53 12C33 19 44 43 18 58Z
        M63 12C42 9 33 44 65 42Q80 37 90 39C72 40 50 60 41 36Q35 13 63 12Z
        M32 56C57 42 58 65 90 47C66 71 52 47 32 56Z M59 30Q59 19 70 24Q61 22 59 30Z`,
            'blue'
        ) +
        path(
            'M0 61C25 36 36 77 78 52Q101 34 122 48Q90 44 79 61Q61 76 34 65L48 77L12 67Z M33 62Q60 69 80 55Q63 73 33 62Z',
            '#338782'
        ) +
        line('M0 51C24 41 26 0 56 5Q72 6 74 21M46 20Q36 47 71 37M12 58C43 56 53 76 89 49', '#f5ce7a', 1.15) +
        repeat(5, (i) => dot(13 + i * 6, 35 - i * 6, 1 + i * 0.23, 'ivory'));
    return (
        repeat(12, (i) => at(i * 108 - 30, 533, crest, 0, 1, 0.88)) +
        repeat(13, (i) => at(i * 104 + 22, 560, crest, 0, -1, 0.84))
    );
}
function boatman() {
    const hat =
        path(
            'M-34 0Q-14 -12 -4 -22L3 -22Q18 -10 34 0Q0 10 -34 0Z' +
                repeat(9, (i) => slit((i - 4) * 2, -14 + Math.abs(i - 4), 3.2, 14 - Math.abs(i - 4), (i - 4) * 4.4)),
            'amber'
        ) + line('M-29 -2Q0 4 29 -2M-23 -7Q0 -1 23 -7M-13 -13Q0 -9 13 -13M-3 -23H3', ink, 1);
    return (
        rod(5, 27, 16, 164) +
        rod(34, 52, 47, 164) +
        path('M-12 57L-21 92H-5L3 70L12 92H23L12 53Z' + slit(-9, 66, 5, 21, -4) + slit(9, 65, 5, 21, 7), 'wood') +
        path(
            'M-2 18Q-26 24 -22 68L-3 73L3 61L15 71L24 65L9 19Z' +
                rose(-8, 44, 10) +
                rose(-12, 62, 6) +
                slit(6, 33, 7, 27, 6),
            'jade'
        ) +
        line('M-10 22L5 38L3 63M-18 53Q-4 58 17 50M-21 66L-5 70', gold, 1.25) +
        at(1, -306, profile(), 0, 0.77) +
        path('M-12 11Q-10 25 -27 36Q-9 32 -6 24L-13 37Q4 25 -2 14Z M-10 29L-3 17Q-4 24 -10 29Z', 'wood') +
        line('M-14 15Q-12 26 -30 34M-9 22Q-13 33 -24 37') +
        at(-3, -5, hat, -6) +
        path('M-3 25Q13 12 25 44L36 46L32 57L8 54Z' + rose(10, 35, 7) + slit(16, 40, 4, 11, 3), 'blue') +
        pin(0, 23) +
        pin(18, 46) +
        pin(0, 54) +
        pivot(
            'sway',
            18,
            46,
            5,
            1.5,
            0,
            path('M16 42L27 48L38 44L42 49L27 56L15 52Z' + diamond(25, 51, 3, 3), 'amber') + pin(18, 46)
        )
    );
}
function boat() {
    const sail =
        path(
            `M784 387Q758 408 718 410Q739 454 702 510L789 496Z
        M777 399Q757 412 731 414Q761 414 777 399Z
        M777 418Q754 435 733 431Q756 440 777 418Z
        M778 466Q752 486 721 482Q752 492 778 466Z
        M778 486Q754 501 716 499Q754 507 778 486Z` + rose(755, 454, 18),
            'red'
        ) +
        repeat(6, (i) =>
            line(
                `M${[720, 726, 726, 723, 715, 704][i]} ${412 + 19 * i}Q753 ${413 + 19 * i} 785 ${395 + 19 * i}`,
                ink,
                1.25
            )
        ) +
        line('M784 381L791 533M782 389L701 528M786 389L870 466', ink, 1.4) +
        line('M777 395L782 491M724 414Q739 452 710 505', gold, 1.2) +
        jewel(784, 387, 4);
    const cabin = 'M798 530V484Q864 427 929 484V530Z';
    const prow =
        path(
            'M711 537Q686 535 690 507L678 503L668 492L684 495L695 483L692 498L704 489L700 508L712 522L735 533Z M681 498L689 501L686 503Z M695 510Q697 524 713 530Q696 527 695 510Z',
            'jade'
        ) +
        line('M671 493Q679 503 688 500M697 503Q701 520 722 531', gold, 1.2) +
        dot(690, 499, 2, 'amber');
    const hull =
        path(
            'M691 519Q861 548 1011 515Q989 558 944 566Q814 580 732 563Z' +
                repeat(14, (i) => rose(735 + 18 * i, 543 + 9 * Math.sin((Math.PI * (i + 1)) / 14) - i * 0.42, 7.8)),
            'wood',
            ink,
            1.45
        ) +
        path(
            'M692 519Q862 544 1011 514L1004 525Q880 555 701 529Z' +
                repeat(24, (i) =>
                    diamond(i * 12.4 + 707, 526 + 10 * Math.sin((i * Math.PI) / 23) - i * 0.22, 4.4, 2.8)
                ),
            'amber'
        ) +
        line('M723 555Q828 580 974 551M731 559Q846 582 964 557', gold, 1.35) +
        prow;
    const oar =
        path('M976 488L1013 545L1023 550L1041 581L1030 582L1010 554L973 490Z' + slit(1019, 553, 5, 24, 14), 'amber') +
        line('M977 492L1036 578');
    return bob(
        2.5,
        3.4,
        0.98,
        2,
        hide(sail) +
            glow(path(cabin, 'light', 'none')) +
            hide(
                path(cabin, 'none') +
                    lattice(800, 484, 127, 45) +
                    path(
                        'M775 483Q787 485 807 467Q863 424 922 469Q939 484 952 480Q936 497 920 485Q864 444 806 486Q791 495 775 483Z' +
                            repeat(13, (i) => diamond(809 + i * 9, 475 - 22 * Math.sin((i * Math.PI) / 12), 3.7, 4.6)),
                        'blue'
                    ) +
                    line('M782 485Q798 487 814 472Q864 432 922 476Q938 488 946 484', gold, 1.45) +
                    repeat(4, (i) => at(799 + i * 43, 480, column(53), 0, 0.66, 1)) +
                    at(864, 445, finial, 0, 0.53) +
                    at(956, 437, boatman()) +
                    line('M740 469H794L771 485M738 469V476', ink, 1.4)
            ) +
            at(739, 469, palaceLamp(6, 1.9, 0), 0, 0.41) +
            hide(hull + pivot('sway', 996, 523, 9, 1.5, 0, oar) + pin(996, 523, 3.6))
    );
}
function ferry() {
    const ledge =
        path(
            'M54 473H241L216 495L194 490L176 505L146 509L117 497L93 483Z M127 477L172 478L140 488Z M170 489L213 478L184 491Z',
            'blue'
        ) + line('M72 475H231L207 486M122 490L148 500L183 494', gold);
    return svg(
        'ferry',
        glow(dot(1005, 135, 89, 'aura', 'none') + dot(1005, 135, 54, 'light', '#df9b44', 0.8)) +
            hide(
                hills() +
                    at(36, 66, ruyi(), 0, 0.9) +
                    pavilion() +
                    at(-22, 471, taihu(), 0, 1.39, 0.82) +
                    ledge +
                    waves()
            ) +
            boat(),
        mist + fret + bamboo + light
    );
}

// 第三折 · 凤翅。Each blade is cut on both edges, then pierced down its shaft.
function flightFeather(dye) {
    const teeth = repeat(7, (i) => {
        const y = -47 - i * 12,
            w = 15 - i * 0.85;
        return `Q${point(-w - 5, y - 5)} ${point(-w, y - 16)}l4 5`;
    });
    return (
        path(
            'M0 0Q-15 -13 -12 -45' +
                teeth +
                'Q-9 -151 6 -177L5 -157L11 -166Q19 -143 13 -123L18 -129Q22 -114 15 -103L20 -107Q22 -95 15 -84L19 -88Q22 -74 14 -65L18 -68Q18 -50 11 -44L14 -46Q14 -17 0 0Z' +
                slit(3, -154, 7, 48, 4) +
                slit(-4, -132, 5, 30, -1) +
                repeat(5, (i) => slit(-9, -100 + i * 13, 5, 12, 6) + slit(12, -104 + i * 13, 5, 12, -7)) +
                rose(0, -30, 8),
            dye,
            ink,
            1.25
        ) +
        line('M0 -4Q6 -104 1 -155M-11 -102L-6 -91M11 -112L6 -104M-6 -139L-1 -150', gold, 1.12) +
        path('M-7 -107Q-12 -139 4 -169Q-3 -139 -7 -107Z', 'amber', ink, 0.75)
    );
}
function phoenixWing() {
    const fan = ['blue', 'red', 'amber', 'red', 'jade', 'red', 'amber', 'red', 'red']
        .map((dye, i) => at(0, 0, flightFeather(dye), -73 + i * 8.6, 0.8, 0.78 + 0.25 * Math.sin(i * 0.34)))
        .join('');
    const covert =
        path(
            'M0 0C-18 -7 -19 -42 0 -71Q18 -57 13 -34L17 -37Q18 -14 0 0Z' +
                slit(0, -64, 8, 31) +
                slit(-8, -46, 5, 22, 5) +
                slit(8, -46, 5, 22, -4) +
                rose(0, -15, 8),
            'jade'
        ) + line('M0 -4V-56M-9 -49L0 -62L9 -49', gold);
    return (
        punched(
            'covert',
            fan + repeat(6, (i) => at(0, 0, covert, -84 + i * 14, 0.89, 1.13 + 0.33 * Math.sin(i * 0.68)))
        ) +
        path('M4 3Q-45 19 -72 -34Q-60 -33 -56 -47Q-40 -39 -32 -58Q-17 -50 -14 -64Q14 -47 4 3Z' + covertCuts, 'red') +
        line('M-65 -31Q-42 0 0 -1M-52 -41Q-37 -35 -30 -52M-27 -51Q-17 -45 -12 -56', gold, 1.4) +
        jewel(0, 0, 9)
    );
}

// Double-curved shafts sampled with a normal offset keep the saw cuts aligned
// with each bend. A single compound path per plume avoids hundreds of nodes.
function tailFeather(i) {
    const [endX, endY, angle] = [
        [44, 452, 65],
        [76, 483, 47],
        [117, 505, 30],
        [166, 519, 4],
        [224, 520, -24],
    ][i];
    const startX = 151 + i * 9,
        startY = 383 + i * 4;
    const axis = (t) => {
        const wave = Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t);
        return [
            startX + (endX - startX) * t + wave * (12 + i * 2),
            startY + (endY - startY) * t + wave * (9 - i * 2.8),
        ];
    };
    function edge(t, w) {
        const [x, y] = axis(t),
            [a, b] = axis(t - 0.003),
            [c, d] = axis(t + 0.003);
        const k = w / Math.hypot(c - a, d - b);
        return point(x + (d - b) * k, y - (c - a) * k);
    }
    const side = (j, sign) => {
        const t = j / 15,
            w = 5.4 + 3 * Math.sin(t * 3.14);
        return (
            'L' + edge(t, sign * w) + 'L' + edge(t - 0.032, sign * (w + 4.5)) + 'L' + edge(t + 0.065, sign * (w - 0.55))
        );
    };
    const shaft =
        'M' +
        edge(0, 0) +
        repeat(15, (j) => side(j, 1)) +
        'L' +
        edge(1, 0) +
        repeat(
            15,
            (j) => 'L' + edge(1 - j / 15, -5.4) + 'L' + edge(0.92 - j / 15, -10) + 'L' + edge(0.94 - j / 15, -5.4)
        ) +
        'Z';
    const cuts = repeat(9, (j) => {
        const t = 0.04 + j * 0.093;
        return [-1, 1]
            .map(
                (s) =>
                    'M' +
                    edge(t, s * 4.5) +
                    'Q' +
                    edge(t + 0.06, s * 5.4) +
                    ' ' +
                    edge(t + 0.089, s * 1.2) +
                    'Q' +
                    edge(t + 0.045, s * 1.5) +
                    ' ' +
                    edge(t, s * 4.5) +
                    'Z'
            )
            .join('');
    });
    const eye =
        path(
            'M0 -18Q28 -5 12 17L10 11L0 32L-1 20L-13 25L-10 13Q-24 -2 0 -18Z M0 -13C24 0 7 12 0 19Q-24 0 0 -13Z',
            'amber'
        ) +
        path('M0 -14Q24 0 0 16Q-23 3 0 -14Z M0 -10Q14 0 0 10Q-15 0 0 -10Z', 'jade') +
        path('M0 -8Q10 0 0 6Q-10 0 0 -8Z', 'blue') +
        dot(-1, -2, 1.7, 'ivory') +
        line('M-12 7Q-8 16 -1 16M13 -2L9 -8', gold);
    return (
        path(shaft + cuts, ['red', 'amber', 'jade', 'red', 'blue'][i]) +
        line('M' + repeat(30, (j) => edge(j / 29, 0) + ' '), gold, 1.2) +
        at(endX, endY, eye, angle, 0.87)
    );
}
const breastCuts = rose(212, 370, 20) + rose(194, 395, 10) + rose(225, 347, 7);
const covertCuts = rose(-38, -24, 14) + rose(-13, -39, 9) + rose(-13, -13, 10);
const peonyCuts = rose(0, 0, 19, 10);
function phoenix() {
    const crest = repeat(3, (i) =>
        at(
            243,
            247,
            path('M0 0C-1 -31 -25 -42 -20 -56C-18 -66 -3 -59 -9 -51Q-15 -48 -15 -55C-19 -40 5 -22 3 0Z', 'red') +
                line('M1 -2Q0 -22 -13 -36', gold) +
                jewel(-14, -56, 5, 'jade'),
            -48 + i * 26,
            0.86,
            1 - i * 0.09
        )
    );
    const scales = repeat(7, (i) =>
        at(
            224 - 8 * Math.sin(i * 0.8),
            270 + i * 13,
            path('M-11 -4Q-4 14 9 4L14 -5Q-1 4 -11 -4Z M-6 0Q4 5 9 0Q4 10 -6 0Z', 'amber', ink, 0.78),
            i * 7 - 27,
            0.76
        )
    );
    const neck =
        path(
            `M119 396Q167 392 185 351C219 302 173 290 222 252Q230 225 254 240L266 252L248 267C208 274 260 321 234 377Q220 437 158 423L132 432L144 417L109 417L132 407Z
        M191 361Q217 326 204 302Q225 325 191 361Z M240 272C216 291 253 309 234 350C242 319 206 287 240 272Z
        M215 267Q194 289 211 311Q201 281 215 267Z M226 252Q239 236 254 248Q239 261 226 252Z
        M144 411Q188 416 202 407Q186 428 144 411Z`,
            'red',
            ink,
            1.5
        ) +
        scales +
        path('M255 246Q278 238 282 253Q272 247 261 257L253 254L270 248Z', 'amber') +
        path('M223 251Q236 232 254 245Q239 239 223 251Z', ink) +
        dot(244, 248, 3.9, 'wood') +
        dot(245, 247, 1.4, 'ivory') +
        line('M230 256L244 254L234 260M212 300Q212 266 240 263M241 333C230 363 225 380 209 387', gold, 1.35);
    const breast =
        path('M184 342Q203 353 236 330Q252 377 215 409Q185 419 162 394Z' + breastCuts, 'amber') +
        line('M184 347Q203 359 233 336Q244 384 211 404M205 394Q230 392 234 364', '#7c2a16', 1.1) +
        jewel(212, 370, 5, 'jade');
    return (
        rod(213, 364, 230) +
        rod(170, 387, 136) +
        pivot('sway', 160, 406, 4.2, 0.95, 1.5, repeat(5, tailFeather)) +
        crest +
        punched('breast', neck) +
        breast +
        pivot('flap', 173, 382, 6, 1.65, 0.35, at(173, 382, phoenixWing())) +
        pin(173, 382, 4.2) +
        pin(216, 353, 2.6)
    );
}
function peony() {
    const petal =
        path(
            'M0 0Q-26 -8 -23 -33Q-26 -46 -13 -44Q-8 -55 0 -47Q10 -57 15 -43Q30 -45 24 -30Q26 -11 0 0Z' +
                slit(-15, -38, 6, 24, 9) +
                slit(15, -38, 6, 24, -9) +
                slit(-3, -40, 6, 29, 3),
            'red'
        ) + line('M-19 -34Q-22 -20 -6 -6M11 -42Q15 -25 3 -12', gold, 0.9);
    const leaf =
        path(
            'M0 0Q-26 -18 -21 -51L-16 -45L-11 -66L-6 -60L2 -81Q29 -58 19 -29L25 -34Q18 -7 0 0Z' +
                repeat(4, (i) => slit(-12, -54 + i * 10, 6, 13, 9) + slit(13, -56 + i * 10, 6, 13, -9)),
            'jade'
        ) + line('M0 -2L2 -73', gold, 1.3);
    return (
        punched(
            'peony',
            repeat(7, (i) => at(0, 0, leaf, -95 + i * 34, 0.95, 1.27)) +
                repeat(8, (i) => at(0, 0, petal, i * 45, 1.13)) +
                repeat(6, (i) => at(0, 0, petal, i * 60 + 19, 0.75))
        ) +
        path('M0 -22A22 22 0 1 1 -0.01 -22Z' + peonyCuts, 'amber') +
        repeat(12, (i) => at(0, 0, dot(0, -19, 2.5, 'ivory'), i * 30)) +
        jewel(0, 0, 8, 'red')
    );
}
function halo() {
    const arc = repeat(84, (i) =>
        at(
            0,
            0,
            at(0, -246, path('M-9 0Q0 -20 9 0L0 8Z' + diamond(0, -1, 4, 6), 'none', '#a26a24', 0.8)),
            (360 * i) / 84
        )
    );
    return `<g opacity="0.22" mask="url(#@clear)">${at(
        600,
        290,
        arc + [230, 235, 257, 261].map((r) => dot(0, 0, r, 'none', '#975120', 1)).join(''),
        0,
        1.43,
        1
    )}</g>`;
}
function wings() {
    const side =
        at(48, 66, ruyi(), 1, 0.96) + phoenix() + at(115, 588, peony(), -8, 0.76) + at(196, 593, peony(), 17, 0.51);
    return svg(
        'wings',
        hide(halo() + side + at(1200, 0, side, 0, -1, 1)),
        bamboo +
            punchMask('covert', covertCuts) +
            punchMask('breast', breastCuts) +
            punchMask('peony', peonyCuts) +
            '<mask id="@clear"><rect width="1200" height="600" fill="white"/><rect x="285" y="78" width="630" height="282" fill="black"/></mask>'
    );
}

// 第四折 · 灯市。Lamp hinges lie on the underside of the bracket beam.
function arch() {
    const drum =
        path(
            'M-28 0Q-23 -18 -32 -29Q-43 -67 0 -81Q43 -67 32 -29Q23 -18 28 0Z' +
                rose(0, -45, 27, 10) +
                diamond(0, -12, 11, 6),
            'blue'
        ) +
        dot(0, -45, 30, 'none', gold, 1.3) +
        jewel(0, -45, 9, 'amber') +
        path('M-32 -8H32L39 1H-39Z' + repeat(7, (i) => diamond(i * 10 - 30, -4, 3, 3)), 'wood');
    return (
        lattice(4, 137, 80, 396) +
        repeat(2, (i) => at(13 + i * 67, 119, column(444) + at(0, 473, drum))) +
        at(112, 100, roof(), 0, 0.93, 0.95) +
        lattice(2, 107, 213, 19) +
        repeat(4, (i) => at(25 + i * 56, 115, bracket())) +
        path('M87 229Q103 153 183 134H86Z M95 195L99 145H144Q113 158 95 195Z', 'wood') +
        line('M90 204Q106 155 160 139H92Z', gold, 1.5) +
        at(
            46,
            339,
            path('M0 -71L37 -34V34L0 71L-37 34V-34Z M0 -58L29 -28V28L0 58L-29 28V-28Z', 'red') +
                jewel(0, 0, 19, 'amber') +
                pair(at(0, -29, ruyi(), 90, 0.16, 0.4))
        ) +
        path('M0 581H125L135 600H0Z' + repeat(10, (i) => diamond(8 + i * 12, 590, 5, 6)), 'wood')
    );
}
function town() {
    return (
        '<g opacity="0.22">' +
        repeat(10, (i) =>
            at(
                65 + i * 119,
                550 + 11 * Math.cos(i * 3),
                path(
                    'M-82 0Q-51 5 -41 -22H40Q52 3 82 0L57 12V70H-57V12Z' +
                        repeat(7, (j) => `M${j * 15 - 50} 18h10v24h-10Z`),
                    'wood'
                ) + line('M-65 3H65M-57 9H57', gold),
                0,
                0.97
            )
        ) +
        at(600, 502, distantTower(3), 0, 1.15, 0.94) +
        '</g>'
    );
}
function lantern() {
    const side =
        hide(arch()) +
        at(125, 120, palaceLamp(3.2, 1.22, 0.5), 0, 0.95) +
        at(215, 115, palaceLamp(3.6, 1.38, 2), 0, 0.78);
    return svg(
        'lantern',
        hide(town()) +
            side +
            at(1200, 0, side, 0, -1, 1) +
            at(311, 0, actor(true), 0, -0.92, 1) +
            at(883, 0, actor(), 0, 0.93, 1),
        bamboo + light + fret + apronMask
    );
}

export const SCENE_SVGS_PART1 = {
    bough: bough(),
    ferry: ferry(),
    wings: wings(),
    lantern: lantern(),
};
