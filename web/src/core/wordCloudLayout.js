/**
 * Build a wall of type, retaining the playback index for each block. Shuffle
 * short passages independently so long tracks don't require multi-screen jumps.
 * @param {Array<{w:number,h:number,hero?:boolean,key?:string}>} dims
 * @param {number} padding
 * @param {number} unit Pixels per rem
 * @param {boolean} [narrow]
 */
export function arrangeWordCloud(dims, padding, unit, narrow = false) {
    const cols = Math.min(dims.length || 1, dims.length < 12 ? 2 : narrow ? 3 : 4);
    const gap = Math.max(2, padding * .25);
    const gutter = Math.max(unit * .65, padding * .7);
    const measure = unit * 16;
    const width = (measure + gutter) * cols - gutter;
    const skyline = Array(cols).fill(0);
    const order = dims.map(({key}, i) => {
        let hash = Math.imul(i + 1, 2654435761);
        for (const ch of key || '') hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
        return {i, rank: Math.floor(i / 14) + (hash >>> 0) / 4294967296};
    }).sort((a, b) => a.rank - b.rank);
    /** @type {Array<{cx:number,cy:number,scale:number}>} */
    const points = new Array(dims.length);
    for (const {i} of order) {
        const line = dims[i];
        if (!line) continue;
        const span = line.hero && cols > 1 ? 2 : 1;
        const available = span * measure + (span - 1) * gutter;
        // Scale a short title up to fill the gap without stretching its glyphs.
        const scale = Math.min(line.hero ? 1.52 : 1.24, available / Math.max(1, line.w));
        const w = line.w * scale, h = line.h * scale;
        let top = Infinity, col = 0;
        for (let j = 0; j <= cols - span; j++) {
            const level = Math.max(skyline[j], skyline[j + span - 1]);
            if (level < top) { top = level; col = j; }
        }
        const left = col * (measure + gutter);
        points[i] = {cx: left + w / 2, cy: top + h / 2, scale};
        skyline.fill(top + h + gap, col, col + span);
    }
    const height = Math.max(0, ...skyline) - (dims.length ? gap : 0);
    for (const p of points) p.cy -= height / 2;
    return { points, width, height };
}

/** @param {number} i @param {number} count @param {string} text */
export function isCloudHeadline(i, count, text) {
    const length = text.replace(/[ -~]{2}/g, 'x').length;
    return count < 4 || length > 13 || (i % 5 === 1 && length >= 4);
}

/** Use the same lens in the workshop and the player.
 * @param {number} width @param {number} height
 * @param {{w:number,h:number}} box @param {number} glyphHeight
 * @param {number} [zoom]
 */
export function cloudLens(width, height, box, glyphHeight, zoom = 1) {
    const target = Math.min(width, height) * .094;
    return Math.min(2.55, Math.max(.74, target * zoom / Math.max(1, glyphHeight)),
        width * .72 / Math.max(1, box.w), height * .38 / Math.max(1, box.h));
}

/**
 * Keep the lens on the text at the outer edges. Clamp the shift so the
 * active line never enters the toolbar or fades under the edge mask.
 * @param {number} aim Desired world coordinate
 * @param {number} center Center of the printed area
 * @param {number} extent Printed area size along this axis
 * @param {number} viewport Visible world units along this axis
 * @param {number} focus Block center
 * @param {number} size Block size
 * @param {boolean} vertical
 */
export function frameCloudAxis(aim, center, extent, viewport, focus, size, vertical) {
    const limit = Math.max(0, extent / 2 - viewport * (vertical ? .28 : .37));
    const framed = Math.max(center - limit, Math.min(center + limit, aim));
    const safe = Math.max(0, viewport * (vertical ? .175 : .365) - size / 2);
    return Math.max(focus - safe, Math.min(focus + safe, framed));
}
