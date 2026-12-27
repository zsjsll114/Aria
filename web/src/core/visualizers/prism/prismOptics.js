// Parallel glass slab in air. Thickness and lateral displacement share units.
export function slabDisplacement(incidence, thickness) {
    const angle = Math.min(1.15, Math.max(-1.15, incidence));
    const inside = Math.asin(Math.sin(angle) / 1.52);
    return thickness * Math.sin(angle - inside) / Math.cos(inside);
}

// Fraunhofer single-slit intensity. x is measured in green first-zero radii.
export function slitIntensity(x, wavelength) {
    const phase = Math.PI * x * 540 / wavelength;
    return Math.abs(phase) < 1e-6 ? 1 : (Math.sin(phase) / phase) ** 2;
}

// Pick once per shot so the highlight does not hop between edges as they move.
export function pickDiffractionEdge(segments, aspect) {
    let best = 0, edge = null;
    for (const seg of segments) {
        const dx = seg.x2 - seg.x1, dy = seg.y2 - seg.y1;
        const x = (seg.x1 + dx * 0.32) / aspect;
        const y = seg.y1 + dy * 0.32;
        if (x < 0.05 || x > 0.95 || y < 0.08 || y > 0.92) continue;
        const score = (dx * dx + dy * dy) * ((x - 0.5) ** 2 + (y - 0.5) ** 2);
        if (score > best) {
            best = score;
            edge = seg;
        }
    }
    return edge;
}

// Small, fixed-cost lookup texture. No readback of the stage or per-frame blur.
export function createDiffractionSprite() {
    const canvas = document.createElement('canvas');
    canvas.width = 257;
    canvas.height = 33;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    for (let x = 0; x < canvas.width; x++) {
        const r = (x - 128) / 16;
        const rgb = [650, 540, 455].map(w => Math.pow(slitIntensity(r, w), 0.52));
        const peak = Math.max(...rgb);
        for (let y = 0; y < canvas.height; y++) {
            const i = 4 * (y * canvas.width + x);
            const d = (y - 16) / 16;
            const envelope = Math.exp(-d * d * 7) * (1 - (r / 8) ** 2);
            for (let c = 0; c < 3; c++) pixels.data[i + c] = 255 * rgb[c] / Math.max(peak, 1e-6);
            pixels.data[i + 3] = 255 * peak * envelope;
        }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
}
