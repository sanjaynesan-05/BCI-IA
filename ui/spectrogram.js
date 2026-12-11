import { getLUT, fitCanvas } from './colormaps.js';

export const EVENT_COLORS = { T0: 'rgba(0,0,0,0.10)', T1: '#00C2FF', T2: '#FF3B3B' };

/**
 * Render an STFT power matrix (frames x bins, dB) with cue markers.
 * @param {HTMLCanvasElement} canvas
 * @param {{power:Float32Array, times:Float32Array, freqs:Float32Array, nFrames:number, nBins:number}} spec
 * @param {{onset:number,duration:number,code:string,label:string}[]} events
 */
export function drawSpectrogram(canvas, spec, events = [], { duration } = {}) {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const padL = 46, padR = 12, padT = 22, padB = 28;
    const pw = w - padL - padR, ph = h - padT - padB;
    if (!spec || !spec.nFrames) return;

    // Robust colour range: 5th-99th percentile
    const sorted = Float32Array.from(spec.power).sort();
    const lo = sorted[Math.floor(sorted.length * 0.05)], hi = sorted[Math.floor(sorted.length * 0.99)];
    const lut = getLUT('sequential');
    const img = ctx.createImageData(spec.nFrames, spec.nBins);
    for (let f = 0; f < spec.nFrames; f++) {
        for (let k = 0; k < spec.nBins; k++) {
            const v = spec.power[f * spec.nBins + k];
            const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
            const li = Math.round(t * 255) * 3;
            const o = ((spec.nBins - 1 - k) * spec.nFrames + f) * 4;
            img.data[o] = lut[li]; img.data[o + 1] = lut[li + 1]; img.data[o + 2] = lut[li + 2]; img.data[o + 3] = 255;
        }
    }
    const off = document.createElement('canvas');
    off.width = spec.nFrames; off.height = spec.nBins;
    off.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, padL, padT, pw, ph);

    const tMax = duration || spec.times[spec.nFrames - 1];
    const fMax = spec.freqs[spec.nBins - 1];
    const xOf = t => padL + (t / tMax) * pw;

    // Cue strip
    for (const ev of events) {
        const x0 = xOf(ev.onset), x1 = xOf(ev.onset + (ev.duration || 0));
        ctx.fillStyle = EVENT_COLORS[ev.code] || '#888';
        ctx.fillRect(x0, 4, Math.max(1, x1 - x0), 12);
        if (ev.code !== 'T0') {
            ctx.strokeStyle = 'rgba(255,255,255,0.55)';
            ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(x0, padT); ctx.lineTo(x0, padT + ph); ctx.stroke();
            ctx.setLineDash([]);
        }
    }

    // Axes
    ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
    ctx.strokeRect(padL, padT, pw, ph);
    ctx.fillStyle = '#000';
    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    ctx.textAlign = 'right';
    for (let f = 0; f <= fMax; f += 10) {
        const y = padT + ph - (f / fMax) * ph;
        ctx.fillText(`${f}`, padL - 6, y + 3);
    }
    ctx.save(); ctx.translate(12, padT + ph / 2); ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center'; ctx.fillText('Hz', 0, 0); ctx.restore();
    ctx.textAlign = 'center';
    const step = tMax > 60 ? 10 : 5;
    for (let t = 0; t <= tMax; t += step) ctx.fillText(`${t}s`, xOf(t), padT + ph + 16);

    // mu / beta guides
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
    for (const f of [8, 13, 30]) {
        const y = padT + ph - (f / fMax) * ph;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
    }
}
