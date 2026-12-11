// Perceptual colormaps as anchor lists, linearly interpolated.
const ANCHORS = {
    // viridis
    sequential: ['#440154', '#482878', '#3e4a89', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
    // RdBu reversed: blue = negative (desynchronisation), red = positive (synchronisation)
    diverging: ['#053061', '#2166ac', '#4393c3', '#92c5de', '#d1e5f0', '#f7f7f7', '#fddbc7', '#f4a582', '#d6604d', '#b2182b', '#67001f'],
};

const cache = {};

function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Returns a 256-entry Uint8ClampedArray LUT (RGB triplets). */
export function getLUT(name = 'sequential') {
    if (cache[name]) return cache[name];
    const stops = (ANCHORS[name] || ANCHORS.sequential).map(hexToRgb);
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
        const t = (i / 255) * (stops.length - 1);
        const k = Math.min(Math.floor(t), stops.length - 2);
        const f = t - k;
        for (let c = 0; c < 3; c++) lut[i * 3 + c] = stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f;
    }
    cache[name] = lut;
    return lut;
}

export function colorAt(name, t) {
    const lut = getLUT(name);
    const i = Math.max(0, Math.min(255, Math.round(t * 255)));
    return `rgb(${lut[i * 3]},${lut[i * 3 + 1]},${lut[i * 3 + 2]})`;
}

/** Size a canvas to its CSS box at device pixel ratio; returns {ctx, w, h} in CSS pixels. */
export function fitCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(50, Math.round(rect.width)), h = Math.max(50, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h, dpr };
}
