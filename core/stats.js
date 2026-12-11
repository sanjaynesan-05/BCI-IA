/** Distribution functions used for honest significance testing. */

export function lgamma(x) {
    const g = 7;
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
        -176.61503916999185, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    x -= 1;
    let a = c[0];
    const t = x + g + 0.5;
    for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function betacf(a, b, x) {
    const MAXIT = 300, EPS = 3e-14, FPMIN = 1e-300;
    const qab = a + b, qap = a + 1, qam = a - 1;
    let c = 1, d = 1 - (qab * x) / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= MAXIT; m++) {
        const m2 = 2 * m;
        let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
        d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
        c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
        d = 1 / d; h *= d * c;
        aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
        d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
        c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
        d = 1 / d;
        const del = d * c;
        h *= del;
        if (Math.abs(del - 1) < EPS) break;
    }
    return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function betainc(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Upper tail P(F > f) for the F distribution with (d1, d2) degrees of freedom. */
export function fSurvival(f, d1, d2) {
    if (!(f > 0)) return 1;
    return betainc(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);
}

/** One-way ANOVA over k groups of numbers. */
export function oneWayAnova(groups) {
    const gs = groups.filter(g => g.length > 0);
    const N = gs.reduce((a, g) => a + g.length, 0);
    const k = gs.length;
    if (k < 2 || N <= k) return { F: 0, p: 1, df1: k - 1, df2: N - k, etaSq: 0 };
    const grand = gs.reduce((a, g) => a + g.reduce((s, v) => s + v, 0), 0) / N;
    let ssb = 0, ssw = 0;
    for (const g of gs) {
        const m = g.reduce((s, v) => s + v, 0) / g.length;
        ssb += g.length * (m - grand) ** 2;
        for (const v of g) ssw += (v - m) ** 2;
    }
    const df1 = k - 1, df2 = N - k;
    const F = ssw > 0 ? (ssb / df1) / (ssw / df2) : 0;
    return { F, p: fSurvival(F, df1, df2), df1, df2, etaSq: ssb / (ssb + ssw || 1) };
}

/** P(X >= k) for X ~ Binomial(n, p). */
export function binomialTail(k, n, p) {
    let s = 0;
    for (let i = Math.max(0, k); i <= n; i++) {
        s += Math.exp(lgamma(n + 1) - lgamma(i + 1) - lgamma(n - i + 1) + i * Math.log(p) + (n - i) * Math.log(1 - p));
    }
    return Math.min(1, s);
}

/** Smallest accuracy that beats chance at level alpha (Combrisson & Jerbi, 2015). */
export function chanceLevel(n, classes = 2, alpha = 0.05) {
    const p = 1 / classes;
    for (let k = 0; k <= n; k++) if (binomialTail(k, n, p) < alpha) return k / n;
    return 1;
}

/** Wolpaw information transfer rate in bits/min. */
export function itrBitsPerMin(acc, classes, trialSec) {
    const N = classes, P = Math.min(Math.max(acc, 1 / N + 1e-9), 1 - 1e-9);
    const bits = Math.log2(N) + P * Math.log2(P) + (1 - P) * Math.log2((1 - P) / (N - 1));
    return Math.max(0, bits) * (60 / trialSec);
}

export function mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0; }
export function std(a) {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
}
