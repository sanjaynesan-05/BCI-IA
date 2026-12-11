/**
 * Spectral interpretation grounded in measurable quantities rather than "largest band wins":
 *  - aperiodic (1/f) exponent from a log-log fit outside the alpha range,
 *  - individual alpha peak frequency and its height above the 1/f background,
 *  - engagement index beta / (alpha + theta) (Pope et al., 1995) and theta/beta ratio.
 * Relative band power alone is dominated by the 1/f background, so delta "wins" in most awake EEG.
 */

function fitAperiodic(freqs, psd, fLo = 2, fHi = 40, exclude = [7, 14]) {
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        if (f < fLo || f > fHi || (f >= exclude[0] && f <= exclude[1]) || !(psd[k] > 0)) continue;
        const x = Math.log10(f), y = Math.log10(psd[k]);
        n++; sx += x; sy += y; sxx += x * x; sxy += x * y;
    }
    if (n < 3) return null;
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const intercept = (sy - slope * sx) / n;
    return { exponent: -slope, intercept, slope };
}

function alphaPeak(freqs, psd, fit) {
    let best = null;
    for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        if (f < 7 || f > 14 || !(psd[k] > 0)) continue;
        const resid = Math.log10(psd[k]) - (fit.intercept + fit.slope * Math.log10(f));
        if (!best || resid > best.resid) best = { freq: f, resid };
    }
    return best ? { freq: best.freq, heightDb: 10 * best.resid } : null;
}

export class BrainInsights {
    /**
     * @param {Record<string, number>} powers relative band powers (%)
     * @param {{psd: ArrayLike<number>, freqs: ArrayLike<number>}} [psd]
     * @param {{channel?: string, run?: object}} [context]
     */
    static generateInsights(powers, psd = null, context = {}) {
        const ranked = Object.entries(powers).sort((a, b) => b[1] - a[1]);
        const [maxBand, maxVal] = ranked[0] || ['', 0];
        const [secondBand, secondVal] = ranked[1] || ['', 0];

        const metrics = [];
        let insight = '', targetInsight = '', secondary = '';

        const fit = psd ? fitAperiodic(psd.freqs, psd.psd) : null;
        const peak = fit ? alphaPeak(psd.freqs, psd.psd, fit) : null;
        const engagement = powers.beta / Math.max(powers.alpha + powers.theta, 1e-9);
        const tbr = powers.theta / Math.max(powers.beta, 1e-9);

        if (fit) metrics.push({ name: '1/f exponent', value: fit.exponent.toFixed(2), note: 'steeper = more inhibitory / drowsy; flatter = more excitation or noise' });
        if (peak) metrics.push({ name: 'Alpha peak', value: `${peak.freq.toFixed(1)} Hz`, note: `${peak.heightDb.toFixed(1)} dB above 1/f background` });
        metrics.push({ name: 'Engagement β/(α+θ)', value: engagement.toFixed(2), note: 'Pope et al. (1995) task-engagement index' });
        metrics.push({ name: 'Theta/Beta ratio', value: tbr.toFixed(2), note: 'higher values accompany lower vigilance' });

        const strongAlpha = peak && peak.heightDb > 3;
        if (strongAlpha) {
            insight = `Clear alpha rhythm at ${peak.freq.toFixed(1)} Hz (${peak.heightDb.toFixed(1)} dB above background) → relaxed, awake state.`;
        } else if (engagement > 0.9) {
            insight = 'Weak alpha with relatively high beta → alert, externally engaged state (or muscle/EMG contamination at temporal sites).';
        } else if (tbr > 3 && !strongAlpha) {
            insight = 'High theta relative to beta without a clear alpha peak → reduced vigilance / drowsiness pattern.';
        } else {
            insight = 'No dominant oscillatory peak; spectrum is mostly aperiodic (1/f) background activity.';
        }

        if (maxBand === 'delta') {
            secondary = 'Delta leads the relative-power chart, as expected from the 1/f background of awake EEG; it does not by itself indicate sleep.';
        } else {
            secondary = `${maxBand.toUpperCase()} leads relative power (${maxVal.toFixed(1)}%).`;
        }

        const run = context.run;
        if (run && run.kind === 'baseline' && run.task === 'baseline-closed') {
            targetInsight = strongAlpha
                ? 'Eyes-closed baseline with a strong alpha peak: the classic Berger effect is present.'
                : 'Eyes-closed baseline but no strong alpha peak here; try an occipital channel (O1, Oz, O2).';
        } else if (run && (run.kind === 'imagery' || run.kind === 'real')) {
            targetInsight = `Motor ${run.kind === 'imagery' ? 'imagery' : 'execution'} run (${run.T1} vs ${run.T2}). The task signature is mu/beta desynchronisation over C3/C4: open the Motor Imagery Lab.`;
        } else {
            targetInsight = engagement > 0.9 ? 'Pattern consistent with active processing.' : 'Pattern consistent with resting wakefulness.';
        }

        const comparisonInsight = secondBand
            ? `${maxBand.toUpperCase()} ${maxVal.toFixed(1)}% vs ${secondBand.toUpperCase()} ${secondVal.toFixed(1)}% of 0.5–45 Hz power.`
            : '';

        return {
            dominant: maxBand,
            dominantPercentage: maxVal.toFixed(1),
            insight,
            secondary,
            comparisonInsight,
            targetInsight,
            metrics,
            aperiodic: fit,
            alphaPeak: peak,
        };
    }
}
