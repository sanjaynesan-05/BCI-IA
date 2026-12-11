/**
 * EDF / EDF+ reader with annotation (TAL) support.
 * Works in the main thread, in workers and in Node (pure ArrayBuffer input).
 */

// PhysioNet EEG Motor Movement/Imagery protocol (Schalk et al., BCI2000).
// T0 is always rest. T1/T2 meaning depends on the run number.
export const RUN_PROTOCOL = {
    1:  { task: 'baseline-open',   label: 'Baseline · eyes open',            kind: 'baseline', T1: null, T2: null },
    2:  { task: 'baseline-closed', label: 'Baseline · eyes closed',          kind: 'baseline', T1: null, T2: null },
    3:  { task: 'lr-real',  label: 'Task 1 · open/close fist (real)',        kind: 'real',     T1: 'Left fist',  T2: 'Right fist' },
    4:  { task: 'lr-imag',  label: 'Task 2 · imagine fist',                  kind: 'imagery',  T1: 'Left fist',  T2: 'Right fist' },
    5:  { task: 'ff-real',  label: 'Task 3 · both fists / both feet (real)', kind: 'real',     T1: 'Both fists', T2: 'Both feet' },
    6:  { task: 'ff-imag',  label: 'Task 4 · imagine both fists / feet',     kind: 'imagery',  T1: 'Both fists', T2: 'Both feet' },
};
[7, 11].forEach(r => RUN_PROTOCOL[r] = RUN_PROTOCOL[3]);
[8, 12].forEach(r => RUN_PROTOCOL[r] = RUN_PROTOCOL[4]);
[9, 13].forEach(r => RUN_PROTOCOL[r] = RUN_PROTOCOL[5]);
[10, 14].forEach(r => RUN_PROTOCOL[r] = RUN_PROTOCOL[6]);

export const TASK_GROUPS = {
    'lr-imag': { label: 'Imagined left vs right fist', runs: [4, 8, 12] },
    'lr-real': { label: 'Executed left vs right fist', runs: [3, 7, 11] },
    'ff-imag': { label: 'Imagined fists vs feet',      runs: [6, 10, 14] },
    'ff-real': { label: 'Executed fists vs feet',      runs: [5, 9, 13] },
};

/** "S001R04.edf" -> { subject: 1, run: 4, ...protocol } (null if the name does not match). */
export function parseRunInfo(fileName) {
    const m = /S(\d{3})R(\d{2})\.edf$/i.exec(fileName || '');
    if (!m) return null;
    const subject = parseInt(m[1], 10);
    const run = parseInt(m[2], 10);
    const proto = RUN_PROTOCOL[run] || { task: 'unknown', label: `Run ${run}`, kind: 'unknown', T1: null, T2: null };
    return { subject, run, key: `S${m[1]}R${m[2]}`, ...proto };
}

/** "Fc5." -> "FC5", "Cpz." -> "CPz", "Fp1." -> "Fp1" (standard 10-10 casing). */
export function cleanLabel(raw) {
    let s = String(raw).replace(/^EEG\s+/i, '').replace(/[.\s-]+$/g, '').replace(/\./g, '').trim();
    const m = /^([A-Za-z]+)(\d*|z|Z)$/.exec(s);
    if (!m) return s;
    let letters = m[1], suffix = m[2];
    if (/z$/i.test(letters) && !suffix) { suffix = 'z'; letters = letters.slice(0, -1); }
    letters = /^fp$/i.test(letters) ? 'Fp' : letters.toUpperCase();
    return letters + (suffix.toLowerCase() === 'z' ? 'z' : suffix);
}

function readAscii(bytes, start, len) {
    let s = '';
    for (let i = start; i < start + len; i++) s += String.fromCharCode(bytes[i]);
    return s.trim();
}

/** Parse Time-stamped Annotation Lists from the raw bytes of an "EDF Annotations" signal. */
function parseTAL(bytes) {
    const events = [];
    let text = '';
    for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    // Each TAL ends with \x14\x00. Fields: onset[\x15duration]\x14 annotation \x14 ...
    for (const tal of text.split('\x00')) {
        if (!tal) continue;
        const parts = tal.split('\x14');
        const [onsetStr, durStr] = parts[0].split('\x15');
        const onset = parseFloat(onsetStr);
        if (!Number.isFinite(onset)) continue;
        const duration = durStr ? parseFloat(durStr) : 0;
        for (const label of parts.slice(1)) {
            if (label) events.push({ onset, duration: Number.isFinite(duration) ? duration : 0, code: label.trim() });
        }
    }
    return events.sort((a, b) => a.onset - b.onset);
}

/**
 * @param {ArrayBuffer} arrayBuffer
 * @param {string} [fileName] used to attach run/task metadata
 * @returns {{channelNames:string[], rawLabels:string[], dataset:Float32Array[], sampleRate:number,
 *            events:{onset:number,duration:number,code:string,label:string}[], duration:number,
 *            info:object|null, startDate:string}}
 */
export function parseEDF(arrayBuffer, fileName = '') {
    if (!(arrayBuffer instanceof ArrayBuffer)) throw new Error('Invalid EDF buffer');
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length < 256) throw new Error('File too small to be EDF');
    const dv = new DataView(arrayBuffer);

    const headerBytes = parseInt(readAscii(bytes, 184, 8), 10);
    const numRecordsRaw = parseInt(readAscii(bytes, 236, 8), 10);
    const recordDuration = parseFloat(readAscii(bytes, 244, 8)) || 1;
    const ns = parseInt(readAscii(bytes, 252, 4), 10);
    if (!Number.isFinite(ns) || ns <= 0) throw new Error('EDF header: invalid signal count');
    const startDate = `${readAscii(bytes, 168, 8)} ${readAscii(bytes, 176, 8)}`;

    let off = 256;
    const field = (width, parse) => {
        const out = Array.from({ length: ns }, (_, i) => parse(readAscii(bytes, off + i * width, width)));
        off += ns * width;
        return out;
    };
    const labels = field(16, s => s);
    field(80, s => s);                       // transducer
    field(8, s => s);                        // physical dimension
    const physMin = field(8, s => parseFloat(s));
    const physMax = field(8, s => parseFloat(s));
    const digMin = field(8, s => parseFloat(s));
    const digMax = field(8, s => parseFloat(s));
    field(80, s => s);                       // prefiltering
    const spr = field(8, s => parseInt(s, 10) || 0);

    const dataOffset = Number.isFinite(headerBytes) && headerBytes > 0 ? headerBytes : 256 + ns * 256;
    const samplesPerRecord = spr.reduce((a, b) => a + b, 0);
    const bytesPerRecord = samplesPerRecord * 2;
    const maxRecords = Math.floor((bytes.length - dataOffset) / bytesPerRecord);
    const numRecords = Number.isFinite(numRecordsRaw) && numRecordsRaw > 0 ? Math.min(numRecordsRaw, maxRecords) : maxRecords;

    const isAnn = labels.map(l => /annotation/i.test(l));
    const signals = [];
    const annChunks = [];
    for (let i = 0; i < ns; i++) {
        if (isAnn[i]) continue;
        const dRange = digMax[i] - digMin[i];
        const gain = dRange !== 0 ? (physMax[i] - physMin[i]) / dRange : 1;
        const bias = dRange !== 0 ? physMin[i] - digMin[i] * gain : 0;
        signals.push({ idx: i, data: new Float32Array(numRecords * spr[i]), gain, bias });
    }
    const sigByIdx = new Map(signals.map(s => [s.idx, s]));

    let ptr = dataOffset;
    for (let r = 0; r < numRecords; r++) {
        for (let i = 0; i < ns; i++) {
            const n = spr[i];
            if (isAnn[i]) {
                annChunks.push(bytes.subarray(ptr, ptr + n * 2));
                ptr += n * 2;
                continue;
            }
            const s = sigByIdx.get(i);
            const base = r * n;
            for (let k = 0; k < n; k++, ptr += 2) {
                s.data[base + k] = dv.getInt16(ptr, true) * s.gain + s.bias;
            }
        }
    }

    let events = [];
    if (annChunks.length) {
        const total = annChunks.reduce((a, c) => a + c.length, 0);
        const all = new Uint8Array(total);
        let p = 0;
        for (const c of annChunks) { all.set(c, p); p += c.length; }
        // Drop the per-record time-keeping TALs (empty annotation text).
        events = parseTAL(all);
    }

    const info = parseRunInfo(fileName);
    events = events.map(e => ({
        ...e,
        label: e.code === 'T0' ? 'Rest' : (info && info[e.code]) || e.code,
    }));

    const first = signals[0];
    const sampleRate = first ? Math.round(spr[first.idx] / recordDuration) : 256;

    return {
        channelNames: signals.map(s => cleanLabel(labels[s.idx])),
        rawLabels: signals.map(s => labels[s.idx]),
        dataset: signals.map(s => s.data),
        sampleRate,
        events,
        duration: numRecords * recordDuration,
        info,
        startDate,
    };
}
