import { AppState } from '../core/state.js';
import { DBManager } from '../storage/indexeddb.js';
import { ChartManager } from './charts.js';
import { BrainInsights } from '../core/brain-insights.js';

class UIController {
    constructor() {
        this.db = new DBManager();
        this.chartManager = new ChartManager();
        this.worker = new Worker('workers/processing.worker.js', { type: 'module' });
        
        // Cache band analysis data to rapidly filter the chart
        this.latestBandsData = null;
        this.latestRelativePowers = null;
        this.latestPsd = null;
        this.latestSampleRate = 256;
        
        this.initDOM();
        this.bindEvents();
        this.initCharts();
        
        this.worker.onmessage = this.handleWorkerMessage.bind(this);
        
        // Ensure UI represents a clean default slate without missing data shapes
        this.log('Cortexa System Boot Sequence Initialized...', 'success');
    }

    initDOM() {
        this.navItems = document.querySelectorAll('.nav-item');
        this.viewSections = document.querySelectorAll('.view-section');
        this.fileInput = document.getElementById('file-input');
        this.uploadZone = document.getElementById('upload-zone');
        this.channelSelect = document.getElementById('channel-select');
        this.sysStatus = document.getElementById('system-status');
        this.logOutput = document.getElementById('log-output');
        
        this.infoBar = document.getElementById('data-info-bar');
        this.infoCh = document.getElementById('info-ch');
        this.infoRate = document.getElementById('info-rate');
        this.infoSamples = document.getElementById('info-samples');

        // Sidebar and Mobile
        this.btnSidebarToggle = document.getElementById('btn-sidebar-toggle');
        this.sidebar = document.getElementById('sidebar');
        this.btnMobileMenu = document.getElementById('btn-mobile-menu');

        // Checkboxes
        this.checkboxes = document.querySelectorAll('#overlay-checkboxes input[type="checkbox"]');
        this.btnAllBands = document.getElementById('btn-all-bands');
        this.btnClearBands = document.getElementById('btn-clear-bands');
    }

    initCharts() {
        this.chartManager.initRawChart('rawChartCanvas');
        this.chartManager.initAnalysisCharts();
        this.chartManager.initRadarChart('radarChartCanvas');
    }

    bindEvents() {
        // Navigation Logic
        this.navItems.forEach(item => {
            item.addEventListener('click', () => {
                this.navItems.forEach(n => n.classList.remove('active'));
                item.classList.add('active');
                
                const viewId = item.dataset.view;
                this.viewSections.forEach(v => v.classList.remove('active'));
                document.getElementById(`view-${viewId}`).classList.add('active');
                
                if (window.innerWidth <= 768) {
                    this.sidebar.classList.remove('mobile-open');
                }
            });
        });

        // Sidebar Toggles
        if (this.btnSidebarToggle) {
            this.btnSidebarToggle.addEventListener('click', () => {
                this.sidebar.classList.toggle('collapsed');
            });
        }
        if (this.btnMobileMenu) {
            this.btnMobileMenu.addEventListener('click', () => {
                this.sidebar.classList.toggle('mobile-open');
            });
        }

        // Upload Logic
        this.uploadZone.addEventListener('click', () => this.fileInput.click());
        this.fileInput.addEventListener('change', (e) => this.handleFileUpload(e.target.files[0]));
        
        document.getElementById('btn-process-bands').addEventListener('click', () => this.processSelectedChannel());
        document.getElementById('btn-extract-features').addEventListener('click', () => this.extractFeatures());
        
        // Channel Logic
        this.channelSelect.addEventListener('change', async (e) => {
            const idx = parseInt(e.target.value);
            if (isNaN(idx)) return;
            this.infoCh.textContent = AppState.metadata.channelNames[idx];
            const data = await this.db.loadChannel(idx);
            if (data && AppState.metadata) {
                this.chartManager.updateRawChart(data, AppState.metadata.sampleRate);
            }
        });

        // Overlay Feature Checkboxes
        this.checkboxes.forEach(chk => {
            chk.addEventListener('change', () => this.refreshOverlayChart());
        });
        
        this.btnAllBands.addEventListener('click', () => {
            this.checkboxes.forEach(c => c.checked = true);
            this.refreshOverlayChart();
        });
        
        this.btnClearBands.addEventListener('click', () => {
             this.checkboxes.forEach(c => c.checked = false);
             this.refreshOverlayChart();
        });
    }

    getActiveBands() {
        const active = [];
        this.checkboxes.forEach(chk => {
            if (chk.checked) active.push(chk.value);
        });
        return active;
    }

    refreshOverlayChart() {
        if (!this.latestBandsData) return;
        const activeBands = this.getActiveBands();
        this.chartManager.updateOverlayChartSelective(this.latestBandsData, this.latestSampleRate, activeBands);
    }

    log(msg, type = 'info') {
        const time = new Date().toLocaleTimeString();
        if(this.logOutput) {
            let label = 'ℹ';
            let msgClass = '';
            if (type === 'success') { label = '✅'; msgClass = 'success'; }
            if (type === 'warn') { label = '⚠'; msgClass = 'warn'; }
            if (type === 'error') { label = '❌'; msgClass = 'error'; }

            const el = document.createElement('div');
            el.className = `log-msg ${msgClass}`;
            el.innerHTML = `<span style="color:#FFF;">[${time}]</span> ${label} ${msg}`;
            
            this.logOutput.appendChild(el);
            this.logOutput.scrollTop = this.logOutput.scrollHeight;
        }
    }

    async handleFileUpload(file) {
        if (!file) return;
        this.sysStatus.textContent = 'PARSING...';
        this.sysStatus.style.background = 'var(--accent-yellow)';
        this.infoCh.textContent = 'PROCESSING...';
        this.infoRate.textContent = 'PROCESSING...';
        this.infoSamples.textContent = 'PROCESSING...';
        
        this.log(`Reading dataset: ${file.name}`, 'info');

        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                let parsed;
                if (file.name.toLowerCase().endsWith('.edf')) {
                    parsed = this.parseEDF(e.target.result);
                } else {
                    parsed = this.parseCSV(e.target.result);
                }
                
                this.log(`Parsed ${parsed.channelNames.length} channels mapping ${parsed.dataset[0].length} vectors.`, 'success');

                await this.db.saveDataset(parsed.channelNames, parsed.sampleRate, parsed.dataset);
                
                AppState.update({
                    metadata: {
                        channelNames: parsed.channelNames,
                        sampleRate: parsed.sampleRate,
                        numSamples: parsed.dataset[0].length,
                        numChannels: parsed.channelNames.length
                    }
                });

                this.onDatasetLoaded();
                this.sysStatus.textContent = 'SYSTEM READY';
                this.sysStatus.style.background = 'var(--accent-green)';
            } catch (err) {
                this.log(`Error: ${err.message}`, 'error');
                this.sysStatus.textContent = 'SYSTEM ERROR';
                this.sysStatus.style.background = 'var(--accent-red)';
            }
        };

        if (file.name.toLowerCase().endsWith('.edf')) reader.readAsArrayBuffer(file);
        else reader.readAsText(file);
    }

    onDatasetLoaded() {
        const meta = AppState.metadata;
        document.getElementById('upload-title').textContent = 'DATASET ACTIVE';
        document.getElementById('upload-subtitle').textContent = `SYSTEM READY FOR TELEMETRY`;
        
        this.infoBar.style.visibility = 'visible';
        this.infoRate.textContent = meta.sampleRate;
        this.infoSamples.textContent = meta.numSamples;

        document.getElementById('dashboard-controls').style.display = 'flex';
        document.getElementById('raw-data-panel').style.display = 'block';

        this.channelSelect.innerHTML = '';
        meta.channelNames.forEach((ch, idx) => {
            const opt = document.createElement('option');
            opt.value = idx;
            opt.textContent = ch;
            this.channelSelect.appendChild(opt);
        });

        this.channelSelect.dispatchEvent(new Event('change'));
    }

    async processSelectedChannel() {
        const idx = parseInt(this.channelSelect.value);
        if (isNaN(idx)) return;
        
        this.sysStatus.textContent = 'PROCESSING BANDS...';
        this.sysStatus.style.background = 'var(--accent-yellow)';
        this.log(`Initiating phase decomposition for Channel: ${AppState.metadata.channelNames[idx]}`, 'info');
        
        const data = await this.db.loadChannel(idx);
        
        document.getElementById('ai-insight-text').textContent = 'PROCESSING...';

        this.worker.postMessage({
            action: 'PROCESS_BANDS',
            id: 'bands_req',
            payload: {
                signal: data,
                sampleRate: AppState.metadata.sampleRate,
                applyBandpass: true
            }
        });
    }

    async extractFeatures() {
        const idx = parseInt(this.channelSelect.value);
        if (isNaN(idx)) return;

        this.sysStatus.textContent = 'SCANNING...';
        this.sysStatus.style.background = 'var(--accent-yellow)';
        this.log(`Extracting global topography intelligence against target Ch${idx}`, 'info');

        document.getElementById('feature-metrics-grid').innerHTML = '<div style="font-weight:bold; grid-column:1 / -1;">PROCESSING METRICS...</div>';
         document.querySelector('#ranking-table tbody').innerHTML = '<tr><td colspan="3" style="text-align:center;">PROCESSING...</td></tr>';

        const meta = AppState.metadata;
        const allData = [];
        for(let i=0; i<meta.numChannels; i++) {
            allData.push(await this.db.loadChannel(i));
        }

        this.worker.postMessage({
            action: 'FEATURE_EXTRACTION',
            id: 'feat_req',
            payload: { dataset: allData, targetChannel: idx }
        });
    }

    createMetricBlock(title, valStr, percentageNum) {
        let color = 'var(--accent-red)'; 
        let status = 'WEAK';
        if (percentageNum > 40) { color = 'var(--accent-yellow)'; status = 'MODERATE'; }
        if (percentageNum > 70) { color = 'var(--accent-green)'; status = 'STRONG'; }

        return `
        <div class="metric-block neo-box">
            <div class="metric-header">
                <div class="metric-name">${title}</div>
                <div class="metric-val" style="color:var(--primary); font-size: 24px;">${valStr}</div>
            </div>
            <div style="display: flex; align-items: center; gap: 12px;">
                <div class="metric-bar-bg" style="flex:1;">
                    <div class="metric-bar-fill" style="width:${percentageNum}%; background:${color}; border-right: 3px solid var(--primary);"></div>
                </div>
                <div class="metric-status" style="color: ${color};">${status}</div>
            </div>
        </div>`;
    }

    handleWorkerMessage(e) {
        const { id, status, result, error } = e.data;
        if (status === 'ERROR') {
            this.log(`Worker Exception: ${error}`, 'error');
            this.sysStatus.textContent = 'SYSTEM FAILED';
            this.sysStatus.style.background = 'var(--accent-red)';
            return;
        }

        if (id === 'bands_req') {
            this.sysStatus.textContent = 'SYSTEM READY';
            this.sysStatus.style.background = 'var(--accent-green)';
            this.log('Signal phase decomposition complete.', 'success');
            
            document.querySelector('[data-view="analysis"]').click();

            const sampleRate = AppState.metadata.sampleRate;
            
            // Cache data for toggle filtering
            this.latestBandsData = result.bands;
            this.latestRelativePowers = result.relativePowers;
            this.latestPsd = result.psd;
            this.latestSampleRate = sampleRate;

            this.chartManager.updateAnalysisCharts(result.bands, result.relativePowers, result.psd, sampleRate, this.getActiveBands());

            const insights = BrainInsights.generateInsights(result.relativePowers);
            const aiPanelText = document.getElementById('ai-insight-text');
            aiPanelText.innerHTML = `
                <div style="margin-bottom:12px; font-weight:900; font-size:18px;">
                    <span class="badge" style="background:#000; color:var(--accent-yellow);">🌟 DOMINANT: ${insights.dominant.toUpperCase()} (${insights.dominantPercentage}%)</span>
                </div>
                <div style="font-size: 20px; font-weight:900; margin-bottom:12px;">⚡ ${insights.insight}</div>
                <div style="font-size: 18px; margin-bottom:12px; color:var(--accent-blue);">⚖ ${insights.comparisonInsight}</div>
                
                <div style="margin-top:16px; color:var(--primary); font-family: var(--font-data); font-weight: bold; background: #fff; padding: 12px; border: 3px solid #000; box-shadow: 2px 2px 0px #000;">
                    🎯 <span style="text-decoration: underline;">TARGET INSIGHT</span>: ${insights.targetInsight}<br>
                    <span style="font-size:13px; font-weight:normal;">🔍 ${insights.secondary || 'NORMAL BASELINE.'}</span>
                </div>
            `;
        }
        else if (id === 'feat_req') {
            this.sysStatus.textContent = 'SYSTEM READY';
            this.sysStatus.style.background = 'var(--accent-green)';
            this.log('Intelligence Scan complete.', 'success');
            
            const targetIdx = parseInt(this.channelSelect.value);
            
            let maxCorr=0, maxAnova=0, maxMi=0, maxCsp=0, maxLda=0;
            let targetFeatures = null;

            result.forEach(f => {
                if (f.channelIndex === targetIdx) targetFeatures = f;
                if(f.corr > maxCorr && f.corr < 0.999) maxCorr = f.corr; 
                if(f.anova > maxAnova) maxAnova = f.anova;
                if(f.mi > maxMi) maxMi = f.mi;
                if(f.csp > maxCsp) maxCsp = f.csp;
                if(f.lda > maxLda) maxLda = f.lda;
            });

            this.chartManager.updateRadarChart(targetFeatures || result[0]);

            const t = targetFeatures || result[0];
            let blocksHTML = '';
            blocksHTML += this.createMetricBlock('Pearson Correl', t.corr.toFixed(4), Math.min(t.corr*100, 100));
            blocksHTML += this.createMetricBlock('ANOVA F-Stat', t.anova.toFixed(2), Math.min((t.anova/50)*100, 100));
            blocksHTML += this.createMetricBlock('Mutual Inf', t.mi.toFixed(4), Math.min((t.mi/2)*100, 100));
            blocksHTML += this.createMetricBlock('CSP Variance', t.csp.toFixed(4), Math.min((t.csp/100)*100, 100));
            blocksHTML += this.createMetricBlock('LDA Score', t.lda.toFixed(4), Math.min(t.lda*100, 100));
            document.getElementById('feature-metrics-grid').innerHTML = blocksHTML;

            const ranked = result.map(f => {
                const normC = maxCorr > 0 ? (f.corr / maxCorr) : 0;
                const normA = maxAnova > 0 ? (f.anova / maxAnova) : 0;
                const score = (normC * 0.6) + (normA * 0.4);
                return { ...f, score };
            }).sort((a,b) => b.score - a.score);

            const tbody = document.querySelector('#ranking-table tbody');
            tbody.innerHTML = '';
            
            const topChannels = ranked.filter(f => f.corr < 0.999 && f.channelIndex !== targetIdx).slice(0, 5);
            
            topChannels.forEach((ch, i) => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>#${i+1}</td>
                    <td style="font-weight:900;">${AppState.metadata.channelNames[ch.channelIndex]}</td>
                    <td>
                        <div style="font-family: var(--font-data); float:left; width: 60px; font-size:16px;">${(ch.score*100).toFixed(0)}%</div>
                        <div style="float:left; width: 120px; height: 20px; border:3px solid #000; background:#fff; margin-left:12px;">
                            <div style="width: ${ch.score*100}%; background: var(--accent-blue); height:100%;"></div>
                        </div>
                    </td>
                `;
                tbody.appendChild(tr);
            });

            document.querySelector('[data-view="results"]').click();
        }
    }

    parseCSV(text) {
        const lines = text.trim().split('\n');
        if (lines.length < 2) throw new Error('CSV is empty');
        const headers = lines[0].split(',').map(h => h.trim());
        const data = [];
        for (let i = 1; i < lines.length; i++) {
            const values = lines[i].split(',').map(v => parseFloat(v.trim()));
            if (values.length === headers.length && values.every(v => !isNaN(v))) data.push(values);
        }
        if (data.length === 0) throw new Error('No valid data rows');
        
        const transposed = headers.map((_, colIdx) => {
            const arr = new Float32Array(data.length);
            for(let r=0; r<data.length; r++) arr[r] = data[r][colIdx];
            return arr;
        });
        
        return { channelNames: headers, dataset: transposed, sampleRate: 256 };
    }

    parseEDF(arrayBuffer) {
        if (!(arrayBuffer instanceof ArrayBuffer)) throw new Error('Invalid EDF');
        const bytes = new Uint8Array(arrayBuffer);
        const dv = new DataView(arrayBuffer);
        
        const readAscii = (s, l) => String.fromCharCode(...bytes.slice(s, s + l)).trim();
        const numSignals = parseInt(readAscii(252, 4), 10);
        const headerBytes = parseInt(readAscii(184, 8), 10);
        const numRecordsRaw = parseInt(readAscii(236, 8), 10);
        const duration = parseFloat(readAscii(244, 8));

        let offset = 256;
        const labels = Array.from({ length: numSignals }, (_, i) => readAscii(offset + i * 16, 16));
        offset += numSignals * 16 + numSignals * 80 + numSignals * 8;

        const physicalMin = Array.from({ length: numSignals }, (_, i) => parseFloat(readAscii(offset + i * 8, 8)) || 0);
        offset += numSignals * 8;
        const physicalMax = Array.from({ length: numSignals }, (_, i) => parseFloat(readAscii(offset + i * 8, 8)) || 1);
        offset += numSignals * 8;
        const digitalMin = Array.from({ length: numSignals }, (_, i) => parseFloat(readAscii(offset + i * 8, 8)) || -32768);
        offset += numSignals * 8;
        const digitalMax = Array.from({ length: numSignals }, (_, i) => parseFloat(readAscii(offset + i * 8, 8)) || 32767);
        offset += numSignals * 8 + numSignals * 80;

        const samplesPerRecord = Array.from({ length: numSignals }, (_, i) => parseInt(readAscii(offset + i * 8, 8), 10) || 0);
        const dataOffset = Number.isFinite(headerBytes) && headerBytes > 0 ? headerBytes : 256 + numSignals * 256;
        const bytesPerRecord = samplesPerRecord.reduce((sum, n) => sum + n, 0) * 2;
        
        let numRecords = Number.isFinite(numRecordsRaw) && numRecordsRaw > 0 ? numRecordsRaw : Math.floor((bytes.length - dataOffset) / bytesPerRecord);

        const channelMap = new Map();
        for (let idx = 0; idx < numSignals; idx++) {
            if (!/annotation/i.test(labels[idx])) {
                channelMap.set(idx, { label: labels[idx], data: new Float32Array(numRecords * samplesPerRecord[idx]), index: 0 });
            }
        }

        let ptr = dataOffset;
        for (let rec = 0; rec < numRecords; rec++) {
            for (let sig = 0; sig < numSignals; sig++) {
                const n = samplesPerRecord[sig];
                const keep = channelMap.get(sig);
                const dRange = digitalMax[sig] - digitalMin[sig];
                const pRange = physicalMax[sig] - physicalMin[sig];

                for (let s = 0; s < n; s++) {
                    if (ptr + 2 > dv.byteLength) break;
                    const digital = dv.getInt16(ptr, true);
                    ptr += 2;
                    if (keep) {
                        keep.data[keep.index++] = dRange !== 0 ? ((digital - digitalMin[sig]) / dRange) * pRange + physicalMin[sig] : digital;
                    }
                }
            }
        }

        const finalChannels = Array.from(channelMap.values());
        const sampleRate = duration > 0 ? Math.max(1, Math.round((samplesPerRecord[channelMap.keys().next().value] || 256) / duration)) : 256;

        return {
            channelNames: finalChannels.map(ch => ch.label),
            dataset: finalChannels.map(ch => ch.data.subarray(0, ch.index)), 
            sampleRate
        };
    }
}

document.addEventListener('DOMContentLoaded', () => window.app = new UIController());
