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
            data: { labels: [], datasets: [{ label: 'Amplitude', data: [], borderColor: '#00C2FF', borderWidth: 3, pointRadius: 0, tension: 0.1 }] },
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

    updateRawChart(dataArray, sampleRate) {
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
            .filter(d => d.x > 0 && d.x <= 100); 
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
                    backgroundColor: 'rgba(0, 194, 255, 1)', /* Solid block color for net */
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
                        ticks: { display: false, min: 0, max: 100 }
                    }
                },
                plugins: { legend: { display: false } }
            }
        });
    }

    updateRadarChart(featuresObj) {
        const c = Math.min(featuresObj.corr * 100, 100);
        const a = Math.min((featuresObj.anova / 50) * 100, 100);
        const m = Math.min((featuresObj.mi / 2) * 100, 100);
        const csp = Math.min((featuresObj.csp / 100) * 100, 100);
        const lda = Math.min(featuresObj.lda * 100, 100);

        this.radarChart.data.datasets[0].data = [c, a, m, csp, lda];
        this.radarChart.update();
    }
}
