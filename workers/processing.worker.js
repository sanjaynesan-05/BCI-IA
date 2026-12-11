import { FFT, getBands } from '../core/fft.js';
import { Filters } from '../core/filters.js';
import { FeatureExtractor } from '../core/signal-processing.js';
import { oneWayAnova } from '../core/stats.js';

function preprocess(signal, fs) {
    // 0.5-45 Hz zero-phase band-pass keeps every band including low gamma; 60 Hz mains is rejected by the low-pass.
    return Filters.butterworthBandpass(signal, fs, 0.5, Math.min(45, fs / 2 - 1));
}

function relativeBandPowers(signal, fs) {
    const { psd, freqs } = FFT.welchPSD(signal, fs, Math.min(2 * fs, 512), 0.5);
    const bands = getBands(fs);
    const abs = {};
    let total = 0;
    for (const [name, b] of Object.entries(bands)) {
        abs[name] = FFT.bandPower(psd, freqs, b.low, b.high);
        total += abs[name];
    }
    const rel = {};
    for (const name of Object.keys(bands)) rel[name] = total > 0 ? (abs[name] / total) * 100 : 0;
    return { abs, rel };
}

/** Log band power of every epoch, grouped by event code. */
function epochBandPower(signal, fs, events, low, high, tmin = 0.5, tmax = 2.5) {
    const sections = Filters.designBandpass(fs, low, high);
    const f = Filters.filtfilt(signal, sections, fs);
    const groups = {};
    const len = Math.round((tmax - tmin) * fs);
    for (const ev of events) {
        const s = Math.round((ev.onset + tmin) * fs);
        if (s < 0 || s + len > f.length) continue;
        let p = 0;
        for (let i = s; i < s + len; i++) p += f[i] * f[i];
        (groups[ev.code] ||= []).push(Math.log(p / len + 1e-12));
    }
    return groups;
}

self.onmessage = async function (e) {
    const { action, payload, id } = e.data;
    try {
        if (action === 'PROCESS_BANDS') {
            const { signal, sampleRate } = payload;
            const baseSignal = preprocess(signal, sampleRate);
            const rawBands = FFT.splitBands(baseSignal, sampleRate);
            const psd = FFT.welchPSD(baseSignal, sampleRate, Math.min(2 * sampleRate, 512), 0.5);
            const bands = {};
            for (const [name, data] of Object.entries(rawBands)) bands[name] = data.signal;
            const { abs: powers, rel: relativePowers } = relativeBandPowers(baseSignal, sampleRate);
            self.postMessage({ id, status: 'SUCCESS', result: { bands, powers, relativePowers, psd, baseSignal } });
        }
        else if (action === 'TOPO_POWER') {
            // Relative band power for every channel -> scalp maps
            const { dataset, sampleRate } = payload;
            const out = { delta: [], theta: [], alpha: [], beta: [], gamma: [] };
            dataset.forEach((sig, i) => {
                const { rel } = relativeBandPowers(preprocess(sig, sampleRate), sampleRate);
                for (const b of Object.keys(out)) out[b].push(rel[b]);
                if (i % 8 === 0) self.postMessage({ id, status: 'PROGRESS', progress: i / dataset.length });
            });
            self.postMessage({ id, status: 'SUCCESS', result: out });
        }
        else if (action === 'SPECTROGRAM') {
            const { signal, sampleRate } = payload;
            const spec = FFT.spectrogram(preprocess(signal, sampleRate), sampleRate, { winSec: 1, hopSec: 0.125, maxFreq: Math.min(45, sampleRate / 2) });
            self.postMessage({ id, status: 'SUCCESS', result: spec }, [spec.power.buffer]);
        }
        else if (action === 'FEATURE_EXTRACTION') {
            const { dataset, targetChannel, sampleRate, events = [] } = payload;
            const target = dataset[targetChannel];
            const hasClasses = new Set(events.map(ev => ev.code)).size >= 2;

            const features = dataset.map((signal, idx) => {
                const corr = FeatureExtractor.computeCorrelation(target, signal);
                const mi = FeatureExtractor.mutualInformation(target, signal, 16);
                const logVar = Math.log10(FeatureExtractor.cspVariance(signal) + 1e-12);
                let anova, fisher = 0, mode;
                if (hasClasses) {
                    // Mu-band (8-13 Hz) log power per cue epoch, compared across rest / T1 / T2
                    const g = epochBandPower(signal, sampleRate, events, 8, 13);
                    anova = oneWayAnova(Object.values(g));
                    if (g.T1?.length > 1 && g.T2?.length > 1) fisher = FeatureExtractor.fisherScore(g.T1, g.T2);
                    mode = 'events';
                } else {
                    // No cues: test stationarity of signal power across 8 consecutive segments
                    const seg = 8, L = Math.floor(signal.length / seg);
                    const groups = [];
                    for (let s = 0; s < seg; s++) {
                        const sub = [];
                        for (let w = s * L; w + Math.floor(sampleRate) <= (s + 1) * L; w += Math.floor(sampleRate)) {
                            let p = 0;
                            for (let i = w; i < w + Math.floor(sampleRate); i++) p += signal[i] * signal[i];
                            sub.push(Math.log(p + 1e-12));
                        }
                        groups.push(sub);
                    }
                    anova = oneWayAnova(groups);
                    mode = 'segments';
                }
                if (idx % 8 === 7) self.postMessage({ id, status: 'PROGRESS', progress: (idx + 1) / dataset.length });
                return { channelIndex: idx, corr, mi, logVar, anova: anova.F, anovaP: anova.p, etaSq: anova.etaSq, fisher, mode };
            });
            self.postMessage({ id, status: 'SUCCESS', result: features });
        }
    } catch (error) {
        self.postMessage({ id, status: 'ERROR', error: error.message });
    }
};
