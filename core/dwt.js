export class DWT {
    static haarForward(signal) {
        const n = signal.length;
        const len = (n % 2 === 0) ? n : n + 1;
        const cA = new Float32Array(len / 2);
        const cD = new Float32Array(len / 2);
        
        const r2 = Math.sqrt(2);
        for (let i = 0; i < Math.floor(n / 2); i++) {
            cA[i] = (signal[2*i] + signal[2*i + 1]) / r2;
            cD[i] = (signal[2*i] - signal[2*i + 1]) / r2;
        }
        
        if (n % 2 !== 0) {
            const last = Math.floor(n / 2);
            cA[last] = signal[n-1] / r2;
            cD[last] = signal[n-1] / r2;
        }
        
        return { cA, cD };
    }
    
    static haarInverse(cA, cD) {
        const len = cA.length;
        const signal = new Float32Array(len * 2);
        const r2 = Math.sqrt(2);
        
        for (let i = 0; i < len; i++) {
            signal[2*i] = (cA[i] + cD[i]) / r2;
            signal[2*i + 1] = (cA[i] - cD[i]) / r2;
        }
        return signal;
    }

    static haarMultiLevel(signal, levels) {
        let currentSignal = signal;
        const details = [];
        
        for (let l = 0; l < levels; l++) {
            if (currentSignal.length < 2) break;
            const { cA, cD } = this.haarForward(currentSignal);
            details.push(cD);
            currentSignal = cA;
        }
        return { approx: currentSignal, details };
    }
}
