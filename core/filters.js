export class Filters {
    /**
     * Applies a 2nd order Butterworth bandpass filter.
     * @param {Float32Array|Array} signal - input signal
     * @param {number} sampleRate - sampling rate in Hz
     * @param {number} lowCut - low cutoff frequency (e.g., 1 Hz)
     * @param {number} highCut - high cutoff frequency (e.g., 40 Hz)
     */
    static butterworthBandpass(signal, sampleRate, lowCut = 1, highCut = 40) {
        // Compute filter coefficients using bilinear transform.
        const W1 = Math.tan(Math.PI * lowCut / sampleRate);
        const W2 = Math.tan(Math.PI * highCut / sampleRate);
        const W0 = W1 * W2;
        const BW = W2 - W1;

        // Bandpass Transfer function coefficients (2nd order)
        const a0 = 1 + BW + W0;
        const b0 = BW / a0;
        const b1 = 0;
        const b2 = -BW / a0;
        
        const a1 = 2 * (W0 - 1) / a0;
        const a2 = (1 - BW + W0) / a0;

        const output = new Float32Array(signal.length);

        // Filter states
        let x1 = 0, x2 = 0;
        let y1 = 0, y2 = 0;

        for (let i = 0; i < signal.length; i++) {
            const x0 = signal[i];
            const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            
            output[i] = y0;
            
            // Shift operations
            x2 = x1;
            x1 = x0;
            y2 = y1;
            y1 = y0;
        }

        return output;
    }
}
