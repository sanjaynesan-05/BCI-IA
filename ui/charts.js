const EVENT_FILL = { T0: 'rgba(0,0,0,0.04)', T1: 'rgba(0,194,255,0.22)', T2: 'rgba(255,59,59,0.20)', TASK: 'rgba(255,214,0,0.25)' };

/** Shades cue intervals ({onset, duration, code}) behind the datasets and draws an optional zero line. */
const eventShadingPlugin = {
    id: 'eventShading',
    beforeDatasetsDraw(chart, _args, opts) {
        const events = opts?.events;
        const { ctx, chartArea: a, scales: { x } } = chart;
        if (!x || !a) return;
        ctx.save();
        ctx.beginPath(); ctx.rect(a.left, a.top, a.right - a.left, a.bottom - a.top); ctx.clip();
        for (const ev of events || []) {
            const x0 = x.getPixelForValue(ev.onset), x1 = x.getPixelForValue(ev.onset + (ev.duration || 0));
            ctx.fillStyle = EVENT_FILL[ev.code] || 'rgba(0,0,0,0.06)';
            ctx.fillRect(x0, a.top, Math.max(1, x1 - x0), a.bottom - a.top);
        }
        for (const v of opts?.vlines || []) {
            const px = x.getPixelForValue(v);
            ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
            ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke();
        }
        const y = chart.scales.y;
        for (const h of opts?.hlines || []) {
            if (!y) break;
            const py = y.getPixelForValue(h.value);
            ctx.strokeStyle = h.color || '#000'; ctx.lineWidth = h.width || 2; ctx.setLineDash(h.dash || [6, 4]);
            ctx.beginPath(); ctx.moveTo(a.left, py); ctx.lineTo(a.right, py); ctx.stroke();
            if (h.label) {
                ctx.setLineDash([]); ctx.fillStyle = h.color || '#000';
                ctx.font = "bold 11px 'JetBrains Mono', monospace"; ctx.textAlign = h.align || 'right';
                ctx.fillText(h.label, h.align === 'left' ? a.left + 6 : a.right - 4, py - 5);
            }
        }
        ctx.restore();
    },
};
let pluginRegistered = false;

const baseScale = (title) => ({
    type: 'linear', grid: { color: '#e5e5e5' }, border: { color: '#000', width: 3 },
    title: title ? { display: true, text: title, font: { weight: 'bold' } } : undefined,
});

export class ChartManager {
    constructor() {
        this.rawChart = null;
        this.overlayChart = null;
        this.pieChart = null;
        this.barChart = null;
        this.psdChart = null;
        this.radarChart = null;
        
        // strict Brainwave Spectrum Colors
        this.colors = {
            delta: '#FF4D4D', 
            theta: '#FFA500', 
            alpha: '#00BFFF', 
            beta: '#32CD32',  
            gamma: '#8A2BE2'  
        };
    }

    setupDefaults() {
        if (!pluginRegistered) { Chart.register(eventShadingPlugin); pluginRegistered = true; }
        Chart.defaults.font.family = "'JetBrains Mono', monospace";
        Chart.defaults.font.weight = 'bold';
        Chart.defaults.color = "#000000";
    }

    initRawChart(canvasId) {
        this.setupDefaults();
        const ctx = document.getElementById(canvasId).getContext('2d');
        if (this.rawChart) this.rawChart.destroy();
        
        this.rawChart = new Chart(ctx, {
            type: 'line',
            data: { labels: [], datasets: [{ label: 'Amplitude', data: [], borderColor: '#000', borderWidth: 1.2, pointRadius: 0, tension: 0 }] },
            options: {
                responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
                interaction: { mode: 'nearest', axis: 'x', intersect: false },
                plugins: { legend: { display: false } },
                scales: {
                    x: { type: 'linear', display: true, grid: { color: '#000000', lineWidth: 1 }, border: { color: '#000000', width: 4 } },
                    y: { type: 'linear', display: true, grid: { color: '#000000', lineWidth: 1 }, border: { color: '#000000', width: 4 } }
                }
            }
        });
    }

    updateRawChart(dataArray, sampleRate, events = []) {
        this.rawChart.options.plugins.eventShading = { events };
        this.rawChart.options.scales.x.title = { display: true, text: 'Time (s)', font: { weight: 'bold' } };
        this.rawChart.options.scales.y.title = { display: true, text: 'µV', font: { weight: 'bold' } };
        this.rawChart.options.scales.x.min = 0;
        this.rawChart.options.scales.x.max = dataArray.length / sampleRate;
        this.rawChart.options.scales.x.grid = { color: '#e5e5e5' };
        this.rawChart.options.scales.y.grid = { color: '#e5e5e5' };
        const MAX_POINTS = 5000;
        let renderedData = dataArray;
        let step = 1;
        if (dataArray.length > MAX_POINTS) {
            step = Math.ceil(dataArray.length / MAX_POINTS);
            renderedData = [];
            for (let i = 0; i < dataArray.length; i += step) {
                renderedData.push({ x: i / sampleRate, y: dataArray[i] });
            }
        } else {
            renderedData = Array.from(dataArray).map((y, i) => ({ x: i / sampleRate, y }));
        }

        this.rawChart.data.datasets[0].data = renderedData;
        this.rawChart.update();
    }

    initAnalysisCharts() {
        this.setupDefaults();
        
        // 1. Overlay Chart
        const ovCtx = document.getElementById('overlayChartCanvas').getContext('2d');
        if (this.overlayChart) this.overlayChart.destroy();
        this.overlayChart = new Chart(ovCtx, {
            type: 'line',
            data: { datasets: [] },
            options: {
                responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'top', labels: { font: { weight: 'bold', size: 14 } } },
                    tooltip: { backgroundColor: '#000', titleFont: { size: 14 }, bodyFont: { size: 14, weight: 'bold' }, cornerRadius: 0 }
                },
                scales: {
                    x: { type: 'linear', display: true, grid: { color: '#ddd', lineWidth: 1 }, border: { color: '#000', width: 4 } },
                    y: { type: 'linear', display: true, grid: { color: '#ddd', lineWidth: 1 }, border: { color: '#000', width: 4 } }
                }
            }
        });

        // 2. Pie Chart
        const pieCtx = document.getElementById('pieChartCanvas').getContext('2d');
        if (this.pieChart) this.pieChart.destroy();
        this.pieChart = new Chart(pieCtx, {
            type: 'pie',
            data: {
                labels: ['Delta', 'Theta', 'Alpha', 'Beta', 'Gamma'],
                datasets: [{ 
                    data: [0,0,0,0,0], 
                    backgroundColor: [this.colors.delta, this.colors.theta, this.colors.alpha, this.colors.beta, this.colors.gamma],
                    borderColor: '#000',
                    borderWidth: 4
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'right', labels: { font: { weight: 'bold', size: 16 } } } }
            }
        });

        // 3. Bar Chart (Relative Power summary)
        const barCtx = document.getElementById('barChartCanvas').getContext('2d');
        if (this.barChart) this.barChart.destroy();
        this.barChart = new Chart(barCtx, {
            type: 'bar',
            data: {
                labels: ['Delta', 'Theta', 'Alpha', 'Beta', 'Gamma'],
                datasets: [{ 
                    label: 'Relative Power (%)',
                    data: [0,0,0,0,0],
                    backgroundColor: [this.colors.delta, this.colors.theta, this.colors.alpha, this.colors.beta, this.colors.gamma],
                    borderColor: '#000',
                    borderWidth: 4
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, max: 100, grid: { color: '#000' }, border: { color: '#000', width: 4 } },
                    x: { grid: { display: false }, border: { color: '#000', width: 4 }, ticks: { font: { size: 14 } } }
                }
            }
        });

        // 4. PSD Chart
        const psdCtx = document.getElementById('psdChartCanvas').getContext('2d');
        if (this.psdChart) this.psdChart.destroy();
        this.psdChart = new Chart(psdCtx, {
            type: 'line',
            data: { datasets: [{ label: 'PSD', data: [], borderColor: '#000', borderWidth: 3, pointRadius: 0, fill: true, backgroundColor: 'rgba(0, 194, 255, 1)' }] },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { type: 'linear', title: { display: true, text: 'Frequency (Hz)', font: { weight: 'bold' } }, grid: { color: '#ddd' }, border: { color: '#000', width: 4 } },
                    y: { type: 'logarithmic', title: { display: true, text: 'Power', font: { weight: 'bold' } }, grid: { color: '#ddd' }, border: { color: '#000', width: 4 } }
                }
            }
        });
    }

    updateAnalysisCharts(bandsData, relativePowers, psd, sampleRate, activeBands = ['delta', 'theta', 'alpha', 'beta', 'gamma']) {
        this.pieChart.data.datasets[0].data = [
            relativePowers.delta, relativePowers.theta, relativePowers.alpha, relativePowers.beta, relativePowers.gamma
        ];
        this.pieChart.update();

        this.barChart.data.datasets[0].data = [
            relativePowers.delta, relativePowers.theta, relativePowers.alpha, relativePowers.beta, relativePowers.gamma
        ];
        this.barChart.update();

        const psdData = Array.from(psd.freqs)
            .map((f, i) => ({ x: f, y: psd.psd[i] }))
            .filter(d => d.x > 0 && d.x <= 50); 
        this.psdChart.data.datasets[0].data = psdData;
        this.psdChart.update();

        this.updateOverlayChartSelective(bandsData, sampleRate, activeBands);
    }

    updateOverlayChartSelective(bandsData, sampleRate, activeBands) {
        const datasets = [];
        const MAX_POINTS = 2000;
        const availableBands = ['delta', 'theta', 'alpha', 'beta', 'gamma'];
        
        availableBands.forEach(band => {
            if (!activeBands.includes(band)) return;
            
            const arr = bandsData[band];
            let renderedData = arr;
            let step = 1;
            if (arr.length > MAX_POINTS) {
                step = Math.ceil(arr.length / MAX_POINTS);
                renderedData = [];
                for (let i = 0; i < arr.length; i += step) {
                    renderedData.push({ x: i / sampleRate, y: arr[i] });
                }
            } else {
                renderedData = Array.from(arr).map((y, i) => ({ x: i / sampleRate, y }));
            }

            datasets.push({
                label: band.toUpperCase(),
                data: renderedData,
                borderColor: this.colors[band],
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.1
            });
        });

        this.overlayChart.data.datasets = datasets;
        this.overlayChart.update();
    }

    initRadarChart(canvasId) {
        this.setupDefaults();
        const ctx = document.getElementById(canvasId).getContext('2d');
        if (this.radarChart) this.radarChart.destroy();

        this.radarChart = new Chart(ctx, {
            type: 'radar',
            data: {
                labels: ['Correlation', 'ANOVA', 'MI', 'CSP Variance', 'LDA Score'],
                datasets: [{
                    label: 'Normalized Feature Strength',
                    data: [0, 0, 0, 0, 0],
                    backgroundColor: 'rgba(0, 194, 255, 0.55)',
                    borderColor: '#000000',
                    pointBackgroundColor: '#000000',
                    borderWidth: 4
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    r: {
                        angleLines: { color: '#000', lineWidth: 2 },
                        grid: { color: '#000', lineWidth: 2 },
                        pointLabels: { font: { size: 14, weight: 'bold' } },
                        ticks: { display: false }, min: 0, max: 100
                    }
                },
                plugins: { legend: { display: false } }
            }
        });
    }

    updateRadarChart(labels, values) {
        this.radarChart.data.labels = labels;
        this.radarChart.data.datasets[0].data = values;
        this.radarChart.update();
    }


    // ---------- Motor imagery lab ----------
    makeERDChart(canvasId) {
        this.setupDefaults();
        const ctx = document.getElementById(canvasId).getContext('2d');
        return new Chart(ctx, {
            type: 'line',
            data: { datasets: [] },
            options: {
                responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'top', labels: { font: { weight: 'bold' } } },
                    tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(1)}%` } },
                    eventShading: { events: [{ onset: 0, duration: 4.1, code: 'TASK' }], vlines: [0], hlines: [{ value: 0, color: '#000', width: 1, dash: [] }] },
                },
                scales: { x: baseScale('Time from cue (s)'), y: { ...baseScale('ERD / ERS (%)') } },
            },
        });
    }

    updateERDChart(chart, times, curves) {
        const colors = { C3: '#FF3B3B', Cz: '#000000', C4: '#00A3FF' };
        const step = Math.max(1, Math.floor(times.length / 400));
        chart.data.datasets = Object.entries(curves).map(([ch, arr]) => {
            const data = [];
            for (let i = 0; i < times.length; i += step) data.push({ x: times[i], y: arr[i] });
            return { label: ch, data, borderColor: colors[ch] || '#888', borderWidth: ch === 'Cz' ? 2 : 3.5, pointRadius: 0, borderDash: ch === 'Cz' ? [5, 4] : [] };
        });
        chart.update();
    }

    makeScatter(canvasId) {
        this.setupDefaults();
        const ctx = document.getElementById(canvasId).getContext('2d');
        return new Chart(ctx, {
            type: 'scatter',
            data: { datasets: [] },
            options: {
                responsive: true, maintainAspectRatio: false, animation: false,
                plugins: { legend: { position: 'top', labels: { font: { weight: 'bold' } } } },
                scales: { x: baseScale('CSP 1 log-var'), y: baseScale('CSP last log-var') },
            },
        });
    }

    updateScatter(chart, features, y, names) {
        const last = features[0].length - 1;
        const mk = (cls, color) => ({
            label: names[cls], backgroundColor: color, borderColor: '#000', borderWidth: 2, pointRadius: 6,
            data: features.map((f, i) => y[i] === cls ? { x: f[0], y: f[last] } : null).filter(Boolean),
        });
        chart.data.datasets = [mk(0, '#00C2FF'), mk(1, '#FF3B3B')];
        chart.update();
    }

    // ---------- Cohort ----------
    makeBenchChart(canvasId) {
        this.setupDefaults();
        const ctx = document.getElementById(canvasId).getContext('2d');
        return new Chart(ctx, {
            type: 'bar',
            data: { labels: [], datasets: [{ label: 'Accuracy', data: [], backgroundColor: [], borderColor: '#000', borderWidth: 1.5 }] },
            options: {
                responsive: true, maintainAspectRatio: false, animation: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: c => `${c.parsed.y.toFixed(1)}%` } },
                    eventShading: { hlines: [] },
                },
                scales: {
                    x: { grid: { display: false }, border: { color: '#000', width: 3 }, ticks: { font: { size: 9 }, maxRotation: 90, autoSkip: true } },
                    y: { min: 0, max: 100, grid: { color: '#e5e5e5' }, border: { color: '#000', width: 3 }, title: { display: true, text: 'CV accuracy (%)', font: { weight: 'bold' } } },
                },
            },
        });
    }

    updateBenchChart(chart, rows, sortByAcc = true) {
        const ok = rows.filter(r => !r.error);
        const ordered = sortByAcc ? ok.slice().sort((a, b) => b.accuracy - a.accuracy) : ok;
        chart.data.labels = ordered.map(r => `S${String(r.subject).padStart(3, '0')}`);
        chart.data.datasets[0].data = ordered.map(r => r.accuracy * 100);
        chart.data.datasets[0].backgroundColor = ordered.map(r => r.significant ? '#00FF94' : '#CFCFCF');
        const chance = ok.length ? ok.reduce((s, r) => s + r.chance, 0) / ok.length : 0;
        const mean = ok.length ? ok.reduce((s, r) => s + r.accuracy, 0) / ok.length : 0;
        chart.options.plugins.eventShading.hlines = ok.length ? [
            { value: 50, color: '#888', width: 1, dash: [2, 3], label: 'theoretical 50%' },
            { value: chance * 100, color: '#FF3B3B', width: 2, label: `p<0.05 chance ${(chance * 100).toFixed(1)}%` },
            { value: mean * 100, color: '#000', width: 2, dash: [], label: `mean ${(mean * 100).toFixed(1)}%`, align: 'left' },
        ] : [];
        chart.update();
    }

    makeHistChart(canvasId) {
        this.setupDefaults();
        const ctx = document.getElementById(canvasId).getContext('2d');
        return new Chart(ctx, {
            type: 'bar',
            data: { labels: [], datasets: [{ data: [], backgroundColor: '#00C2FF', borderColor: '#000', borderWidth: 3, barPercentage: 1, categoryPercentage: 1 }] },
            options: {
                responsive: true, maintainAspectRatio: false, animation: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { display: false }, border: { color: '#000', width: 3 }, title: { display: true, text: 'Accuracy bin (%)', font: { weight: 'bold' } } },
                    y: { beginAtZero: true, grid: { color: '#e5e5e5' }, border: { color: '#000', width: 3 }, ticks: { precision: 0 }, title: { display: true, text: 'Subjects', font: { weight: 'bold' } } },
                },
            },
        });
    }

    updateHistChart(chart, rows) {
        const bins = [];
        for (let b = 30; b < 100; b += 5) bins.push(b);
        const counts = bins.map(() => 0);
        rows.filter(r => !r.error).forEach(r => {
            const a = r.accuracy * 100;
            const i = Math.min(bins.length - 1, Math.max(0, Math.floor((a - 30) / 5)));
            counts[i]++;
        });
        chart.data.labels = bins.map(b => `${b}–${b + 5}`);
        chart.data.datasets[0].data = counts;
        chart.data.datasets[0].backgroundColor = bins.map(b => b >= 65 ? '#00FF94' : b >= 55 ? '#FFD600' : '#CFCFCF');
        chart.update();
    }
}
