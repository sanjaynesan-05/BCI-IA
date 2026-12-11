/** Canonical EEG bands. Gamma is capped below Nyquist and the 60 Hz mains line. */
export function getBands(sampleRate) {
    const gammaHigh = Math.min(45, sampleRate / 2 - 1);
    return {
        delta: { low: 0.5, high: 4 },
        theta: { low: 4, high: 8 },
        alpha: { low: 8, high: 13 },
        beta: { low: 13, high: 30 },
        gamma: { low: 30, high: gammaHigh },
    };
}

export class FFT {
    static bitReverseArray(n) {
        const reversed = new Int32Array(n);
        const bits = Math.log2(n);
        for (let i = 0; i < n; i++) {
            let r = 0;
            for (let j = 0; j < bits; j++) {
                if ((i & (1 << j))) r |= (1 << (bits - 1 - j));
            }
            reversed[i] = r;
        }
        return reversed;
    }

    static forward(real, imag) {
        const n = real.length;
        const reversed = this.bitReverseArray(n);

        // Bit reverse copy
        const re = new Float32Array(n);
        const im = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            re[reversed[i]] = real[i];
            im[reversed[i]] = imag[i];
        }

        // Iterative transform
        for (let size = 2; size <= n; size *= 2) {
            const halfSize = size / 2;
            const step = -2 * Math.PI / size;
            const wReStep = Math.cos(step);
            const wImStep = Math.sin(step);

            for (let i = 0; i < n; i += size) {
                let wRe = 1;
                let wIm = 0;
                for (let j = 0; j < halfSize; j++) {
                    const idx1 = i + j;
                    const idx2 = i + j + halfSize;

                    const tRe = wRe * re[idx2] - wIm * im[idx2];
                    const tIm = wRe * im[idx2] + wIm * re[idx2];

                    re[idx2] = re[idx1] - tRe;
                    im[idx2] = im[idx1] - tIm;
                    re[idx1] += tRe;
                    im[idx1] += tIm;

                    const nextWRe = wRe * wReStep - wIm * wImStep;
                    const nextWIm = wRe * wImStep + wIm * wReStep;
                    wRe = nextWRe;
                    wIm = nextWIm;
                }
            }
        }
        
        for (let i = 0; i < n; i++) {
            real[i] = re[i];
            imag[i] = im[i];
        }
        return { real, imag };
    }

    static inverse(real, imag) {
        const n = real.length;
        this.forward(imag, real);
        
        for (let i = 0; i < n; i++) {
            real[i] /= n;
            imag[i] /= n;
        }
        return { real, imag };
    }

    static padToPowerOf2(signal) {
        let n = 1;
        while (n < signal.length) n *= 2;
        if (n === signal.length) return new Float32Array(signal);
        
        const padded = new Float32Array(n);
        padded.set(signal);
        return padded;
    }

    static welchPSD(signal, sampleRate, windowSize = 256, overlap = 0.5) {
        const step = Math.floor(windowSize * (1 - overlap));
        let nFFT = 1;
        while (nFFT < windowSize) nFFT *= 2;

        const numWindows = Math.floor((signal.length - windowSize) / step) + 1;
        const psd = new Float32Array(nFFT / 2);
        
        if (numWindows <= 0) return { psd: [], freqs: [] };

        let windowPowerScale = 0;
        
        const freqs = new Float32Array(nFFT / 2);
        for(let i=0; i<nFFT/2; i++) freqs[i] = (i * sampleRate) / nFFT;

        for (let i = 0; i < numWindows; i++) {
            const start = i * step;
            const re = new Float32Array(nFFT);
            const im = new Float32Array(nFFT);
            
            let localScale = 0;
            for (let j = 0; j < windowSize; j++) {
                const w = 0.5 * (1 - Math.cos((2 * Math.PI * j) / (windowSize - 1)));
                re[j] = signal[start + j] * w;
                localScale += w * w;
            }
            if (i === 0) windowPowerScale = localScale * sampleRate;

            this.forward(re, im);
            
            for (let k = 0; k < nFFT / 2; k++) {
                const magSq = re[k]*re[k] + im[k]*im[k];
                psd[k] += (k > 0 && k < nFFT/2 - 1) ? 2 * magSq : magSq;
            }
        }

        for (let k = 0; k < nFFT / 2; k++) {
            psd[k] /= (numWindows * windowPowerScale);
        }

        return { psd, freqs };
    }

    static splitBands(signal, sampleRate) {
        const paddedRe = this.padToPowerOf2(signal);
        const nFFT = paddedRe.length;
        const paddedIm = new Float32Array(nFFT);
        
        const originalLength = signal.length;

        this.forward(paddedRe, paddedIm);

        const bands = getBands(sampleRate);

        const result = {};

        for (const [bandName, limits] of Object.entries(bands)) {
            const bRe = new Float32Array(paddedRe);
            const bIm = new Float32Array(paddedIm);

            let power = 0;
            // Zero out frequencies outside the band limits
            for (let k = 0; k < nFFT; k++) {
                let freq = (k <= nFFT / 2) ? (k * sampleRate / nFFT) : ((nFFT - k) * sampleRate / nFFT);
                
                if (freq < limits.low || freq > limits.high) {
                    bRe[k] = 0;
                    bIm[k] = 0;
                } else if (k <= nFFT / 2) {
                    // Accumulate power (single sided approx)
                    power += (paddedRe[k]*paddedRe[k] + paddedIm[k]*paddedIm[k]);
                }
            }

            // Inverse FFT back to time domain
            this.inverse(bRe, bIm);
            
            // Return only the unpadded part
            result[bandName] = {
                signal: bRe.slice(0, originalLength),
                power: power / nFFT
            };
        }

        return result;
    }

    /** Integrate a PSD over [low, high] Hz (trapezoid-free bin sum times resolution). */
    static bandPower(psd, freqs, low, high) {
        if (!freqs.length) return 0;
        const df = freqs.length > 1 ? freqs[1] - freqs[0] : 1;
        let p = 0;
        for (let k = 0; k < freqs.length; k++) if (freqs[k] >= low && freqs[k] < high) p += psd[k];
        return p * df;
    }

    /**
     * Short-time Fourier transform power (dB), Hann window.
     * @returns {{power: Float32Array (frames x bins, row-major), times: Float32Array, freqs: Float32Array, nFrames, nBins}}
     */
    static spectrogram(signal, sampleRate, { winSec = 1, hopSec = 0.125, maxFreq = 45 } = {}) {
        const win = Math.max(16, Math.round(winSec * sampleRate));
        const hop = Math.max(1, Math.round(hopSec * sampleRate));
        let nFFT = 1;
        while (nFFT < win) nFFT *= 2;
        const binHz = sampleRate / nFFT;
        const nBins = Math.min(nFFT / 2, Math.floor(maxFreq / binHz) + 1);
        const nFrames = Math.max(0, Math.floor((signal.length - win) / hop) + 1);
        const power = new Float32Array(nFrames * nBins);
        const times = new Float32Array(nFrames);
        const freqs = new Float32Array(nBins);
        for (let k = 0; k < nBins; k++) freqs[k] = k * binHz;
        const hann = new Float32Array(win);
        for (let j = 0; j < win; j++) hann[j] = 0.5 * (1 - Math.cos((2 * Math.PI * j) / (win - 1)));
        const re = new Float32Array(nFFT), im = new Float32Array(nFFT);
        for (let f = 0; f < nFrames; f++) {
            const start = f * hop;
            let mean = 0;
            for (let j = 0; j < win; j++) mean += signal[start + j];
            mean /= win;
            re.fill(0); im.fill(0);
            for (let j = 0; j < win; j++) re[j] = (signal[start + j] - mean) * hann[j];
            this.forward(re, im);
            for (let k = 0; k < nBins; k++) {
                power[f * nBins + k] = 10 * Math.log10(re[k] * re[k] + im[k] * im[k] + 1e-12);
            }
            times[f] = (start + win / 2) / sampleRate;
        }
        return { power, times, freqs, nFrames, nBins };
    }
}
