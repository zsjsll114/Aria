/* ============================================================================
 * mods/google-material-ui/mod.js — Material 3 Expressive 引擎 v4.0
 *
 * 完整实现 Android 16 / Google Material 3 Expressive 运行时能力（60fps · 零常驻轮询 · 零残留卸载）：
 *   1. SchemeExpressive 鲜活三色调色板引擎：
 *      · 内置 8 套 M3 Expressive 高饱和协调色板（Android 16 莓果薰衣草 / 柑橘青柠森林 /
 *        经典紫罗兰 / Pixel Blue，各含深浅双色）+ 封面动态 HCT Expressive 取色（Primary +
 *        +42° 鲜活 Secondary + +120° 撞色 Tertiary + Vibrant 悬浮工具栏全套高对比色阶）；
 *      · 纯 MutationObserver / load 事件驱动，零常驻 setInterval；
 *   2. Wavy Scrubber 波形进度条挂载器：
 *      · 为工作区底栏、封面舞台与歌词悬浮底栏注入轻量 .m3e-wave-layer 波形层，
 *        播放态由纯 CSS 合成器驱动正弦波流动，暂停/拖动平滑收平，零 JS 逐帧开销；
 *   3. MaterialShapes SVG Defs 注入：
 *      · 注入标准归一化形状符号，供加载态、徽章与装饰使用，停用即 100% 回收；
 *   4. Expressive State Layer Ink Ripple + Connected Button Group 邻键弹性推挤：
 *      · 单代理 pointerdown/pointerup 事件驱动，按下时主按钮弹性微扩、相邻按钮顺势微让。
 * ============================================================================ */
(function () {
    const cfg = ctx.settings || {};
    const scheme = String(cfg.scheme || 'dynamic-dark');
    const motionScheme = String(cfg.motionScheme || 'expressive');
    const artworkShape = String(cfg.artworkShape || 'cookie-12');
    const toolbarStyle = String(cfg.toolbarStyle || 'vibrant');
    const railLayout = String(cfg.railLayout || 'm3-drawer');
    const bottomDock = String(cfg.bottomDock || 'floating-pill');
    const stageCard = String(cfg.stageCard || 'm3-split');
    const enableWavy = cfg.wavyProgress !== false;
    const enableRipple = cfg.ripple !== false;

    const isLight = (
        scheme === 'light'
        || scheme === 'dynamic-light'
        || scheme === 'm3-baseline-light'
        || scheme === 'expressive-berry-light'
        || scheme === 'expressive-citrus-light'
    );
    const isDynamic = scheme === 'dynamic-dark' || scheme === 'dynamic-light';

    ctx.setAttr('data-aria-mod-mode', isLight ? 'light' : 'dark');
    ctx.setAttr('data-aria-mod-scheme', scheme);
    ctx.setAttr('data-aria-mod-motion', motionScheme === 'standard' ? 'standard' : 'expressive');
    ctx.setAttr('data-aria-mod-shape', artworkShape);
    ctx.setAttr('data-aria-mod-toolbar', toolbarStyle === 'standard' ? 'standard' : 'vibrant');
    ctx.setAttr('data-aria-mod-wavy', enableWavy ? '1' : '0');
    ctx.setAttr('data-aria-mod-rail', railLayout);
    ctx.setAttr('data-aria-mod-bottombar', bottomDock);
    ctx.setAttr('data-aria-mod-stage', stageCard);
    ctx.setVar('--md-rail-w', railLayout === 'm3-rail' ? '88px' : '248px');
    ctx.setVar('--aria-ws-rail-w', railLayout === 'm3-rail' ? '88px' : '248px');

    /* ---------- 颜色工具：HSL ↔ RGB / Hex ---------- */
    function hslToRgb(h, s, l) {
        h = ((h % 360) + 360) % 360;
        s = Math.max(0, Math.min(1, s));
        l = Math.max(0, Math.min(1, l));
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = l - c / 2;
        let r = 0, g = 0, b = 0;
        if (h < 60) { r = c; g = x; }
        else if (h < 120) { r = x; g = c; }
        else if (h < 180) { g = c; b = x; }
        else if (h < 240) { g = x; b = c; }
        else if (h < 300) { r = x; b = c; }
        else { r = c; b = x; }
        return [
            Math.round((r + m) * 255),
            Math.round((g + m) * 255),
            Math.round((b + m) * 255),
        ];
    }

    function rgbToHex(rgb) {
        return '#' + rgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
    }

    function hslHex(h, s, l) {
        return rgbToHex(hslToRgb(h, s, l));
    }

    function hexToRgbStr(hex) {
        const clean = String(hex || '').replace('#', '');
        if (clean.length !== 6) return '216, 186, 255';
        return [
            parseInt(clean.slice(0, 2), 16),
            parseInt(clean.slice(2, 4), 16),
            parseInt(clean.slice(4, 6), 16),
        ].join(', ');
    }

    function rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h = 0, s = 0;
        const l = (max + min) / 2;
        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h *= 60;
        }
        return [h, s, l];
    }

    function rgbLuminance(rgb) {
        const lin = (c) => {
            const v = c / 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
    }

    function contrastWithWhite(rgb) {
        return 1.05 / (rgbLuminance(rgb) + 0.05);
    }

    /* 浅色模式主色自适应提亮：按真实 WCAG 相对亮度找到最明快且保证 >= 4.5:1 白字可读的 L 值，避免红/橙/蓝被压成暗泥色 */
    function pickLightPrimaryL(h, s, minContrast) {
        const target = minContrast || 4.55;
        let lo = 0.30;
        let hi = 0.56;
        let best = 0.44;
        for (let i = 0; i < 12; i++) {
            const mid = (lo + hi) * 0.5;
            const cr = contrastWithWhite(hslToRgb(h, s, mid));
            if (cr >= target) {
                best = mid;
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return best;
    }

    function applyTokenMap(map) {
        for (const k of Object.keys(map)) {
            ctx.setVar(k, map[k]);
        }
        const pri = map['--md-sys-color-primary'];
        const tert = map['--md-sys-color-tertiary'];
        const onSurf = map['--md-sys-color-on-surface'] || (isLight ? '#1f1829' : '#ede5f5');
        const onSurfVar = map['--md-sys-color-on-surface-variant'] || (isLight ? '#4b4358' : '#cdc4d9');
        const onSurfMuted = map['--md-sys-color-on-surface-muted'] || (isLight ? '#6e647c' : '#998fa6');
        const surfHigh = map['--md-sys-color-surface-container-high'] || (isLight ? '#e8e4ec' : '#2f2a3c');
        const outlineVar = map['--md-sys-color-outline-variant'] || (isLight ? '#cfc4dc' : '#4d4359');
        const onSurfRgb = hexToRgbStr(onSurf);

        /* 同步所有 --aria-* 与交互态衍生令牌，彻底杜绝 manifest 静态薰衣草紫令牌残留 */
        ctx.setVar('--aria-text-1', onSurf);
        ctx.setVar('--aria-text-2', onSurfVar);
        ctx.setVar('--aria-text-3', onSurfMuted);
        ctx.setVar('--aria-success', isLight ? '#146c43' : '#7ce49d');
        ctx.setVar('--aria-danger', isLight ? '#b3261e' : '#ffb4ab');
        ctx.setVar('--aria-warning', isLight ? '#9a5b00' : '#ffb870');
        ctx.setVar('--aria-surface-1', map['--md-sys-color-surface-container-low'] || (isLight ? '#f4f0f8' : '#252130'));
        ctx.setVar('--aria-surface-2', map['--md-sys-color-surface-container'] || (isLight ? '#ece7f2' : '#2b2638'));
        ctx.setVar('--aria-glass-bg', surfHigh);
        ctx.setVar('--aria-glass-border', outlineVar);
        ctx.setVar('--aria-mod-win-border', outlineVar);
        ctx.setVar('--md-state-hover', `rgba(${onSurfRgb}, ${isLight ? '0.075' : '0.095'})`);
        ctx.setVar('--md-state-pressed', `rgba(${onSurfRgb}, ${isLight ? '0.13' : '0.16'})`);
        ctx.setVar('--md-sys-color-scrim', isLight ? `rgba(${onSurfRgb}, 0.34)` : 'rgba(10, 12, 16, 0.56)');
        if (!map['--md-dock-btn-bg']) {
            ctx.setVar('--md-dock-btn-bg', isLight ? 'rgba(255, 255, 255, 0.62)' : 'rgba(255, 255, 255, 0.14)');
        }
        if (pri) {
            const rgb = hexToRgbStr(pri);
            ctx.setVar('--aria-accent', pri);
            ctx.setVar('--aria-accent-rgb', rgb);
            ctx.setVar('--aria-focus-ring', `2px solid ${pri}`);
            ctx.setVar('--md-state-primary-hover', `rgba(${rgb}, ${isLight ? '0.11' : '0.15'})`);
            ctx.setVar('--md-state-primary-pressed', `rgba(${rgb}, ${isLight ? '0.18' : '0.24'})`);
        }
        if (tert) {
            ctx.setVar('--md-tertiary-rgb', hexToRgbStr(tert));
        }
        if (typeof ctx.setSplashTheme === 'function') {
            const bg = map['--md-sys-color-background'] || (isLight ? '#f7f8fa' : '#14171c');
            const fg = onSurf;
            const accent = pri || (isLight ? '#1a66c4' : '#9ecaff');
            const rgb = hexToRgbStr(accent);
            ctx.setSplashTheme({
                mode: isLight ? 'light' : 'dark',
                bg,
                fg,
                muted: onSurfMuted,
                accent,
                glow: isLight
                    ? `radial-gradient(circle, rgba(${rgb}, 0.22) 0%, transparent 72%)`
                    : `radial-gradient(circle, rgba(${rgb}, 0.30) 0%, transparent 72%)`,
                surface: map['--md-sys-color-primary-container'] || (isLight ? '#dde8fb' : '#253959'),
                border: outlineVar,
                font: '"Google Sans Flex", "Google Sans", "Plus Jakarta Sans", "Segoe UI Variable Display", "Microsoft YaHei UI", sans-serif',
            });
        }
    }

    /* ---------- M3 Expressive 高饱和表现力色板库（含 Vibrant 工具栏专用高对比令牌） ---------- */
    const PRESETS = {
        'expressive-berry-dark': {
            '--md-sys-color-primary': '#e4b7ff',
            '--md-sys-color-primary-hover': '#f0d4ff',
            '--md-sys-color-on-primary': '#3e0e6e',
            '--md-sys-color-primary-container': '#5c2894',
            '--md-sys-color-on-primary-container': '#f4e4ff',
            '--md-sys-color-secondary': '#ffb1c8',
            '--md-sys-color-secondary-container': '#632941',
            '--md-sys-color-on-secondary-container': '#ffd9e3',
            '--md-sys-color-tertiary': '#7ee5b6',
            '--md-sys-color-on-tertiary': '#003824',
            '--md-sys-color-tertiary-container': '#0a5237',
            '--md-sys-color-on-tertiary-container': '#b5ffda',
            '--md-sys-color-background': '#16111d',
            '--md-sys-color-surface': '#191321',
            '--md-sys-color-surface-dim': '#110d17',
            '--md-sys-color-surface-container-lowest': '#0f0b15',
            '--md-sys-color-surface-container-low': '#20192a',
            '--md-sys-color-surface-container': '#271f33',
            '--md-sys-color-surface-container-high': '#322942',
            '--md-sys-color-surface-container-highest': '#3f3452',
            '--md-sys-color-on-surface': '#f0e6f9',
            '--md-sys-color-on-surface-variant': '#d1c2e0',
            '--md-sys-color-on-surface-muted': '#9c8db0',
            '--md-sys-color-outline': '#9c8db0',
            '--md-sys-color-outline-variant': '#504263',
            '--md-sys-color-inverse-surface': '#f0e6f9',
            '--md-sys-color-inverse-on-surface': '#322940',
            '--md-vibrant-dock-bg': '#321e54',
            '--md-vibrant-dock-fg': '#f6ebff',
            '--md-vibrant-dock-muted': '#d7c2f0',
            '--md-vibrant-dock-track': 'rgba(246, 235, 255, 0.22)',
            '--md-vibrant-fab-bg': '#ffb1c8',
            '--md-vibrant-fab-hover': '#ffc8d9',
            '--md-vibrant-fab-fg': '#4c0f28',
        },
        'expressive-berry-light': {
            '--md-sys-color-primary': '#7636c2',
            '--md-sys-color-primary-hover': '#6227aa',
            '--md-sys-color-on-primary': '#ffffff',
            '--md-sys-color-primary-container': '#eedbff',
            '--md-sys-color-on-primary-container': '#2b0057',
            '--md-sys-color-secondary': '#b02e63',
            '--md-sys-color-secondary-container': '#ffd8e6',
            '--md-sys-color-on-secondary-container': '#3f001d',
            '--md-sys-color-tertiary': '#006c4b',
            '--md-sys-color-on-tertiary': '#ffffff',
            '--md-sys-color-tertiary-container': '#a6f6d0',
            '--md-sys-color-on-tertiary-container': '#002114',
            '--md-sys-color-background': '#fcf5ff',
            '--md-sys-color-surface': '#ffffff',
            '--md-sys-color-surface-dim': '#e4d6f0',
            '--md-sys-color-surface-container-lowest': '#ffffff',
            '--md-sys-color-surface-container-low': '#f7eefc',
            '--md-sys-color-surface-container': '#f1e5fa',
            '--md-sys-color-surface-container-high': '#e8d9f5',
            '--md-sys-color-surface-container-highest': '#decbee',
            '--md-sys-color-on-surface': '#20162b',
            '--md-sys-color-on-surface-variant': '#4d3e5e',
            '--md-sys-color-on-surface-muted': '#766689',
            '--md-sys-color-outline': '#7f6f92',
            '--md-sys-color-outline-variant': '#d1c2e2',
            '--md-sys-color-inverse-surface': '#342942',
            '--md-sys-color-inverse-on-surface': '#f8eeff',
            '--md-vibrant-dock-bg': '#ead4ff',
            '--md-vibrant-dock-fg': '#280750',
            '--md-vibrant-dock-muted': '#553480',
            '--md-vibrant-dock-track': 'rgba(40, 7, 80, 0.16)',
            '--md-vibrant-fab-bg': '#7636c2',
            '--md-vibrant-fab-hover': '#6227aa',
            '--md-vibrant-fab-fg': '#ffffff',
        },
        'expressive-citrus-dark': {
            '--md-sys-color-primary': '#b2f068',
            '--md-sys-color-primary-hover': '#c7f88c',
            '--md-sys-color-on-primary': '#1e3700',
            '--md-sys-color-primary-container': '#31520a',
            '--md-sys-color-on-primary-container': '#d5ff9d',
            '--md-sys-color-secondary': '#ffca7a',
            '--md-sys-color-secondary-container': '#573c0d',
            '--md-sys-color-on-secondary-container': '#ffe2b6',
            '--md-sys-color-tertiary': '#7ed4ff',
            '--md-sys-color-on-tertiary': '#00354a',
            '--md-sys-color-tertiary-container': '#004d6b',
            '--md-sys-color-on-tertiary-container': '#c5ecff',
            '--md-sys-color-background': '#11160f',
            '--md-sys-color-surface': '#141a11',
            '--md-sys-color-surface-dim': '#0d110b',
            '--md-sys-color-surface-container-lowest': '#0b0f0a',
            '--md-sys-color-surface-container-low': '#1a2117',
            '--md-sys-color-surface-container': '#21291d',
            '--md-sys-color-surface-container-high': '#2b3526',
            '--md-sys-color-surface-container-highest': '#364230',
            '--md-sys-color-on-surface': '#e6eee0',
            '--md-sys-color-on-surface-variant': '#c3ceb9',
            '--md-sys-color-on-surface-muted': '#8d9984',
            '--md-sys-color-outline': '#8d9984',
            '--md-sys-color-outline-variant': '#434f3c',
            '--md-sys-color-inverse-surface': '#e6eee0',
            '--md-sys-color-inverse-on-surface': '#293225',
            '--md-vibrant-dock-bg': '#243a15',
            '--md-vibrant-dock-fg': '#e4ffbe',
            '--md-vibrant-dock-muted': '#bad994',
            '--md-vibrant-dock-track': 'rgba(228, 255, 190, 0.22)',
            '--md-vibrant-fab-bg': '#b2f068',
            '--md-vibrant-fab-hover': '#c7f88c',
            '--md-vibrant-fab-fg': '#1b3300',
        },
        'expressive-citrus-light': {
            '--md-sys-color-primary': '#3e6907',
            '--md-sys-color-primary-hover': '#315404',
            '--md-sys-color-on-primary': '#ffffff',
            '--md-sys-color-primary-container': '#c6f687',
            '--md-sys-color-on-primary-container': '#102000',
            '--md-sys-color-secondary': '#8c5300',
            '--md-sys-color-secondary-container': '#ffddb3',
            '--md-sys-color-on-secondary-container': '#2c1600',
            '--md-sys-color-tertiary': '#00648a',
            '--md-sys-color-on-tertiary': '#ffffff',
            '--md-sys-color-tertiary-container': '#c5eaff',
            '--md-sys-color-on-tertiary-container': '#001e2c',
            '--md-sys-color-background': '#f7fbf0',
            '--md-sys-color-surface': '#ffffff',
            '--md-sys-color-surface-dim': '#d9e3cf',
            '--md-sys-color-surface-container-lowest': '#ffffff',
            '--md-sys-color-surface-container-low': '#f1f7e8',
            '--md-sys-color-surface-container': '#e9f1df',
            '--md-sys-color-surface-container-high': '#dfe9d3',
            '--md-sys-color-surface-container-highest': '#d4e1c5',
            '--md-sys-color-on-surface': '#192014',
            '--md-sys-color-on-surface-variant': '#424d3b',
            '--md-sys-color-on-surface-muted': '#677460',
            '--md-sys-color-outline': '#727f6a',
            '--md-sys-color-outline-variant': '#c2cfb9',
            '--md-sys-color-inverse-surface': '#2d3527',
            '--md-sys-color-inverse-on-surface': '#eff6e7',
            '--md-vibrant-dock-bg': '#d4f6a4',
            '--md-vibrant-dock-fg': '#142600',
            '--md-vibrant-dock-muted': '#3a561a',
            '--md-vibrant-dock-track': 'rgba(20, 38, 0, 0.16)',
            '--md-vibrant-fab-bg': '#3e6907',
            '--md-vibrant-fab-hover': '#315404',
            '--md-vibrant-fab-fg': '#ffffff',
        },
        'm3-baseline-dark': {
            '--md-sys-color-primary': '#d8baff',
            '--md-sys-color-primary-hover': '#e6d2ff',
            '--md-sys-color-on-primary': '#381674',
            '--md-sys-color-primary-container': '#523294',
            '--md-sys-color-on-primary-container': '#efe0ff',
            '--md-sys-color-secondary': '#d4c0ee',
            '--md-sys-color-secondary-container': '#4f4168',
            '--md-sys-color-on-secondary-container': '#eee0ff',
            '--md-sys-color-tertiary': '#ffb3c9',
            '--md-sys-color-on-tertiary': '#4f1e30',
            '--md-sys-color-tertiary-container': '#6b3449',
            '--md-sys-color-on-tertiary-container': '#ffd9e4',
            '--md-sys-color-background': '#14111a',
            '--md-sys-color-surface': '#17141e',
            '--md-sys-color-surface-dim': '#100d15',
            '--md-sys-color-surface-container-lowest': '#0e0c13',
            '--md-sys-color-surface-container-low': '#1e1a26',
            '--md-sys-color-surface-container': '#24202e',
            '--md-sys-color-surface-container-high': '#2f2a3c',
            '--md-sys-color-surface-container-highest': '#3b354b',
            '--md-sys-color-on-surface': '#ebe4f3',
            '--md-sys-color-on-surface-variant': '#cdc4d9',
            '--md-sys-color-on-surface-muted': '#968da3',
            '--md-sys-color-outline': '#968da3',
            '--md-sys-color-outline-variant': '#4c4559',
            '--md-sys-color-inverse-surface': '#ebe4f3',
            '--md-sys-color-inverse-on-surface': '#322d3b',
            '--md-vibrant-dock-bg': '#312352',
            '--md-vibrant-dock-fg': '#f3e8ff',
            '--md-vibrant-dock-muted': '#cfc0e8',
            '--md-vibrant-dock-track': 'rgba(243, 232, 255, 0.22)',
            '--md-vibrant-fab-bg': '#d8baff',
            '--md-vibrant-fab-hover': '#e6d2ff',
            '--md-vibrant-fab-fg': '#381674',
        },
        'm3-baseline-light': {
            '--md-sys-color-primary': '#6845b8',
            '--md-sys-color-primary-hover': '#5736a3',
            '--md-sys-color-on-primary': '#ffffff',
            '--md-sys-color-primary-container': '#ecdeff',
            '--md-sys-color-on-primary-container': '#22005d',
            '--md-sys-color-secondary': '#655586',
            '--md-sys-color-secondary-container': '#e9ddff',
            '--md-sys-color-on-secondary-container': '#20133d',
            '--md-sys-color-tertiary': '#8a4661',
            '--md-sys-color-on-tertiary': '#ffffff',
            '--md-sys-color-tertiary-container': '#ffd8e5',
            '--md-sys-color-on-tertiary-container': '#38091e',
            '--md-sys-color-background': '#fdf6ff',
            '--md-sys-color-surface': '#ffffff',
            '--md-sys-color-surface-dim': '#e1d7ec',
            '--md-sys-color-surface-container-lowest': '#ffffff',
            '--md-sys-color-surface-container-low': '#f7f0fc',
            '--md-sys-color-surface-container': '#f2e8fa',
            '--md-sys-color-surface-container-high': '#e9ddf4',
            '--md-sys-color-surface-container-highest': '#e0d2ee',
            '--md-sys-color-on-surface': '#1e1926',
            '--md-sys-color-on-surface-variant': '#4b4358',
            '--md-sys-color-on-surface-muted': '#746b82',
            '--md-sys-color-outline': '#7d738c',
            '--md-sys-color-outline-variant': '#cdc3db',
            '--md-sys-color-inverse-surface': '#332d3d',
            '--md-sys-color-inverse-on-surface': '#f6effb',
            '--md-vibrant-dock-bg': '#eadbff',
            '--md-vibrant-dock-fg': '#22005d',
            '--md-vibrant-dock-muted': '#513788',
            '--md-vibrant-dock-track': 'rgba(34, 0, 93, 0.16)',
            '--md-vibrant-fab-bg': '#6845b8',
            '--md-vibrant-fab-hover': '#5736a3',
            '--md-vibrant-fab-fg': '#ffffff',
        },
        'dark': {
            '--md-sys-color-primary': '#9ecaff',
            '--md-sys-color-primary-hover': '#bedbff',
            '--md-sys-color-on-primary': '#00325b',
            '--md-sys-color-primary-container': '#004982',
            '--md-sys-color-on-primary-container': '#d2e5ff',
            '--md-sys-color-secondary': '#b2c8ee',
            '--md-sys-color-secondary-container': '#1f4978',
            '--md-sys-color-on-secondary-container': '#cde4ff',
            '--md-sys-color-tertiary': '#f2b3e5',
            '--md-sys-color-on-tertiary': '#4c1c45',
            '--md-sys-color-tertiary-container': '#67335e',
            '--md-sys-color-on-tertiary-container': '#ffd7f5',
            '--md-sys-color-background': '#10141c',
            '--md-sys-color-surface': '#131720',
            '--md-sys-color-surface-dim': '#0c1017',
            '--md-sys-color-surface-container-lowest': '#0b0e14',
            '--md-sys-color-surface-container-low': '#191f2b',
            '--md-sys-color-surface-container': '#202736',
            '--md-sys-color-surface-container-high': '#293245',
            '--md-sys-color-surface-container-highest': '#343f56',
            '--md-sys-color-on-surface': '#e4e9f5',
            '--md-sys-color-on-surface-variant': '#c2cbe0',
            '--md-sys-color-on-surface-muted': '#8b95ad',
            '--md-sys-color-outline': '#8b95ad',
            '--md-sys-color-outline-variant': '#414b61',
            '--md-sys-color-inverse-surface': '#e4e9f5',
            '--md-sys-color-inverse-on-surface': '#2c313d',
            '--md-vibrant-dock-bg': '#173156',
            '--md-vibrant-dock-fg': '#dcecff',
            '--md-vibrant-dock-muted': '#aac7ed',
            '--md-vibrant-dock-track': 'rgba(220, 236, 255, 0.22)',
            '--md-vibrant-fab-bg': '#9ecaff',
            '--md-vibrant-fab-hover': '#bedbff',
            '--md-vibrant-fab-fg': '#00325b',
        },
        'light': {
            '--md-sys-color-primary': '#0b57d0',
            '--md-sys-color-primary-hover': '#0842a0',
            '--md-sys-color-on-primary': '#ffffff',
            '--md-sys-color-primary-container': '#d3e3fd',
            '--md-sys-color-on-primary-container': '#041e49',
            '--md-sys-color-secondary': '#405f90',
            '--md-sys-color-secondary-container': '#c4e5ff',
            '--md-sys-color-on-secondary-container': '#001e37',
            '--md-sys-color-tertiary': '#834678',
            '--md-sys-color-on-tertiary': '#ffffff',
            '--md-sys-color-tertiary-container': '#ffd7f4',
            '--md-sys-color-on-tertiary-container': '#350830',
            '--md-sys-color-background': '#f1f6fd',
            '--md-sys-color-surface': '#ffffff',
            '--md-sys-color-surface-dim': '#dbe3f1',
            '--md-sys-color-surface-container-lowest': '#ffffff',
            '--md-sys-color-surface-container-low': '#edf3fc',
            '--md-sys-color-surface-container': '#e4edf9',
            '--md-sys-color-surface-container-high': '#d9e5f5',
            '--md-sys-color-surface-container-highest': '#cddcf0',
            '--md-sys-color-on-surface': '#181d26',
            '--md-sys-color-on-surface-variant': '#414957',
            '--md-sys-color-on-surface-muted': '#636d7e',
            '--md-sys-color-outline': '#707a8c',
            '--md-sys-color-outline-variant': '#c0cadb',
            '--md-sys-color-inverse-surface': '#2c313b',
            '--md-sys-color-inverse-on-surface': '#f0f4fa',
            '--md-vibrant-dock-bg': '#d3e4ff',
            '--md-vibrant-dock-fg': '#052252',
            '--md-vibrant-dock-muted': '#2a4c82',
            '--md-vibrant-dock-track': 'rgba(5, 34, 82, 0.16)',
            '--md-vibrant-fab-bg': '#0b57d0',
            '--md-vibrant-fab-hover': '#0842a0',
            '--md-vibrant-fab-fg': '#ffffff',
        },
    };

    /* ---------- SchemeTonalSpot / Expressive 封面同源色板生成器（Primary + +12° 同系 Secondary + +48° 邻近 Tertiary） ---------- */
    function applyTonalSeed(hue, sat) {
        const h = ((hue % 360) + 360) % 360;
        /* ★ 2026-12-04：收紧副色与第三色色相偏移（原 +42°/+120° 会把蓝/青封面强行漂成薰衣草紫），
           并按 WCAG 相对亮度自算浅色主色明度，避免红/橙/蓝主按钮偏暗发闷。 */
        const hSec = (h + 12) % 360;
        const hTert = (h + 48) % 360;
        const isNeutralSeed = (sat || 0) < 0.16;
        const ch = isNeutralSeed ? 0.14 : Math.max(0.46, Math.min(0.84, (sat || 0.60) * 1.12));
        const ns = isNeutralSeed ? 0.06 : (isLight ? 0.22 : 0.16);
        const nvs = isNeutralSeed ? 0.08 : (isLight ? 0.18 : 0.18);

        if (isLight) {
            const priSat = isNeutralSeed ? 0.18 : Math.min(0.84, ch + 0.12);
            const priL = pickLightPrimaryL(h, priSat, 4.55);
            const priHoverL = Math.max(0.28, priL - 0.045);
            const secSat = isNeutralSeed ? 0.14 : Math.min(0.64, ch * 0.78);
            const secL = pickLightPrimaryL(hSec, secSat, 4.55);
            const tertSat = isNeutralSeed ? 0.18 : Math.min(0.66, ch * 0.80);
            const tertL = pickLightPrimaryL(hTert, tertSat, 4.55);
            const dockFg = hslHex(h, isNeutralSeed ? 0.16 : 0.72, 0.17);
            const dockFgRgb = hexToRgbStr(dockFg);
            applyTokenMap({
                '--md-sys-color-primary': hslHex(h, priSat, priL),
                '--md-sys-color-primary-hover': hslHex(h, Math.min(0.88, priSat + 0.04), priHoverL),
                '--md-sys-color-on-primary': '#ffffff',
                '--md-sys-color-primary-container': hslHex(h, isNeutralSeed ? 0.16 : Math.min(0.88, ch + 0.14), 0.90),
                '--md-sys-color-on-primary-container': dockFg,
                '--md-sys-color-secondary': hslHex(hSec, secSat, secL),
                '--md-sys-color-secondary-container': hslHex(hSec, isNeutralSeed ? 0.14 : Math.min(0.76, ch + 0.04), 0.89),
                '--md-sys-color-on-secondary-container': hslHex(hSec, isNeutralSeed ? 0.16 : 0.68, 0.18),
                '--md-sys-color-tertiary': hslHex(hTert, tertSat, tertL),
                '--md-sys-color-on-tertiary': '#ffffff',
                '--md-sys-color-tertiary-container': hslHex(hTert, isNeutralSeed ? 0.16 : 0.76, 0.89),
                '--md-sys-color-on-tertiary-container': hslHex(hTert, isNeutralSeed ? 0.16 : 0.68, 0.17),
                '--md-sys-color-background': hslHex(h, ns, 0.968),
                '--md-sys-color-surface': hslHex(h, ns * 0.55, 0.995),
                '--md-sys-color-surface-dim': hslHex(h, ns, 0.895),
                '--md-sys-color-surface-container-lowest': '#ffffff',
                '--md-sys-color-surface-container-low': hslHex(h, ns, 0.958),
                '--md-sys-color-surface-container': hslHex(h, ns * 1.06, 0.934),
                '--md-sys-color-surface-container-high': hslHex(h, ns * 1.12, 0.902),
                '--md-sys-color-surface-container-highest': hslHex(h, ns * 1.18, 0.868),
                '--md-sys-color-on-surface': hslHex(h, 0.14, 0.12),
                '--md-sys-color-on-surface-variant': hslHex(h, nvs, 0.30),
                '--md-sys-color-on-surface-muted': hslHex(h, nvs, 0.45),
                '--md-sys-color-outline': hslHex(h, nvs, 0.50),
                '--md-sys-color-outline-variant': hslHex(h, nvs, 0.80),
                '--md-sys-color-inverse-surface': hslHex(h, 0.14, 0.20),
                '--md-sys-color-inverse-on-surface': hslHex(h, ns, 0.96),
                '--md-vibrant-dock-bg': hslHex(h, isNeutralSeed ? 0.16 : Math.min(0.84, ch + 0.10), 0.90),
                '--md-vibrant-dock-fg': dockFg,
                '--md-vibrant-dock-muted': hslHex(h, isNeutralSeed ? 0.14 : 0.46, 0.32),
                '--md-vibrant-dock-track': `rgba(${dockFgRgb}, 0.16)`,
                '--md-dock-btn-bg': 'rgba(255, 255, 255, 0.64)',
                '--md-vibrant-fab-bg': hslHex(h, priSat, priL),
                '--md-vibrant-fab-hover': hslHex(h, Math.min(0.88, priSat + 0.04), priHoverL),
                '--md-vibrant-fab-fg': '#ffffff',
            });
        } else {
            const dockFg = hslHex(h, isNeutralSeed ? 0.12 : 0.90, 0.94);
            const dockFgRgb = hexToRgbStr(dockFg);
            applyTokenMap({
                '--md-sys-color-primary': hslHex(h, isNeutralSeed ? 0.16 : Math.min(0.94, ch + 0.20), 0.83),
                '--md-sys-color-primary-hover': hslHex(h, isNeutralSeed ? 0.18 : Math.min(0.96, ch + 0.22), 0.89),
                '--md-sys-color-on-primary': hslHex(h, isNeutralSeed ? 0.16 : 0.76, 0.18),
                '--md-sys-color-primary-container': hslHex(h, isNeutralSeed ? 0.16 : Math.min(0.72, ch + 0.08), 0.38),
                '--md-sys-color-on-primary-container': dockFg,
                '--md-sys-color-secondary': hslHex(hSec, isNeutralSeed ? 0.14 : Math.min(0.78, ch + 0.08), 0.82),
                '--md-sys-color-secondary-container': hslHex(hSec, isNeutralSeed ? 0.16 : Math.min(0.56, ch * 0.74), 0.35),
                '--md-sys-color-on-secondary-container': hslHex(hSec, isNeutralSeed ? 0.14 : 0.86, 0.93),
                '--md-sys-color-tertiary': hslHex(hTert, isNeutralSeed ? 0.16 : 0.78, 0.80),
                '--md-sys-color-on-tertiary': hslHex(hTert, isNeutralSeed ? 0.16 : 0.70, 0.18),
                '--md-sys-color-tertiary-container': hslHex(hTert, isNeutralSeed ? 0.16 : 0.58, 0.34),
                '--md-sys-color-on-tertiary-container': hslHex(hTert, isNeutralSeed ? 0.14 : 0.90, 0.92),
                '--md-sys-color-background': hslHex(h, ns, 0.084),
                '--md-sys-color-surface': hslHex(h, ns, 0.098),
                '--md-sys-color-surface-dim': hslHex(h, ns, 0.064),
                '--md-sys-color-surface-container-lowest': hslHex(h, ns, 0.058),
                '--md-sys-color-surface-container-low': hslHex(h, ns * 1.12, 0.128),
                '--md-sys-color-surface-container': hslHex(h, ns * 1.22, 0.164),
                '--md-sys-color-surface-container-high': hslHex(h, ns * 1.32, 0.215),
                '--md-sys-color-surface-container-highest': hslHex(h, ns * 1.40, 0.278),
                '--md-sys-color-on-surface': hslHex(h, 0.16, 0.93),
                '--md-sys-color-on-surface-variant': hslHex(h, 0.18, 0.82),
                '--md-sys-color-on-surface-muted': hslHex(h, 0.14, 0.64),
                '--md-sys-color-outline': hslHex(h, 0.14, 0.62),
                '--md-sys-color-outline-variant': hslHex(h, 0.18, 0.34),
                '--md-sys-color-inverse-surface': hslHex(h, 0.16, 0.93),
                '--md-sys-color-inverse-on-surface': hslHex(h, 0.14, 0.19),
                '--md-vibrant-dock-bg': hslHex(h, isNeutralSeed ? 0.16 : Math.min(0.56, ch * 0.78), 0.24),
                '--md-vibrant-dock-fg': dockFg,
                '--md-vibrant-dock-muted': hslHex(h, isNeutralSeed ? 0.14 : 0.42, 0.82),
                '--md-vibrant-dock-track': `rgba(${dockFgRgb}, 0.22)`,
                '--md-dock-btn-bg': 'rgba(255, 255, 255, 0.14)',
                '--md-vibrant-fab-bg': hslHex(h, isNeutralSeed ? 0.18 : Math.min(0.94, ch + 0.18), 0.83),
                '--md-vibrant-fab-hover': hslHex(h, isNeutralSeed ? 0.20 : Math.min(0.96, ch + 0.20), 0.89),
                '--md-vibrant-fab-fg': hslHex(h, isNeutralSeed ? 0.16 : 0.76, 0.18),
            });
        }
    }

    /* 封面动态 HCT 取色（支持跨域封面经本机 /proxy 同源无污染采样 + 双封面层监听） */
    let appliedCoverSrc = '';
    let pendingCoverSrc = '';
    let coverExtractSeq = 0;

    function scoreSeedFromPixels(data) {
        if (!data || !data.length) return null;
        const buckets = new Array(36).fill(0);
        const satSums = new Array(36).fill(0);
        const counts = new Array(36).fill(0);
        const softBuckets = new Array(36).fill(0);
        const softSats = new Array(36).fill(0);
        const softCounts = new Array(36).fill(0);
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 160) continue;
            const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
            if (l < 0.08 || l > 0.94) continue;
            const idx = Math.floor(((h % 360) + 360) % 360 / 10) % 36;
            const lumWeight = Math.max(0.15, 1 - Math.abs(l - 0.50) * 1.15);
            if (s >= 0.16 && l >= 0.12 && l <= 0.88) {
                const score = Math.pow(s, 1.45) * lumWeight;
                buckets[idx] += Math.max(0.04, score);
                satSums[idx] += s;
                counts[idx] += 1;
            } else if (s >= 0.06) {
                softBuckets[idx] += s * lumWeight;
                softSats[idx] += s;
                softCounts[idx] += 1;
            }
        }
        let bestIdx = -1;
        let bestVal = 0;
        for (let i = 0; i < 36; i++) {
            const prev = (i + 35) % 36;
            const next = (i + 1) % 36;
            const smooth = buckets[i] + buckets[prev] * 0.35 + buckets[next] * 0.35;
            if (smooth > bestVal && counts[i] > 0) {
                bestVal = smooth;
                bestIdx = i;
            }
        }
        if (bestIdx >= 0 && counts[bestIdx] > 0) {
            return { hue: bestIdx * 10 + 5, sat: Math.max(0.38, satSums[bestIdx] / counts[bestIdx]) };
        }
        for (let i = 0; i < 36; i++) {
            if (softBuckets[i] > bestVal && softCounts[i] > 0) {
                bestVal = softBuckets[i];
                bestIdx = i;
            }
        }
        if (bestIdx >= 0 && softCounts[bestIdx] > 0) {
            return { hue: bestIdx * 10 + 5, sat: Math.max(0.28, softSats[bestIdx] / softCounts[bestIdx]) };
        }
        return null;
    }

    function syncCoverPalette() {
        if (!isDynamic) return;
        const img = ctx.getCurrentCoverImg();
        const src = (img && (img.currentSrc || img.getAttribute('src') || img.src)) || '';
        if (!src || src.startsWith('data:image/svg')) return;
        if (src === appliedCoverSrc || src === pendingCoverSrc) return;
        pendingCoverSrc = src;
        const seq = ++coverExtractSeq;

        if (typeof ctx.sampleCoverPixels === 'function') {
            ctx.sampleCoverPixels(img, 32, (pixels) => {
                if (seq !== coverExtractSeq) return;
                pendingCoverSrc = '';
                const seed = scoreSeedFromPixels(pixels);
                if (seed) {
                    appliedCoverSrc = src;
                    applyTonalSeed(seed.hue, seed.sat);
                } else {
                    /* 黑白/低饱和封面回落中性冷灰，不回落成薰衣草紫 */
                    appliedCoverSrc = src;
                    applyTonalSeed(215, 0.10);
                }
            });
            return;
        }
        pendingCoverSrc = '';
    }

    if (isDynamic) {
        /* 动态取色首帧采用中性清透色阶，等待封面像素落地即刻着色，绝不闪出薰衣草紫 */
        applyTonalSeed(215, 0.10);
        syncCoverPalette();
        ctx.setTimeout(syncCoverPalette, 350);
        ctx.setTimeout(syncCoverPalette, 1200);
        ctx.setTimeout(syncCoverPalette, 2400);
        const coverTargets = [
            ctx.doc.getElementById('songCover'),
            ctx.doc.getElementById('songCover2'),
            ctx.doc.getElementById('ariaWsNowCover'),
            ctx.doc.getElementById('bottomSongCover'),
            ctx.doc.querySelector('.cover-area .song-cover-1'),
            ctx.doc.querySelector('.cover-area .song-cover-2'),
        ].filter((el, idx, arr) => Boolean(el) && arr.indexOf(el) === idx);
        for (const t of coverTargets) {
            ctx.on(t, 'load', () => {
                appliedCoverSrc = '';
                pendingCoverSrc = '';
                syncCoverPalette();
            });
        }
        if (typeof MutationObserver !== 'undefined' && coverTargets.length) {
            let coverMoPending = false;
            const mo = new MutationObserver(() => {
                if (coverMoPending) return;
                coverMoPending = true;
                ctx.setTimeout(() => {
                    coverMoPending = false;
                    syncCoverPalette();
                }, 90);
            });
            for (const t of coverTargets) {
                mo.observe(t, { attributes: true, attributeFilter: ['src', 'style', 'class'] });
            }
            ctx.onCleanup(() => mo.disconnect());
        }
    } else if (PRESETS[scheme]) {
        applyTokenMap(PRESETS[scheme]);
    } else {
        applyTokenMap(isLight ? PRESETS['expressive-berry-light'] : PRESETS['expressive-berry-dark']);
    }

    /* ---------- Wavy Scrubber 波形进度条 + 高潮黄标随波贴合同步器（零 JS 逐帧动画，卸载零残留） ---------- */
    const mountedWaveNodes = [];
    const chorusCleanups = [];
    const TRACK_PAIRS = [
        ['ariaWsProgTrack', 'ariaWsProgFill'],
        ['progressTrack', 'progress'],
        ['bottomProgressTrack', 'bottomProgressBar'],
        ['previewProgressBar', 'previewProgressFill'],
    ];

    function syncTrackWidth(track, fill) {
        if (!track || !fill || !fill.style) return;
        const w = track.clientWidth || (typeof track.getBoundingClientRect === 'function' ? track.getBoundingClientRect().width : 0);
        if (w > 0 && track.__m3eLastW !== w) {
            track.__m3eLastW = w;
            fill.style.setProperty('--m3e-track-w', `${w}px`);
        }
    }

    function ensureWavyLayers() {
        if (!ctx.doc || typeof ctx.doc.getElementById !== 'function') return;
        for (const [trackId, fillId] of TRACK_PAIRS) {
            const track = ctx.doc.getElementById(trackId);
            const fill = ctx.doc.getElementById(fillId);
            if (!fill || typeof fill.appendChild !== 'function') continue;

            let waveLayer = fill.querySelector ? fill.querySelector('.m3e-wave-layer') : null;
            if (enableWavy && !waveLayer) {
                waveLayer = ctx.doc.createElement('span');
                waveLayer.className = 'm3e-wave-layer';
                waveLayer.setAttribute('data-aria-mod-el', 'm3e-wave');
                waveLayer.setAttribute('aria-hidden', 'true');
                /* ★ GPU 合成器层：波浪静态 mask 挂在 .m3e-wave-inner，用纯 transform:translate3d 流动，
                   高潮轨 .m3e-chorus-rail 同步反向 translate3d 抵消位移，0 主线程 RecalcStyle + 100% 贴合波浪线 */
                const waveInner = ctx.doc.createElement('span');
                waveInner.className = 'm3e-wave-inner';
                const waveRail = ctx.doc.createElement('span');
                waveRail.className = 'm3e-chorus-rail';
                waveInner.appendChild(waveRail);
                waveLayer.appendChild(waveInner);
                fill.appendChild(waveLayer);
                mountedWaveNodes.push(waveLayer);
            }

            let flatLayer = fill.querySelector ? fill.querySelector('.m3e-flat-chorus') : null;
            if (!flatLayer) {
                flatLayer = ctx.doc.createElement('span');
                flatLayer.className = 'm3e-flat-chorus';
                flatLayer.setAttribute('data-aria-mod-el', 'm3e-flat-chorus');
                flatLayer.setAttribute('aria-hidden', 'true');
                const flatRail = ctx.doc.createElement('span');
                flatRail.className = 'm3e-chorus-rail';
                flatLayer.appendChild(flatRail);
                fill.appendChild(flatLayer);
                mountedWaveNodes.push(flatLayer);
            }

            if (track && !track.__m3eChorusBound) {
                track.__m3eChorusBound = true;
                syncTrackWidth(track, fill);

                let syncing = false;
                const syncChorusOnTrack = () => {
                    if (syncing) return;
                    syncing = true;
                    try {
                        syncTrackWidth(track, fill);
                        const markers = typeof track.querySelectorAll === 'function'
                            ? Array.from(track.querySelectorAll('.chorus-marker'))
                            : [];
                        const rails = [];
                        const wr = waveLayer && waveLayer.querySelector ? waveLayer.querySelector('.m3e-chorus-rail') : null;
                        const fr = flatLayer && flatLayer.querySelector ? flatLayer.querySelector('.m3e-chorus-rail') : null;
                        if (wr) rails.push(wr);
                        if (fr) rails.push(fr);

                        for (const r of rails) {
                            while (r.firstChild) r.removeChild(r.firstChild);
                        }

                        for (const mk of markers) {
                            if (mk.style && typeof mk.style.setProperty === 'function') {
                                if (!mk.dataset || !mk.dataset.m3eOrigSaved) {
                                    if (mk.dataset) {
                                        mk.dataset.m3eOrigSaved = '1';
                                        mk.dataset.m3eOrigZ = mk.style.zIndex || '10';
                                        mk.dataset.m3eOrigBg = mk.style.background || '';
                                        mk.dataset.m3eOrigShadow = mk.style.boxShadow || '';
                                    }
                                }
                                mk.style.setProperty('z-index', '2', 'important');
                                mk.style.setProperty('box-shadow', 'none', 'important');
                                mk.style.setProperty('background', 'var(--md-chorus-color, #ffd24c)', 'important');
                            }
                            const left = mk.style ? mk.style.left : '';
                            const width = mk.style ? mk.style.width : '';
                            if (!width) continue;
                            for (const r of rails) {
                                const seg = ctx.doc.createElement('span');
                                seg.className = 'm3e-chorus-seg';
                                if (seg.style) {
                                    seg.style.left = left || '0%';
                                    seg.style.width = width;
                                }
                                r.appendChild(seg);
                            }
                        }
                    } finally {
                        syncing = false;
                    }
                };

                syncChorusOnTrack();

                let mo = null;
                if (typeof MutationObserver !== 'undefined') {
                    mo = new MutationObserver(() => syncChorusOnTrack());
                    mo.observe(track, { childList: true });
                }
                let ro = null;
                if (typeof ResizeObserver !== 'undefined') {
                    ro = new ResizeObserver(() => syncTrackWidth(track, fill));
                    ro.observe(track);
                }

                chorusCleanups.push(() => {
                    try { delete track.__m3eChorusBound; delete track.__m3eLastW; } catch (_e) { /* ignore */ }
                    if (mo) { try { mo.disconnect(); } catch (_e) { /* ignore */ } }
                    if (ro) { try { ro.disconnect(); } catch (_e) { /* ignore */ } }
                    if (fill.style && typeof fill.style.removeProperty === 'function') {
                        try { fill.style.removeProperty('--m3e-track-w'); } catch (_e) { /* ignore */ }
                    }
                    const markers = typeof track.querySelectorAll === 'function'
                        ? Array.from(track.querySelectorAll('.chorus-marker'))
                        : [];
                    for (const mk of markers) {
                        if (mk.style && mk.dataset && mk.dataset.m3eOrigSaved) {
                            try {
                                mk.style.setProperty('z-index', mk.dataset.m3eOrigZ || '10', 'important');
                                if (mk.dataset.m3eOrigBg) mk.style.setProperty('background', mk.dataset.m3eOrigBg, 'important');
                                if (mk.dataset.m3eOrigShadow) mk.style.setProperty('box-shadow', mk.dataset.m3eOrigShadow, 'important');
                                delete mk.dataset.m3eOrigSaved;
                                delete mk.dataset.m3eOrigZ;
                                delete mk.dataset.m3eOrigBg;
                                delete mk.dataset.m3eOrigShadow;
                            } catch (_e) { /* ignore */ }
                        }
                    }
                });
            }
        }
    }

    ensureWavyLayers();
    if (typeof window !== 'undefined' && window.Aria) {
        window.Aria.__m3eEnsureWavy = ensureWavyLayers;
    }
    ctx.setTimeout(ensureWavyLayers, 350);
    ctx.setTimeout(ensureWavyLayers, 1200);
    ctx.onCleanup(() => {
        if (typeof window !== 'undefined' && window.Aria && window.Aria.__m3eEnsureWavy === ensureWavyLayers) {
            delete window.Aria.__m3eEnsureWavy;
        }
    });
    if (typeof window !== 'undefined') {
        ctx.on(window, 'resize', () => {
            for (const [trackId, fillId] of TRACK_PAIRS) {
                const track = ctx.doc.getElementById(trackId);
                const fill = ctx.doc.getElementById(fillId);
                if (track && fill) syncTrackWidth(track, fill);
            }
        });
    }
    ctx.onCleanup(() => {
        for (const fn of chorusCleanups) {
            try { fn(); } catch (_e) { /* ignore */ }
        }
        chorusCleanups.length = 0;
        for (const n of mountedWaveNodes) {
            try { if (n && n.parentNode) n.remove(); } catch (_e) { /* ignore */ }
        }
        mountedWaveNodes.length = 0;
    });

    /* ---------- Material 3 Expressive Ink Ripple + Connected Button Group 邻键弹性推挤 ---------- */
    if (enableRipple && ctx.doc && typeof ctx.doc.addEventListener === 'function') {
        const RIPPLE_SEL = [
            '.aria-ws-rail-item', '.source-btn', '.artist-tab', '.rank-tab',
            '.mm-btn', '.setting-btn', '.hp-action-btn', '.hp-more-btn', '.hp-back-btn',
            '.hp-chip', '.rank-chip', '.mm-chip', '.eq-preset',
            '.play-all-btn', '.rank-playall', '.pl-head-pill', '.roam-head-btn',
            '.aria-ws-ctrl-btn', '.bottom-btn', '.bottom-play-btn', '.play-button',
            '.control-button', '.icon-action-btn', '.settings-tab', '.aria-dialog-btn',
            '.ctx-item', '.aria-stage-menu-item', '.hp-card', '.mm-card', '.sm-card',
            '.roam-channel-card', '.view-mode-card', '.st-preset', '.aria-tb-nav-btn',
        ].join(',');

        const GROUP_PARENT_SEL = [
            '.source-toggle', '.artist-tabs', '.rank-tabs',
            '.aria-ws-ctrl-row', '.playback-controls', '.aria-tb-nav',
            '.top-action-buttons', '.mm-chips',
        ].join(',');

        let activePressEls = [];
        let pressResetTimer = null;
        function clearPressState() {
            if (pressResetTimer) {
                clearTimeout(pressResetTimer);
                pressResetTimer = null;
            }
            for (const el of activePressEls) {
                try {
                    el.classList.remove('m3e-pressing', 'm3e-adj-prev', 'm3e-adj-next');
                } catch (_e) { /* ignore */ }
            }
            activePressEls = [];
        }
        ctx.onCleanup(clearPressState);

        ctx.on(ctx.doc, 'pointerdown', (ev) => {
            if (ev.button !== 0) return;
            const target = ev.target && ev.target.closest ? ev.target.closest(RIPPLE_SEL) : null;
            if (!target || target.disabled) return;

            /* 1) Connected Button Group 邻键弹性推挤（附 260ms 自动复位防卡死） */
            clearPressState();
            const groupParent = target.parentElement && target.parentElement.matches && target.parentElement.matches(GROUP_PARENT_SEL)
                ? target.parentElement
                : null;
            if (groupParent && target.classList) {
                target.classList.add('m3e-pressing');
                activePressEls.push(target);
                const prev = target.previousElementSibling;
                const next = target.nextElementSibling;
                if (prev && prev.classList && prev.tagName === 'BUTTON') {
                    prev.classList.add('m3e-adj-prev');
                    activePressEls.push(prev);
                }
                if (next && next.classList && next.tagName === 'BUTTON') {
                    next.classList.add('m3e-adj-next');
                    activePressEls.push(next);
                }
                pressResetTimer = ctx.setTimeout(clearPressState, 260);
            }

            /* 2) Material 3 State Layer Ink Ripple */
            const rect = target.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;

            if (!target.dataset || !target.dataset.m3ePosChecked) {
                const cs = typeof getComputedStyle === 'function' ? getComputedStyle(target) : null;
                if (cs && cs.position === 'static') {
                    target.style.position = 'relative';
                }
                if (target.dataset) target.dataset.m3ePosChecked = '1';
            }

            let host = target.querySelector(':scope > .md3-ripple-host');
            if (!host) {
                host = ctx.doc.createElement('span');
                host.className = 'md3-ripple-host';
                host.setAttribute('data-aria-mod-el', 'md3-ripple');
                host.setAttribute('aria-hidden', 'true');
                target.appendChild(host);
            }

            const size = Math.max(rect.width, rect.height) * 2.25;
            const wave = ctx.doc.createElement('span');
            wave.className = 'md3-ripple-wave';
            wave.style.width = `${size}px`;
            wave.style.height = `${size}px`;
            wave.style.left = `${ev.clientX - rect.left - size / 2}px`;
            wave.style.top = `${ev.clientY - rect.top - size / 2}px`;
            host.appendChild(wave);

            ctx.setTimeout(() => {
                if (wave.parentNode) wave.remove();
            }, 540);
        }, { passive: true });

        ctx.on(ctx.doc, 'pointerup', clearPressState, { passive: true });
        ctx.on(ctx.doc, 'pointercancel', clearPressState, { passive: true });
        if (typeof window !== 'undefined') ctx.on(window, 'blur', clearPressState, { passive: true });
    }

    if (typeof window !== 'undefined' && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
            try { window.dispatchEvent(new Event('resize')); } catch (_e) { /* ignore */ }
        });
    }
})();
