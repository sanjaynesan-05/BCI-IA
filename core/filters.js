/**
 * IIR filtering: Butterworth sections designed via the bilinear transform
 * (RBJ cookbook form), cascaded and applied forward-backward (zero phase).
 */

// Q values of the 2nd-order sections of a 4th-order Butterworth prototype.
const BUTTER4_Q = [0.5411961, 1.3065630];

function biquad(type, fc, fs, Q) {
    const w0 = 2 * Math.PI * Math.min(fc, fs * 0.499) / fs;
    const cos = Math.cos(w0), alpha = Math.sin(w0) / (2 * Q);
    let b0, b1, b2;
    if (type === 'lowpass')       { b0 = (1 - cos) / 2; b1 = 1 - cos;  b2 = (1 - cos) / 2; }
    else if (type === 'highpass') { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; }
    else if (type === 'notch')    { b0 = 1; b1 = -2 * cos; b2 = 1; }
    else throw new Error(`Unknown biquad type ${type}`);
    const a0 = 1 + alpha;
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

function runSection(x, s) {
    const y = new Float64Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    // Initialise state to the steady-state response of the first sample to limit start-up ringing.
    const dcGain = (s.b0 + s.b1 + s.b2) / (1 + s.a1 + s.a2);
    x1 = x2 = x[0];
    y1 = y2 = x[0] * dcGain;
    for (let i = 0; i < x.length; i++) {
        const x0 = x[i];
        const y0 = s.b0 * x0 + s.b1 * x1 + s.b2 * x2 - s.a1 * y1 - s.a2 * y2;
        y[i] = y0;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    }
    return y;
}

function cascade(x, sections) {
    let y = x;
    for (const s of sections) y = runSection(y, s);
    return y;
}

export class Filters {
    static designBandpass(fs, lowCut, highCut) {
        const sections = [];
        if (lowCut > 0) BUTTER4_Q.forEach(q => sections.push(biquad('highpass', lowCut, fs, q)));
        if (highCut < fs / 2) BUTTER4_Q.forEach(q => sections.push(biquad('lowpass', highCut, fs, q)));
        return sections;
    }

    /** Zero-phase application of a section cascade with odd reflection padding at both ends. */
    static filtfilt(signal, sections, fs) {
        const n = signal.length;
        if (n < 4 || sections.length === 0) return new Float32Array(signal);
        const pad = Math.min(n - 1, Math.round(fs * 1.5));
        const ext = new Float64Array(n + 2 * pad);
        const first = signal[0], last = signal[n - 1];
        for (let i = 0; i < pad; i++) ext[i] = 2 * first - signal[pad - i];
        for (let i = 0; i < n; i++) ext[pad + i] = signal[i];
        for (let i = 0; i < pad; i++) ext[pad + n + i] = 2 * last - signal[n - 2 - i];

        let y = cascade(ext, sections);
        y.reverse();
        y = cascade(y, sections);
        y.reverse();
        return Float32Array.from(y.subarray(pad, pad + n));
    }

    /** 4th-order Butterworth bandpass, zero phase (effective 8th-order magnitude response). */
    static butterworthBandpass(signal, sampleRate, lowCut = 1, highCut = 40) {
        return this.filtfilt(signal, this.designBandpass(sampleRate, lowCut, highCut), sampleRate);
    }

    /** Zero-phase notch for mains interference (60 Hz in the PhysioNet recordings). */
    static notch(signal, sampleRate, freq = 60, Q = 30) {
        if (freq >= sampleRate / 2) return new Float32Array(signal);
        return this.filtfilt(signal, [biquad('notch', freq, sampleRate, Q)], sampleRate);
    }
}
