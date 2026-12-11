/**
 * Motor-imagery BCI engine: epoching, ERD/ERS, Common Spatial Patterns,
 * shrinkage LDA and leakage-free cross-validation.
 */
import { Filters } from './filters.js';
import { covariance, eigSym, matMul, shrink, solveSPD, transpose } from './linalg.js';
import { chanceLevel, binomialTail, itrBitsPerMin, mean, std } from './stats.js';

// Sensorimotor strip: FC, C and CP rows (21 electrodes).
export const MOTOR_CHANNELS = [
    'FC5', 'FC3', 'FC1', 'FCz', 'FC2', 'FC4', 'FC6',
    'C5', 'C3', 'C1', 'Cz', 'C2', 'C4', 'C6',
    'CP5', 'CP3', 'CP1', 'CPz', 'CP2', 'CP4', 'CP6',
];

function mulberry32(seed) {
    return function () {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffle(arr, rand) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function resolveChannels(run, names) {
    if (!names) return run.channelNames.map((_, i) => i);
    const idx = names.map(n => run.channelNames.indexOf(n));
    if (idx.some(i => i < 0)) {
        const missing = names.filter((_, k) => idx[k] < 0);
        throw new Error(`Run is missing channels: ${missing.join(', ')}`);
    }
    return idx;
}

function applyCAR(channels) {
    const T = channels[0].length, n = channels.length;
    const out = channels.map(c => new Float32Array(c));
    for (let t = 0; t < T; t++) {
        let m = 0;
        for (let c = 0; c < n; c++) m += channels[c][t];
        m /= n;
        for (let c = 0; c < n; c++) out[c][t] -= m;
    }
    return out;
}

/**
 * Cut band-passed epochs around T1/T2 cues from one or more runs.
 * @param runs [{dataset, channelNames, sampleRate, events}]
 */
export function extractEpochs(runs, { channels = MOTOR_CHANNELS, band = [8, 30], tmin = 0.5, tmax = 2.5, codes = ['T1', 'T2'], car = false } = {}) {
    const X = [], y = [];
    let fs = null, chNames = null;
    for (const run of runs) {
        const idx = resolveChannels(run, channels);
        fs = run.sampleRate;
        chNames = idx.map(i => run.channelNames[i]);
        const sections = Filters.designBandpass(fs, band[0], band[1]);
        let sig = idx.map(i => run.dataset[i]);
        if (car) sig = applyCAR(sig);
        const filtered = sig.map(s => Filters.filtfilt(s, sections, fs));
        const len = Math.round((tmax - tmin) * fs);
        for (const ev of run.events) {
            const cls = codes.indexOf(ev.code);
            if (cls < 0) continue;
            const start = Math.round((ev.onset + tmin) * fs);
            if (start < 0 || start + len > filtered[0].length) continue;
            X.push(filtered.map(ch => ch.subarray(start, start + len)));
            y.push(cls);
        }
    }
    return { X, y, sampleRate: fs, channelNames: chNames };
}

/** CSP via whitening + eigen-decomposition. Returns 2m spatial filters (rows). */
export function trainCSP(covs, y, m = 3, gamma = 0.05) {
    const n = Math.round(Math.sqrt(covs[0].length));
    const avg = [new Float64Array(n * n), new Float64Array(n * n)];
    const cnt = [0, 0];
    covs.forEach((C, i) => {
        const a = avg[y[i]];
        for (let k = 0; k < a.length; k++) a[k] += C[k];
        cnt[y[i]]++;
    });
    const C1 = shrink(avg[0].map(v => v / Math.max(cnt[0], 1)), n, gamma);
    const C2 = shrink(avg[1].map(v => v / Math.max(cnt[1], 1)), n, gamma);
    const Cc = C1.map((v, i) => v + C2[i]);

    const { values: lam, vectors: U } = eigSym(Cc, n);
    // Whitening P = Lambda^-1/2 U^T
    const P = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
        const s = 1 / Math.sqrt(Math.max(lam[i], 1e-12));
        for (let k = 0; k < n; k++) P[i * n + k] = s * U[k * n + i];
    }
    const S1 = matMul(matMul(P, C1, n, n, n), transpose(P, n, n), n, n, n);
    const { values: d, vectors: B } = eigSym(S1, n);
    const Wfull = matMul(transpose(B, n, n), P, n, n, n); // rows are filters, sorted by class-1 variance ratio desc

    const pick = [];
    for (let i = 0; i < m; i++) pick.push(i);
    for (let i = n - m; i < n; i++) pick.push(i);
    const W = pick.map(r => Wfull.subarray(r * n, (r + 1) * n).slice());
    const eigvals = pick.map(r => d[r]);
    // Forward-model patterns (Haufe et al.): a = Cc w
    const patterns = W.map(w => {
        const a = new Float64Array(n);
        for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += Cc[i * n + j] * w[j]; a[i] = s; }
        return a;
    });
    return { W, patterns, eigvals, n };
}

/** Normalised log-variance of each CSP component. */
export function cspFeatures(C, W) {
    const n = W[0].length;
    const v = W.map(w => {
        let s = 0;
        for (let i = 0; i < n; i++) {
            let r = 0;
            for (let j = 0; j < n; j++) r += C[i * n + j] * w[j];
            s += w[i] * r;
        }
        return Math.max(s, 1e-20);
    });
    const tot = v.reduce((a, b) => a + b, 0);
    return v.map(x => Math.log(x / tot));
}

export function trainLDA(F, y, gamma = 0.1) {
    const d = F[0].length;
    const mu = [new Float64Array(d), new Float64Array(d)];
    const cnt = [0, 0];
    F.forEach((f, i) => { f.forEach((v, k) => mu[y[i]][k] += v); cnt[y[i]]++; });
    mu.forEach((m, c) => m.forEach((_, k) => m[k] /= Math.max(cnt[c], 1)));
    const S = new Float64Array(d * d);
    F.forEach((f, i) => {
        const m = mu[y[i]];
        for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) S[a * d + b] += (f[a] - m[a]) * (f[b] - m[b]);
    });
    const denom = Math.max(F.length - 2, 1);
    for (let k = 0; k < S.length; k++) S[k] /= denom;
    const Sr = shrink(S, d, gamma);
    const diff = mu[1].map((v, k) => v - mu[0][k]);
    const w = solveSPD(Sr, diff, d);
    let b = 0;
    for (let k = 0; k < d; k++) b -= w[k] * (mu[0][k] + mu[1][k]) / 2;
    return { w, b };
}

export function ldaScore(model, f) {
    let s = model.b;
    for (let k = 0; k < f.length; k++) s += model.w[k] * f[k];
    return s; // > 0 => class 1
}

/** Repeated stratified k-fold CV. CSP is refit inside every fold (no leakage). */
export function crossValidate(covs, y, { folds = 5, repeats = 10, m = 3, seed = 42 } = {}) {
    const rand = mulberry32(seed);
    const idx0 = y.map((c, i) => c === 0 ? i : -1).filter(i => i >= 0);
    const idx1 = y.map((c, i) => c === 1 ? i : -1).filter(i => i >= 0);
    const k = Math.max(2, Math.min(folds, idx0.length, idx1.length));
    const accs = [];
    const confusion = [[0, 0], [0, 0]];
    const scoreSum = new Float64Array(y.length);
    const scoreCnt = new Uint16Array(y.length);
    for (let r = 0; r < repeats; r++) {
        const s0 = shuffle(idx0, rand), s1 = shuffle(idx1, rand);
        for (let f = 0; f < k; f++) {
            const test = [...s0.filter((_, i) => i % k === f), ...s1.filter((_, i) => i % k === f)];
            const testSet = new Set(test);
            const train = y.map((_, i) => i).filter(i => !testSet.has(i));
            const csp = trainCSP(train.map(i => covs[i]), train.map(i => y[i]), m);
            const Ftr = train.map(i => cspFeatures(covs[i], csp.W));
            const lda = trainLDA(Ftr, train.map(i => y[i]));
            let correct = 0;
            for (const i of test) {
                const s = ldaScore(lda, cspFeatures(covs[i], csp.W));
                const pred = s > 0 ? 1 : 0;
                if (pred === y[i]) correct++;
                confusion[y[i]][pred]++;
                scoreSum[i] += s; scoreCnt[i]++;
            }
            accs.push(correct / test.length);
        }
    }
    const scores = Array.from(scoreSum, (s, i) => s / Math.max(scoreCnt[i], 1));
    return { accuracy: mean(accs), sd: std(accs), foldAccs: accs, confusion, folds: k, repeats, scores };
}

/** Full decoding report for a set of runs of the same task family. */
export function decodeRuns(runs, opts = {}) {
    const { channels = MOTOR_CHANNELS, band = [8, 30], tmin = 0.5, tmax = 2.5, m = 3, folds = 5, repeats = 10, car = false } = opts;
    const ep = extractEpochs(runs, { channels, band, tmin, tmax, car });
    const n0 = ep.y.filter(c => c === 0).length, n1 = ep.y.length - n0;
    if (n0 < 3 || n1 < 3) throw new Error(`Not enough trials (class A: ${n0}, class B: ${n1}).`);
    const covs = ep.X.map(trial => covariance(trial, true));
    const cv = crossValidate(covs, ep.y, { folds, repeats, m });
    const full = trainCSP(covs, ep.y, m);
    const features = covs.map(C => cspFeatures(C, full.W));
    const nTrials = ep.y.length;
    const chance = chanceLevel(nTrials, 2, 0.05);
    const pValue = binomialTail(Math.round(cv.accuracy * nTrials), nTrials, 0.5);
    return {
        accuracy: cv.accuracy, sd: cv.sd, foldAccs: cv.foldAccs, confusion: cv.confusion,
        folds: cv.folds, repeats: cv.repeats, scores: cv.scores,
        chance, pValue, significant: cv.accuracy > chance,
        itr: itrBitsPerMin(cv.accuracy, 2, 4.1 + 4.2),
        nTrials, nPerClass: [n0, n1], y: ep.y,
        features, patterns: full.patterns.map(p => Array.from(p)), eigvals: full.eigvals,
        channelNames: ep.channelNames, sampleRate: ep.sampleRate,
        config: { band, tmin, tmax, m, car, nChannels: ep.channelNames.length },
    };
}

function movingAverage(x, w) {
    if (w <= 1) return x;
    const out = new Float32Array(x.length);
    const h = Math.floor(w / 2);
    let s = 0;
    const pre = new Float64Array(x.length + 1);
    for (let i = 0; i < x.length; i++) pre[i + 1] = pre[i] + x[i];
    for (let i = 0; i < x.length; i++) {
        const a = Math.max(0, i - h), b = Math.min(x.length, i + h + 1);
        s = (pre[b] - pre[a]) / (b - a);
        out[i] = s;
    }
    return out;
}

/**
 * Event-related (de)synchronisation, Pfurtscheller & Lopes da Silva (1999).
 * ERD% = (A - R) / R * 100 with R the pre-cue reference power.
 */
export function computeERD(runs, { band = [8, 13], tmin = -1, tmax = 4, baseline = [-1, 0], window = [0.5, 2.5], curveChannels = ['C3', 'Cz', 'C4'], smoothSec = 0.25 } = {}) {
    const first = runs[0];
    const fs = first.sampleRate;
    const chNames = first.channelNames;
    const nCh = chNames.length;
    const len = Math.round((tmax - tmin) * fs);
    const sums = { T1: Array.from({ length: nCh }, () => new Float64Array(len)), T2: Array.from({ length: nCh }, () => new Float64Array(len)) };
    const counts = { T1: 0, T2: 0 };
    const sections = Filters.designBandpass(fs, band[0], band[1]);

    for (const run of runs) {
        if (run.sampleRate !== fs) continue;
        const power = run.dataset.map(sig => {
            const f = Filters.filtfilt(sig, sections, fs);
            for (let i = 0; i < f.length; i++) f[i] = f[i] * f[i];
            return f;
        });
        for (const ev of run.events) {
            if (ev.code !== 'T1' && ev.code !== 'T2') continue;
            const start = Math.round((ev.onset + tmin) * fs);
            if (start < 0 || start + len > power[0].length) continue;
            for (let c = 0; c < nCh; c++) {
                const acc = sums[ev.code][c], p = power[c];
                for (let t = 0; t < len; t++) acc[t] += p[start + t];
            }
            counts[ev.code]++;
        }
    }

    const times = Float32Array.from({ length: len }, (_, i) => tmin + i / fs);
    const b0 = Math.round((baseline[0] - tmin) * fs), b1 = Math.round((baseline[1] - tmin) * fs);
    const w0 = Math.round((window[0] - tmin) * fs), w1 = Math.round((window[1] - tmin) * fs);
    const smoothN = Math.max(1, Math.round(smoothSec * fs));
    const result = { times, curves: { T1: {}, T2: {} }, topo: { T1: [], T2: [] }, counts, channelNames: chNames, band, window };

    for (const cls of ['T1', 'T2']) {
        for (let c = 0; c < nCh; c++) {
            const avg = sums[cls][c].map(v => v / Math.max(counts[cls], 1));
            let R = 0;
            for (let t = b0; t < b1; t++) R += avg[t];
            R /= Math.max(b1 - b0, 1);
            const erd = new Float32Array(len);
            for (let t = 0; t < len; t++) erd[t] = R > 0 ? ((avg[t] - R) / R) * 100 : 0;
            let wm = 0;
            for (let t = w0; t < w1; t++) wm += erd[t];
            result.topo[cls].push(wm / Math.max(w1 - w0, 1));
            if (curveChannels.includes(chNames[c])) result.curves[cls][chNames[c]] = movingAverage(erd, smoothN);
        }
    }
    // Lateralisation index for hand tasks: contralateral ERD should be stronger.
    const iC3 = chNames.indexOf('C3'), iC4 = chNames.indexOf('C4');
    if (iC3 >= 0 && iC4 >= 0) {
        result.laterality = {
            T1: result.topo.T1[iC4] - result.topo.T1[iC3], // left hand: C4 (right hemisphere) should desync more
            T2: result.topo.T2[iC3] - result.topo.T2[iC4],
        };
    }
    return result;
}
