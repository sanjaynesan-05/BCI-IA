import { parseEDF, TASK_GROUPS } from '../core/edf.js';
import { decodeRuns, computeERD, MOTOR_CHANNELS } from '../core/bci.js';

const cache = new Map(); // key -> parsed run (small LRU)
const CACHE_MAX = 8;

async function loadRun(file) {
    if (cache.has(file.name)) return cache.get(file.name);
    const run = parseEDF(await file.arrayBuffer(), file.name);
    cache.set(file.name, run);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return run;
}

function channelOption(opt) {
    return opt === 'all' ? null : MOTOR_CHANNELS;
}

self.onmessage = async (e) => {
    const { action, payload, id } = e.data;
    const progress = (p, message, partial) => self.postMessage({ id, status: 'PROGRESS', progress: p, message, partial });
    try {
        if (action === 'ERD') {
            const { files = [], band } = payload;
            const runs = payload.runs ? payload.runs.slice() : [];
            for (let i = 0; i < files.length; i++) {
                progress(i / files.length, `Parsing ${files[i].name}`);
                runs.push(await loadRun(files[i]));
            }
            progress(0.9, 'Computing ERD/ERS');
            const res = computeERD(runs, { band });
            self.postMessage({ id, status: 'SUCCESS', result: res });
        }
        else if (action === 'DECODE') {
            const { files = [], options } = payload;
            const runs = payload.runs ? payload.runs.slice() : [];
            for (let i = 0; i < files.length; i++) {
                progress(i / (files.length + 1), `Parsing ${files[i].name}`);
                runs.push(await loadRun(files[i]));
            }
            progress(0.8, 'Cross-validating CSP + LDA');
            const res = decodeRuns(runs, { ...options, channels: channelOption(options.channels) });
            self.postMessage({ id, status: 'SUCCESS', result: res });
        }
        else if (action === 'BENCHMARK') {
            // subjects: [{subject, files:[File]}]
            const { subjects, options } = payload;
            const results = [];
            for (let s = 0; s < subjects.length; s++) {
                const { subject, files } = subjects[s];
                const t0 = performance.now();
                let row;
                try {
                    const runs = [];
                    for (const f of files) runs.push(parseEDF(await f.arrayBuffer(), f.name)); // no cache: one pass
                    const r = decodeRuns(runs, { ...options, channels: channelOption(options.channels), repeats: options.repeats ?? 5 });
                    row = { subject, accuracy: r.accuracy, sd: r.sd, chance: r.chance, pValue: r.pValue, nTrials: r.nTrials,
                        significant: r.significant, sampleRate: r.sampleRate, ms: Math.round(performance.now() - t0) };
                } catch (err) {
                    row = { subject, error: err.message };
                }
                results.push(row);
                progress((s + 1) / subjects.length, `Subject S${String(subject).padStart(3, '0')}`, row);
            }
            self.postMessage({ id, status: 'SUCCESS', result: results });
        }
        else if (action === 'GROUPS') {
            self.postMessage({ id, status: 'SUCCESS', result: TASK_GROUPS });
        }
    } catch (error) {
        self.postMessage({ id, status: 'ERROR', error: error.message });
    }
};
