/* ============================================================
 * weaveWorker.js — 「织锦 · Weave」后台织造 Worker
 *
 * 将 `knitScene` 与 `knitLine` 的离屏像素织造运算（~20–30ms/句）
 * 移至独立 Worker 线程执行，主线程收到已烘焙好的 ImageBitmap 后
 * 仅做零拷贝挂载，像素输出与主线程 100% 一致。
 * ============================================================ */
import { knitLine } from './weaveLoom.js';
import { knitScene } from './weaveScene.js';

function ensureDomShim() {
    if (typeof globalThis.document === 'undefined') {
        /* eslint-disable-next-line no-restricted-syntax -- 独立 Worker 线程内为 knitScene/knitLine 注入 OffscreenCanvas document 垫片 */
        globalThis.document = {
            createElement(tag) {
                if (tag === 'canvas' && typeof OffscreenCanvas !== 'undefined') {
                    return new OffscreenCanvas(2, 2);
                }
                return { style: {} };
            },
            fonts: globalThis.fonts || null,
        };
    }
}

function toBitmap(cv) {
    if (!cv) return null;
    if (typeof cv.transferToImageBitmap === 'function') return cv.transferToImageBitmap();
    return null;
}

self.onmessage = (ev) => {
    const msg = ev.data || {};
    if (msg.type !== 'build') return;
    ensureDomShim();
    const { reqId, index, w, h, chart, colors, hasScene, rowsSpec, fontSpacing, px } = msg;
    try {
        const transfer = [];
        let sceneOut = null;
        if (hasScene && chart) {
            const sc = knitScene(w, h, chart, colors);
            if (sc) {
                const scBmp = toBitmap(sc.canvas);
                const glBmp = toBitmap(sc.glint);
                if (scBmp) transfer.push(scBmp);
                if (glBmp) transfer.push(glBmp);
                sceneOut = {
                    abstract: sc.abstract,
                    height: sc.height,
                    pitch: sc.pitch,
                    sparks: sc.sparks,
                    canvas: scBmp,
                    glint: glBmp,
                };
            }
        }
        const rowsOut = [];
        for (let i = 0; i < rowsSpec.length; i++) {
            const rs = rowsSpec[i];
            const knit = knitLine(rs.font, rs.label, rs.rtl, rs.advance, px, rs.pairColors, fontSpacing, rs.emotionSpans);
            const stBmps = knit.stitches.map((c) => {
                const b = toBitmap(c);
                if (b) transfer.push(b);
                return b;
            });
            if (knit.loops && knit.loops.buffer) transfer.push(knit.loops.buffer);
            rowsOut.push({
                stitches: stBmps,
                loops: knit.loops,
                cols: knit.cols,
                rows: knit.rows,
                pitch: knit.pitch,
            });
        }
        self.postMessage({ type: 'built', reqId, index, scene: sceneOut, rows: rowsOut }, transfer);
    } catch (err) {
        self.postMessage({ type: 'error', reqId, index, err: String(err && err.message || err) });
    }
};
