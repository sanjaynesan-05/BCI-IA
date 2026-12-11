/** Small dense linear-algebra kit (row-major Float64Array, n x n). */

export function identity(n) {
    const I = new Float64Array(n * n);
    for (let i = 0; i < n; i++) I[i * n + i] = 1;
    return I;
}

export function matMul(A, B, n, m, p) {
    // A: n x m, B: m x p -> n x p
    const C = new Float64Array(n * p);
    for (let i = 0; i < n; i++) {
        for (let k = 0; k < m; k++) {
            const a = A[i * m + k];
            if (a === 0) continue;
            for (let j = 0; j < p; j++) C[i * p + j] += a * B[k * p + j];
        }
    }
    return C;
}

export function transpose(A, n, m) {
    const T = new Float64Array(m * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) T[j * n + i] = A[i * m + j];
    return T;
}

export function trace(A, n) {
    let t = 0;
    for (let i = 0; i < n; i++) t += A[i * n + i];
    return t;
}

/** Ledoit-Wolf style fixed shrinkage towards scaled identity. */
export function shrink(A, n, gamma) {
    const mu = trace(A, n) / n;
    const S = new Float64Array(A.length);
    for (let i = 0; i < A.length; i++) S[i] = (1 - gamma) * A[i];
    for (let i = 0; i < n; i++) S[i * n + i] += gamma * mu;
    return S;
}

/**
 * Spatial covariance of a (channels x samples) segment, mean removed per channel.
 * @param {Float32Array[]} X
 */
export function covariance(X, normalizeTrace = false) {
    const n = X.length, T = X[0].length;
    const centered = X.map(row => {
        let m = 0;
        for (let t = 0; t < T; t++) m += row[t];
        m /= T;
        const c = new Float64Array(T);
        for (let t = 0; t < T; t++) c[t] = row[t] - m;
        return c;
    });
    const C = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
        const a = centered[i];
        for (let j = i; j < n; j++) {
            const b = centered[j];
            let s = 0;
            for (let t = 0; t < T; t++) s += a[t] * b[t];
            s /= (T - 1);
            C[i * n + j] = s;
            C[j * n + i] = s;
        }
    }
    if (normalizeTrace) {
        const tr = trace(C, n) || 1;
        for (let i = 0; i < C.length; i++) C[i] /= tr;
    }
    return C;
}

/**
 * Cyclic Jacobi eigen-decomposition of a symmetric matrix.
 * @returns {{values: Float64Array, vectors: Float64Array}} vectors are columns (row-major n x n), sorted by descending value.
 */
export function eigSym(A, n, maxSweeps = 60) {
    const a = Float64Array.from(A);
    const V = identity(n);
    for (let sweep = 0; sweep < maxSweeps; sweep++) {
        let off = 0;
        for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p * n + q] * a[p * n + q];
        if (off < 1e-22) break;
        for (let p = 0; p < n - 1; p++) {
            for (let q = p + 1; q < n; q++) {
                const apq = a[p * n + q];
                if (Math.abs(apq) < 1e-300) continue;
                const app = a[p * n + p], aqq = a[q * n + q];
                const theta = (aqq - app) / (2 * apq);
                const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
                const c = 1 / Math.sqrt(t * t + 1), s = t * c;
                for (let k = 0; k < n; k++) {
                    const akp = a[k * n + p], akq = a[k * n + q];
                    a[k * n + p] = c * akp - s * akq;
                    a[k * n + q] = s * akp + c * akq;
                }
                for (let k = 0; k < n; k++) {
                    const apk = a[p * n + k], aqk = a[q * n + k];
                    a[p * n + k] = c * apk - s * aqk;
                    a[q * n + k] = s * apk + c * aqk;
                }
                for (let k = 0; k < n; k++) {
                    const vkp = V[k * n + p], vkq = V[k * n + q];
                    V[k * n + p] = c * vkp - s * vkq;
                    V[k * n + q] = s * vkp + c * vkq;
                }
            }
        }
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j * n + j] - a[i * n + i]);
    const values = new Float64Array(n);
    const vectors = new Float64Array(n * n);
    order.forEach((src, dst) => {
        values[dst] = a[src * n + src];
        for (let k = 0; k < n; k++) vectors[k * n + dst] = V[k * n + src];
    });
    return { values, vectors };
}

/** Solve A x = b for symmetric positive definite A (Cholesky). */
export function solveSPD(A, b, n) {
    const L = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
        for (let j = 0; j <= i; j++) {
            let s = A[i * n + j];
            for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
            if (i === j) L[i * n + i] = Math.sqrt(Math.max(s, 1e-12));
            else L[i * n + j] = s / L[j * n + j];
        }
    }
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        let s = b[i];
        for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k];
        y[i] = s / L[i * n + i];
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
        let s = y[i];
        for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
        x[i] = s / L[i * n + i];
    }
    return x;
}
