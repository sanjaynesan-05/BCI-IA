import { fSurvival } from './stats.js';

export class FeatureExtractor {
    static computeCorrelation(refSignal, targetSignal) {
        let meanRef = 0, meanTarget = 0;
        const n = refSignal.length;
        for (let i=0; i<n; i++) {
            meanRef += refSignal[i];
            meanTarget += targetSignal[i];
        }
        meanRef /= n;
        meanTarget /= n;

        let num = 0, denRef = 0, denTarget = 0;
        for (let i=0; i<n; i++) {
            const dRef = refSignal[i] - meanRef;
            const dTarget = targetSignal[i] - meanTarget;
            num += dRef * dTarget;
            denRef += dRef * dRef;
            denTarget += dTarget * dTarget;
        }

        const den = Math.sqrt(denRef * denTarget);
        if (den === 0) return 0;
        return num / den;
    }

    static anovaFTest(signal, groups = 4) {
        if (signal.length < 2) return { fStat: 0, pValue: 1 };
        
        const groupSize = Math.floor(signal.length / groups);
        const groupMeans = [];
        let grandMean = 0;
        
        for (let g = 0; g < groups; g++) {
            const start = g * groupSize;
            const end = g === groups - 1 ? signal.length : (g + 1) * groupSize;
            let sum = 0;
            for(let i=start; i<end; i++) sum += signal[i];
            const mean = sum / (end - start);
            groupMeans.push(mean);
            grandMean += mean;
        }
        grandMean /= groups;
        
        let SSB = 0, SSW = 0;
        for (let g = 0; g < groups; g++) {
            SSB += groupSize * Math.pow(groupMeans[g] - grandMean, 2);
            const start = g * groupSize;
            const end = g === groups - 1 ? signal.length : (g + 1) * groupSize;
            for(let i=start; i<end; i++) {
                SSW += Math.pow(signal[i] - groupMeans[g], 2);
            }
        }
        
        const dfB = groups - 1;
        const dfW = signal.length - groups;
        const MSB = SSB / dfB;
        const MSW = SSW / dfW;
        const fStat = MSW > 0 ? MSB / MSW : 0;
        
        const pValue = fSurvival(fStat, dfB, dfW);

        return { fStat: Math.max(0, fStat), pValue };
    }

    static mutualInformation(x, y, bins = 8) {
        let min = x[0], max = x[0];
        const n = Math.min(x.length, y.length);
        for(let i=0; i<n; i++) {
            if(x[i]<min) min=x[i]; if(x[i]>max) max=x[i];
            if(y[i]<min) min=y[i]; if(y[i]>max) max=y[i];
        }
        const binSize = (max - min) / bins;
        if(binSize === 0) return 0;

        const hist = Array(bins).fill(0).map(() => Array(bins).fill(0));
        
        for (let i = 0; i < n; i++) {
            const xi = Math.floor((x[i] - min) / binSize);
            const yi = Math.floor((y[i] - min) / binSize);
            const xBin = Math.min(Math.max(xi, 0), bins - 1);
            const yBin = Math.min(Math.max(yi, 0), bins - 1);
            hist[xBin][yBin]++;
        }
        
        let mi = 0;
        const px = Array(bins).fill(0);
        const py = Array(bins).fill(0);
        
        for (let i = 0; i < bins; i++) {
            for (let j = 0; j < bins; j++) {
                px[i] += hist[i][j];
                py[j] += hist[i][j];
            }
        }
        
        for (let i = 0; i < bins; i++) {
            for (let j = 0; j < bins; j++) {
                if (hist[i][j] > 0) {
                    const pxy = hist[i][j] / n;
                    const pxpyMod = (px[i] / n) * (py[j] / n);
                    if (pxpyMod > 0) {
                        mi += pxy * Math.log(pxy / pxpyMod);
                    }
                }
            }
        }
        return Math.max(0, mi);
    }

    static cspVariance(signal) {
        let mean = 0;
        for(let i=0; i<signal.length; i++) mean += signal[i];
        mean /= signal.length;
        let variance = 0;
        for(let i=0; i<signal.length; i++) variance += Math.pow(signal[i] - mean, 2);
        return variance / signal.length;
    }

    static ldaRanking(signal) {
        const half = Math.floor(signal.length / 2);
        const group1 = signal.slice(0, half);
        const group2 = signal.slice(half);

        let m1=0, m2=0;
        for(let i=0; i<half; i++) { m1+=group1[i]; m2+=group2[i]; }
        m1/=half; m2/=half;

        let v1=0, v2=0;
        for(let i=0; i<half; i++) {
            v1+=Math.pow(group1[i]-m1, 2);
            v2+=Math.pow(group2[i]-m2, 2);
        }
        v1/=half; v2/=half;

        if (v1+v2 === 0) return 0;
        return Math.pow(m1-m2, 2) / (v1+v2);
    }

    /** Fisher discriminant ratio between two samples: (m1 - m2)^2 / (v1 + v2). */
    static fisherScore(a, b) {
        const m = x => x.reduce((s, v) => s + v, 0) / x.length;
        const v = (x, mu) => x.reduce((s, y) => s + (y - mu) ** 2, 0) / Math.max(x.length - 1, 1);
        const ma = m(a), mb = m(b);
        const den = v(a, ma) + v(b, mb);
        return den > 0 ? (ma - mb) ** 2 / den : 0;
    }
}
