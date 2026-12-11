import { electrodePosition } from '../core/montage.js';
import { getLUT, fitCanvas } from './colormaps.js';

const HEAD_R = 1.28; // covers T9/T10/Iz (radius 1.25)

/**
 * Draw a scalp topography with inverse-distance-weighted interpolation.
 * @param {HTMLCanvasElement} canvas
 * @param {{values:number[], channelNames:string[], cmap?:'sequential'|'diverging', vmin?:number, vmax?:number,
 *          title?:string, unit?:string, showLabels?:boolean, highlight?:string[]}} o
 */
export function drawTopomap(canvas, o) {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const cmap = o.cmap || 'sequential';
    const pts = [];
    o.channelNames.forEach((name, i) => {
        const p = electrodePosition(name);
        const v = o.values[i];
        if (p && Number.isFinite(v)) pts.push({ x: p.x, y: p.y, v, name });
    });
    if (!pts.length) {
        ctx.fillStyle = '#000';
        ctx.font = "bold 13px 'JetBrains Mono', monospace";
        ctx.textAlign = 'center';
        ctx.fillText('NO 10-10 CHANNELS', w / 2, h / 2);
        return;
    }

    let vmin = o.vmin, vmax = o.vmax;
    if (vmin === undefined || vmax === undefined) {
        const vals = pts.map(p => p.v);
        if (cmap === 'diverging') {
            const a = Math.max(...vals.map(Math.abs)) || 1;
            vmin = -a; vmax = a;
        } else {
            vmin = Math.min(...vals); vmax = Math.max(...vals);
            if (vmax === vmin) vmax = vmin + 1;
        }
    }

    const titleH = o.title ? 22 : 0;
    const barH = 34;
    const size = Math.max(40, Math.min(w - 16, h - titleH - barH - 8));
    const cx = w / 2, cy = titleH + 6 + size / 2;
    const scale = (size / 2) * 0.86 / HEAD_R;

    if (o.title) {
        ctx.fillStyle = '#000';
        ctx.font = "900 14px 'Space Grotesk', sans-serif";
        ctx.textAlign = 'center';
        ctx.fillText(o.title, cx, 16);
    }

    // Interpolate on an offscreen grid
    const N = 96;
    const img = ctx.createImageData(N, N);
    const lut = getLUT(cmap);
    for (let gy = 0; gy < N; gy++) {
        for (let gx = 0; gx < N; gx++) {
            const x = ((gx + 0.5) / N * 2 - 1) * HEAD_R;
            const y = -((gy + 0.5) / N * 2 - 1) * HEAD_R;
            const off = (gy * N + gx) * 4;
            if (x * x + y * y > HEAD_R * HEAD_R) { img.data[off + 3] = 0; continue; }
            let num = 0, den = 0, exact = null;
            for (const p of pts) {
                const d2 = (x - p.x) ** 2 + (y - p.y) ** 2;
                if (d2 < 1e-6) { exact = p.v; break; }
                const wgt = 1 / (d2 * d2); // power-4 IDW: sharper than 2, smoother than nearest
                num += wgt * p.v; den += wgt;
            }
            const v = exact !== null ? exact : num / den;
            const t = Math.max(0, Math.min(1, (v - vmin) / (vmax - vmin)));
            const li = Math.round(t * 255) * 3;
            img.data[off] = lut[li]; img.data[off + 1] = lut[li + 1]; img.data[off + 2] = lut[li + 2]; img.data[off + 3] = 255;
        }
    }
    const off = document.createElement('canvas');
    off.width = N; off.height = N;
    off.getContext('2d').putImageData(img, 0, 0);
    const R = HEAD_R * scale;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(off, cx - R, cy - R, 2 * R, 2 * R);
    ctx.restore();

    // Head, nose, ears
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.12, cy - R * 0.99);
    ctx.lineTo(cx, cy - R * 1.12);
    ctx.lineTo(cx + R * 0.12, cy - R * 0.99);
    ctx.stroke();
    for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + s * R * 1.03, cy, R * 0.05, R * 0.16, 0, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Electrodes
    const hl = new Set(o.highlight || []);
    for (const p of pts) {
        const px = cx + p.x * scale, py = cy - p.y * scale;
        ctx.beginPath();
        ctx.arc(px, py, hl.has(p.name) ? 4 : 2, 0, Math.PI * 2);
        ctx.fillStyle = hl.has(p.name) ? '#FFD600' : '#000';
        ctx.fill();
        if (hl.has(p.name)) { ctx.lineWidth = 1.5; ctx.strokeStyle = '#000'; ctx.stroke(); }
        if (o.showLabels || hl.has(p.name)) {
            ctx.fillStyle = '#000';
            ctx.font = "bold 9px 'JetBrains Mono', monospace";
            ctx.textAlign = 'center';
            ctx.fillText(p.name, px, py - 6);
        }
    }

    // Colour bar
    const bw = Math.min(size, 220), bx = cx - bw / 2, by = cy + size / 2 + 6;
    for (let i = 0; i < bw; i++) {
        const li = Math.round((i / (bw - 1)) * 255) * 3;
        ctx.fillStyle = `rgb(${lut[li]},${lut[li + 1]},${lut[li + 2]})`;
        ctx.fillRect(bx + i, by, 1, 10);
    }
    ctx.lineWidth = 2; ctx.strokeStyle = '#000';
    ctx.strokeRect(bx, by, bw, 10);
    ctx.fillStyle = '#000';
    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    const fmt = v => Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : v.toPrecision(2);
    ctx.textAlign = 'left'; ctx.fillText(fmt(vmin), bx, by + 22);
    ctx.textAlign = 'right'; ctx.fillText(fmt(vmax), bx + bw, by + 22);
    if (o.unit) { ctx.textAlign = 'center'; ctx.fillText(o.unit, cx, by + 22); }
}
