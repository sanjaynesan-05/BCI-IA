import { FFT } from '../core/fft.js';
import { Filters } from '../core/filters.js';
import { FeatureExtractor } from '../core/signal-processing.js';

self.onmessage = async function(e) {
    const { action, payload, id } = e.data;

    try {
        if (action === 'PROCESS_BANDS') {
            const { signal, sampleRate, applyBandpass } = payload;
            
            let baseSignal = signal;
            if (applyBandpass) {
                baseSignal = Filters.butterworthBandpass(signal, sampleRate, 1, 40);
            }

            const rawBands = FFT.splitBands(baseSignal, sampleRate);
            const psd = FFT.welchPSD(baseSignal, sampleRate);

            // Compute relative powers
            let totalPower = 0;
            const bands = {};
            const powers = {};
            
            for (const [name, data] of Object.entries(rawBands)) {
                bands[name] = data.signal;
                totalPower += Math.abs(data.power) || 0;
            }

            const relativePowers = {};
            for (const [name, data] of Object.entries(rawBands)) {
                const p = Math.abs(data.power) || 0;
                relativePowers[name] = totalPower > 0 ? (p / totalPower) * 100 : 0;
                powers[name] = p; // absolute
            }

            self.postMessage({ id, status: 'SUCCESS', result: { bands, powers, relativePowers, psd, baseSignal }});
        } 
        else if (action === 'FEATURE_EXTRACTION') {
            const { dataset, targetChannel } = payload;
            
            const features = dataset.map((signal, idx) => {
                const corr = FeatureExtractor.computeCorrelation(dataset[targetChannel], signal);
                const anova = FeatureExtractor.anovaFTest(signal);
                const mi = FeatureExtractor.mutualInformation(dataset[targetChannel], signal);
                const csp = FeatureExtractor.cspVariance(signal);
                const lda = FeatureExtractor.ldaRanking(signal);
                
                return { channelIndex: idx, corr, anova: anova.fStat, mi, csp, lda };
            });

            self.postMessage({ id, status: 'SUCCESS', result: features });
        }
    } catch (error) {
        self.postMessage({ id, status: 'ERROR', error: error.message });
    }
};
