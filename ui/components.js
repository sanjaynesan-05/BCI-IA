import { AppState } from '../core/state.js';
import { DBManager } from '../storage/indexeddb.js';
import { ChartManager } from './charts.js';
import { BrainInsights } from '../core/brain-insights.js';
import { parseEDF, parseRunInfo, RUN_PROTOCOL, TASK_GROUPS } from '../core/edf.js';
import { MOTOR_CHANNELS } from '../core/bci.js';
import { drawTopomap } from './topomap.js';
import { drawSpectrogram } from './spectrogram.js';

const pad3 = n => String(n).padStart(3, '0');
const pad2 = n => String(n).padStart(2, '0');
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class UIController {
    constructor() {
        this.db = new DBManager();
        this.chartManager = new ChartManager();
        this.worker = new Worker('workers/processing.worker.js', { type: 'module' });
        this.bciWorker = this.createBciWorker();
        this.worker.onmessage = e => this.onWorkerMessage(e);
        this.pending = new Map();
        this.reqSeq = 0;

        this.library = new Map();      // "S001R04" -> File
        this.subjects = new Map();     // 1 -> Map(run -> File)
        this.activeRun = null;         // parsed run in memory
        this.activeKey = null;
        this.latestBandsData = null;
        this.latestSampleRate = 160;
        this.redrawers = new Map();    // canvas-based renders to repeat on resize / view change
        this.benchRows = [];

        this.initDOM();
        this.bindEvents();
        this.initCharts();
        this.log('Cortexa System Boot Sequence Initialized...', 'success');
        this.renderIcons();
        this.restoreSession();
    }

    // ------------------------------------------------------------------ infra
    createBciWorker() {
        const w = new Worker('workers/bci.worker.js', { type: 'module' });
        w.onmessage = e => this.onWorkerMessage(e);
        return w;
    }

    callWorker(worker, action, payload, { onProgress, transfer = [] } = {}) {
        const id = `${action}_${++this.reqSeq}`;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject, onProgress });
            worker.postMessage({ action, id, payload }, transfer);
        });
    }

    onWorkerMessage(e) {
        const { id, status, result, error, progress, message, partial } = e.data;
        const req = this.pending.get(id);
        if (!req) return;
        if (status === 'PROGRESS') {
            this.setProgress(progress);
            req.onProgress?.(progress, message, partial);
            return;
        }
        this.pending.delete(id);
        this.setProgress(null);
        if (status === 'ERROR') req.reject(new Error(error));
        else req.resolve(result);
    }

    setProgress(p) {
        this.progressFill.style.width = p === null || p === undefined ? '0' : `${Math.round(p * 100)}%`;
    }

    setStatus(text, tone = 'ready') {
        const bg = { ready: 'var(--accent-green)', busy: 'var(--accent-yellow)', error: 'var(--accent-red)', idle: '#fff' }[tone];
        this.sysStatus.textContent = text;
        this.sysStatus.style.background = bg;
    }

    renderIcons() {
        if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 3 } });
    }

    registerRedraw(key, fn) {
        this.redrawers.set(key, fn);
        fn();
    }

    redrawAll() {
        for (const fn of this.redrawers.values()) {
            try { fn(); } catch (err) { console.warn(err); }
        }
    }

    // ------------------------------------------------------------------ DOM
    initDOM() {
        const $ = id => document.getElementById(id);
        this.navItems = document.querySelectorAll('.nav-item');
        this.viewSections = document.querySelectorAll('.view-section');
        this.fileInput = $('file-input');
        this.folderInput = $('folder-input');
        this.uploadZone = $('upload-zone');
        this.channelSelect = $('channel-select');
        this.sysStatus = $('system-status');
        this.logOutput = $('log-output');
        this.progressFill = $('global-progress-fill');
        this.infoBar = $('data-info-bar');
        this.infoRun = $('info-run');
        this.infoCh = $('info-ch');
        this.infoRate = $('info-rate');
        this.infoSamples = $('info-samples');
        this.btnSidebarToggle = $('btn-sidebar-toggle');
        this.sidebar = $('sidebar');
        this.btnMobileMenu = $('btn-mobile-menu');
        this.checkboxes = document.querySelectorAll('#overlay-checkboxes input[type="checkbox"]');
        this.btnAllBands = $('btn-all-bands');
        this.btnClearBands = $('btn-clear-bands');
        this.subjectSelect = $('subject-select');
        this.runGrid = $('run-grid');
        this.runBanner = $('run-banner');
        this.labTask = $('lab-task');
        this.benchTask = $('bench-task');
    }

    initCharts() {
        this.chartManager.initRawChart('rawChartCanvas');
        this.chartManager.initAnalysisCharts();
        this.chartManager.initRadarChart('radarChartCanvas');
        this.erdT1Chart = this.chartManager.makeERDChart('erdT1Canvas');
        this.erdT2Chart = this.chartManager.makeERDChart('erdT2Canvas');
        this.scatterChart = this.chartManager.makeScatter('decScatterCanvas');
        this.benchChart = this.chartManager.makeBenchChart('benchChartCanvas');
        this.histChart = this.chartManager.makeHistChart('benchHistCanvas');
    }

    showView(viewId) {
        this.navItems.forEach(n => n.classList.toggle('active', n.dataset.view === viewId));
        this.viewSections.forEach(v => v.classList.toggle('active', v.id === `view-${viewId}`));
        if (window.innerWidth <= 768) this.sidebar.classList.remove('mobile-open');
        AppState.update({ currentView: viewId });
        requestAnimationFrame(() => this.redrawAll());
    }

    bindEvents() {
        this.navItems.forEach(item => item.addEventListener('click', () => this.showView(item.dataset.view)));
        this.btnSidebarToggle?.addEventListener('click', () => this.sidebar.classList.toggle('collapsed'));
        this.btnMobileMenu?.addEventListener('click', () => this.sidebar.classList.toggle('mobile-open'));
        let resizeTimer;
        window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => this.redrawAll(), 150); });

        // Loading
        document.getElementById('btn-open-folder').addEventListener('click', e => { e.stopPropagation(); this.folderInput.click(); });
        document.getElementById('btn-open-files').addEventListener('click', e => { e.stopPropagation(); this.fileInput.click(); });
        this.uploadZone.addEventListener('click', () => this.fileInput.click());
        this.fileInput.addEventListener('change', e => { this.handleFiles(Array.from(e.target.files)); e.target.value = ''; });
        this.folderInput.addEventListener('change', e => { this.handleFiles(Array.from(e.target.files), true); e.target.value = ''; });
        ['dragenter', 'dragover'].forEach(t => this.uploadZone.addEventListener(t, e => { e.preventDefault(); this.uploadZone.classList.add('dragging'); }));
        ['dragleave', 'drop'].forEach(t => this.uploadZone.addEventListener(t, e => { e.preventDefault(); this.uploadZone.classList.remove('dragging'); }));
        this.uploadZone.addEventListener('drop', e => this.handleFiles(Array.from(e.dataTransfer.files)));

        // Browser
        this.subjectSelect.addEventListener('change', () => this.renderRunGrid());
        document.getElementById('btn-prev-subject').addEventListener('click', () => this.stepSubject(-1));
        document.getElementById('btn-next-subject').addEventListener('click', () => this.stepSubject(1));

        // Telemetry
        document.getElementById('btn-process-bands').addEventListener('click', () => this.processSelectedChannel());
        document.getElementById('btn-extract-features').addEventListener('click', () => this.extractFeatures());
        document.getElementById('btn-goto-lab').addEventListener('click', () => this.showView('lab'));
        this.channelSelect.addEventListener('change', () => this.onChannelChange());

        // Band overlay
        this.checkboxes.forEach(chk => chk.addEventListener('change', () => this.refreshOverlayChart()));
        this.btnAllBands.addEventListener('click', () => { this.checkboxes.forEach(c => c.checked = true); this.refreshOverlayChart(); });
        this.btnClearBands.addEventListener('click', () => { this.checkboxes.forEach(c => c.checked = false); this.refreshOverlayChart(); });

        // Lab
        this.labTask.addEventListener('change', () => this.updateLabSource());
        document.getElementById('btn-run-erd').addEventListener('click', () => this.runERD());
        document.getElementById('btn-run-decoder').addEventListener('click', () => this.runDecoder());

        // Cohort
        document.getElementById('btn-run-bench').addEventListener('click', () => this.runBenchmark());
        document.getElementById('btn-stop-bench').addEventListener('click', () => this.stopBenchmark());
        document.getElementById('btn-export-bench').addEventListener('click', () => this.exportBenchmark());
    }

    getActiveBands() {
        return Array.from(this.checkboxes).filter(c => c.checked).map(c => c.value);
    }

    refreshOverlayChart() {
        if (!this.latestBandsData) return;
        this.chartManager.updateOverlayChartSelective(this.latestBandsData, this.latestSampleRate, this.getActiveBands());
    }

    log(msg, type = 'info') {
        if (!this.logOutput) return;
        const time = new Date().toLocaleTimeString();
        const icon = { success: 'circle-check', warn: 'triangle-alert', error: 'circle-x' }[type] || 'info';
        const el = document.createElement('div');
        el.className = `log-msg ${type === 'info' ? '' : type}`;
        el.innerHTML = `<span style="color:#FFF;">[${time}]</span> <i data-lucide="${icon}" style="width:14px; height:14px; margin-right:4px;"></i> ${escapeHtml(msg)}`;
        this.logOutput.appendChild(el);
        this.logOutput.scrollTop = this.logOutput.scrollHeight;
        this.renderIcons();
    }

    // ------------------------------------------------------------------ library
    async handleFiles(files, fromFolder = false) {
        if (!files.length) return;
        const edfRuns = [], other = [];
        for (const f of files) {
            const info = parseRunInfo(f.name);
            if (info) edfRuns.push([info, f]);
            else if (/\.(edf|csv|txt)$/i.test(f.name) && !fromFolder) other.push(f);
        }
        if (edfRuns.length) {
            for (const [info, f] of edfRuns) {
                this.library.set(info.key, f);
                if (!this.subjects.has(info.subject)) this.subjects.set(info.subject, new Map());
                this.subjects.get(info.subject).set(info.run, f);
            }
            this.log(`Indexed ${edfRuns.length} EEG runs across ${new Set(edfRuns.map(([i]) => i.subject)).size} subjects (library: ${this.library.size} runs).`, 'success');
            this.renderBrowser();
            const [firstInfo, firstFile] = edfRuns.find(([i]) => i.run === 4) || edfRuns[0];
            if (!this.activeRun || fromFolder) {
                this.subjectSelect.value = String(firstInfo.subject);
                this.renderRunGrid();
                await this.loadFile(firstFile);
            }
        } else if (fromFolder) {
            this.log('No PhysioNet-style SxxxRyy.edf files found in that folder.', 'warn');
        }
        if (other.length) await this.loadFile(other[0]);
    }

    renderBrowser() {
        const panel = document.getElementById('browser-panel');
        panel.style.display = 'flex';
        const ids = Array.from(this.subjects.keys()).sort((a, b) => a - b);
        const current = this.subjectSelect.value;
        this.subjectSelect.innerHTML = ids.map(s => `<option value="${s}">Subject S${pad3(s)} · ${this.subjects.get(s).size} runs</option>`).join('');
        if (current && this.subjects.has(Number(current))) this.subjectSelect.value = current;
        document.getElementById('library-summary').textContent = `${ids.length} subjects · ${this.library.size} runs indexed (read on demand)`;
        document.getElementById('bench-to').value = ids.length ? ids[ids.length - 1] : 109;
        document.getElementById('bench-from').value = ids.length ? ids[0] : 1;
        this.uploadZone.classList.add('compact');
        this.renderRunGrid();
    }

    stepSubject(dir) {
        const opts = Array.from(this.subjectSelect.options);
        const i = opts.findIndex(o => o.value === this.subjectSelect.value);
        const next = opts[Math.max(0, Math.min(opts.length - 1, i + dir))];
        if (!next) return;
        this.subjectSelect.value = next.value;
        this.renderRunGrid();
        const runs = this.subjects.get(Number(next.value));
        const keepRun = this.activeRun?.info?.run;
        const f = (keepRun && runs.get(keepRun)) || runs.values().next().value;
        if (f) this.loadFile(f);
    }

    renderRunGrid() {
        const subj = Number(this.subjectSelect.value);
        const runs = this.subjects.get(subj) || new Map();
        this.runGrid.innerHTML = '';
        for (let r = 1; r <= 14; r++) {
            const proto = RUN_PROTOCOL[r];
            const file = runs.get(r);
            const key = `S${pad3(subj)}R${pad2(r)}`;
            const tile = document.createElement('div');
            tile.className = `run-tile ${proto.kind} ${file ? '' : 'missing'} ${key === this.activeKey ? 'active' : ''}`;
            tile.innerHTML = `<div class="rt-num">R${pad2(r)}</div><div class="rt-label">${escapeHtml(proto.label)}</div>`;
            tile.title = proto.T1 ? `T1 = ${proto.T1}, T2 = ${proto.T2}` : proto.label;
            if (file) tile.addEventListener('click', () => this.loadFile(file));
            this.runGrid.appendChild(tile);
        }
    }

    async loadFile(file) {
        this.setStatus('PARSING...', 'busy');
        this.log(`Reading dataset: ${file.name}`);
        try {
            let parsed;
            if (/\.edf$/i.test(file.name)) {
                parsed = parseEDF(await file.arrayBuffer(), file.name);
            } else {
                parsed = this.parseCSV(await file.text());
                parsed.events = [];
                parsed.info = null;
            }
            parsed.fileName = file.name;
            this.setActiveRun(parsed);
            this.db.saveDataset(parsed.channelNames, parsed.sampleRate, parsed.dataset, {
                events: parsed.events, info: parsed.info, fileName: file.name,
            }).catch(err => this.log(`IndexedDB persist failed: ${err.message}`, 'warn'));
        } catch (err) {
            console.error(err);
            this.log(`Error: ${err.message}`, 'error');
            this.setStatus('SYSTEM ERROR', 'error');
        }
    }

    async restoreSession() {
        try {
            const meta = await this.db.loadMetadata();
            if (!meta || !meta.channelNames?.length) return;
            const dataset = await this.db.loadAllChannels();
            if (dataset.length !== meta.numChannels || dataset.some(d => !d)) return;
            if (this.activeRun) return; // user already loaded something
            this.setActiveRun({ ...meta, dataset, events: meta.events || [], info: meta.info || null });
            this.log(`Restored last session (${meta.fileName || 'dataset'}) from IndexedDB — works fully offline.`, 'success');
        } catch (err) {
            console.warn('restore failed', err);
        }
    }

    setActiveRun(run) {
        this.activeRun = run;
        this.activeKey = run.info?.key || null;
        AppState.update({
            metadata: { channelNames: run.channelNames, sampleRate: run.sampleRate, numSamples: run.dataset[0].length, numChannels: run.channelNames.length },
        });
        const counts = { T0: 0, T1: 0, T2: 0 };
        run.events.forEach(e => { if (e.code in counts) counts[e.code]++; });
        this.log(`Parsed ${run.channelNames.length} channels × ${run.dataset[0].length} samples @ ${run.sampleRate} Hz, ${run.events.length} annotations.`, 'success');

        document.getElementById('upload-title').textContent = 'DATASET ACTIVE';
        document.getElementById('upload-subtitle').textContent = this.library.size ? 'ADD MORE FILES OR SWITCH RUNS BELOW' : 'SYSTEM READY FOR TELEMETRY';
        this.infoBar.style.visibility = 'visible';
        this.infoRun.textContent = run.info?.key || (run.fileName || 'custom').slice(0, 18);
        this.infoRate.textContent = run.sampleRate;
        this.infoSamples.textContent = run.dataset[0].length;
        document.getElementById('dashboard-controls').style.display = 'flex';
        document.getElementById('raw-data-panel').style.display = 'flex';
        document.getElementById('spectrogram-panel').style.display = 'flex';

        // Banner
        const i = run.info;
        this.runBanner.style.display = 'flex';
        this.runBanner.innerHTML = i ? `
            <span class="badge" style="background:#000;color:#fff;">S${pad3(i.subject)} · R${pad2(i.run)}</span>
            <span>${escapeHtml(i.label)}</span>
            ${i.T1 ? `<span class="badge" style="background:var(--accent-blue);">T1 = ${escapeHtml(i.T1)} × ${counts.T1}</span>
                       <span class="badge" style="background:var(--accent-red);color:#fff;">T2 = ${escapeHtml(i.T2)} × ${counts.T2}</span>` : ''}
            <span class="badge" style="background:#fff;">REST × ${counts.T0}</span>
            <span class="hint">${run.duration ? run.duration.toFixed(0) + ' s' : ''} · ${escapeHtml(run.startDate || '')}</span>`
            : `<span class="badge" style="background:#000;color:#fff;">${escapeHtml(run.fileName || 'Dataset')}</span><span>${run.events.length ? run.events.length + ' annotations' : 'No event annotations'}</span>`;

        const legend = document.getElementById('event-legend');
        legend.innerHTML = i?.T1 ? `<span><i class="dot" style="background:rgba(0,194,255,.5)"></i>T1 ${escapeHtml(i.T1)}</span><span><i class="dot" style="background:rgba(255,59,59,.5)"></i>T2 ${escapeHtml(i.T2)}</span>` : '';

        // Channels: default to C3 where available (motor cortex)
        this.channelSelect.innerHTML = run.channelNames.map((ch, idx) => `<option value="${idx}">${escapeHtml(ch)}</option>`).join('');
        const c3 = run.channelNames.indexOf('C3');
        this.channelSelect.value = String(c3 >= 0 ? c3 : 0);
        this.onChannelChange();

        // Reset derived state
        this.latestBandsData = null;
        this.featureCache = null;
        if (i?.task && TASK_GROUPS[i.task]) {
            this.labTask.value = i.task;
            this.benchTask.value = i.task;
        }
        this.updateLabSource();
        this.renderRunGrid();
        this.setStatus('SYSTEM READY');
    }

    onChannelChange() {
        const idx = parseInt(this.channelSelect.value, 10);
        if (!this.activeRun || isNaN(idx)) return;
        const run = this.activeRun;
        this.infoCh.textContent = run.channelNames[idx];
        this.chartManager.updateRawChart(run.dataset[idx], run.sampleRate, run.events);
        const signal = run.dataset[idx].slice();
        this.callWorker(this.worker, 'SPECTROGRAM', { signal, sampleRate: run.sampleRate }, { transfer: [signal.buffer] })
            .then(spec => this.registerRedraw('spectrogram', () =>
                drawSpectrogram(document.getElementById('spectrogramCanvas'), spec, run.events, { duration: run.dataset[idx].length / run.sampleRate })))
            .catch(err => this.log(`Spectrogram failed: ${err.message}`, 'error'));
    }

    // ------------------------------------------------------------------ Brain states
    async processSelectedChannel() {
        const idx = parseInt(this.channelSelect.value, 10);
        const run = this.activeRun;
        if (!run || isNaN(idx)) return;
        this.setStatus('PROCESSING BANDS...', 'busy');
        this.log(`Initiating phase decomposition for Channel: ${run.channelNames[idx]}`);
        document.getElementById('ai-insight-text').textContent = 'PROCESSING...';
        try {
            const result = await this.callWorker(this.worker, 'PROCESS_BANDS', { signal: run.dataset[idx], sampleRate: run.sampleRate });
            this.log('Signal phase decomposition complete.', 'success');
            this.showView('analysis');
            this.latestBandsData = result.bands;
            this.latestSampleRate = run.sampleRate;
            this.chartManager.updateAnalysisCharts(result.bands, result.relativePowers, result.psd, run.sampleRate, this.getActiveBands());
            this.renderInsights(BrainInsights.generateInsights(result.relativePowers, result.psd, { channel: run.channelNames[idx], run: run.info }));
            this.setStatus('MAPPING SCALP...', 'busy');
            await this.computeTopography();
            this.setStatus('SYSTEM READY');
        } catch (err) {
            this.log(`Worker Exception: ${err.message}`, 'error');
            this.setStatus('SYSTEM FAILED', 'error');
        }
    }

    renderInsights(ins) {
        const el = document.getElementById('ai-insight-text');
        el.innerHTML = `
            <div style="margin-bottom:12px;">
                <span class="badge" style="background:#000; color:var(--accent-yellow); display:inline-flex; align-items:center; gap:8px;">
                    <i data-lucide="award" style="width:16px; height:16px;"></i> LEADING BAND: ${ins.dominant.toUpperCase()} (${ins.dominantPercentage}%)
                </span>
            </div>
            <div style="font-size:20px; font-weight:900; margin-bottom:10px; display:flex; align-items:center; gap:12px;"><i data-lucide="zap"></i> ${escapeHtml(ins.insight)}</div>
            <div style="font-size:15px; margin-bottom:10px; display:flex; align-items:center; gap:12px;"><i data-lucide="scale"></i> ${escapeHtml(ins.comparisonInsight)}</div>
            <div class="callout" style="margin-top:12px;">
                <div style="display:flex; align-items:flex-start; gap:8px; margin-bottom:6px;"><i data-lucide="target" style="width:18px;height:18px;flex:none;margin-top:3px;"></i> <span><span style="text-decoration:underline;">TARGET INSIGHT</span>: ${escapeHtml(ins.targetInsight)}</span></div>
                <div style="display:flex; align-items:flex-start; gap:8px; font-size:13px; font-weight:600;"><i data-lucide="search" style="width:14px;height:14px;flex:none;margin-top:2px;"></i> <span>${escapeHtml(ins.secondary)}</span></div>
            </div>
            <div class="insight-metrics">${ins.metrics.map(m => `
                <div class="insight-metric"><div class="im-name">${escapeHtml(m.name)}</div><div class="im-val">${escapeHtml(m.value)}</div><div class="im-note">${escapeHtml(m.note)}</div></div>`).join('')}
            </div>`;
        this.renderIcons();
    }

    async computeTopography() {
        const run = this.activeRun;
        const status = document.getElementById('topo-status');
        status.textContent = 'Computing Welch PSD for every channel...';
        const topo = await this.callWorker(this.worker, 'TOPO_POWER', { dataset: run.dataset, sampleRate: run.sampleRate });
        const canvases = document.querySelectorAll('#topo-band-row canvas');
        this.registerRedraw('topo-bands', () => canvases.forEach(c => {
            const band = c.dataset.band;
            drawTopomap(c, { values: topo[band], channelNames: run.channelNames, cmap: 'sequential', title: band.toUpperCase(), unit: '%', highlight: [run.channelNames[parseInt(this.channelSelect.value, 10)]] });
        }));
        const alphaMax = run.channelNames[topo.alpha.indexOf(Math.max(...topo.alpha))];
        status.textContent = `Alpha is strongest at ${alphaMax}. Posterior alpha (O1/Oz/O2) is typical of relaxed wakefulness, and strongest with eyes closed (R02).`;
        this.log(`Scalp topography computed for ${run.channelNames.length} channels.`, 'success');
    }

    // ------------------------------------------------------------------ Intelligence
    async extractFeatures() {
        const idx = parseInt(this.channelSelect.value, 10);
        const run = this.activeRun;
        if (!run || isNaN(idx)) return;
        this.setStatus('SCANNING...', 'busy');
        this.log(`Extracting cross-channel features against target ${run.channelNames[idx]}`);
        document.getElementById('feature-metrics-grid').innerHTML = '<div style="font-weight:bold; grid-column:1 / -1;">PROCESSING METRICS...</div>';
        document.querySelector('#ranking-table tbody').innerHTML = '<tr><td colspan="3" style="text-align:center;">PROCESSING...</td></tr>';
        try {
            const result = await this.callWorker(this.worker, 'FEATURE_EXTRACTION', {
                dataset: run.dataset, targetChannel: idx, sampleRate: run.sampleRate, events: run.events,
            }, { onProgress: p => this.setStatus(`SCANNING ${Math.round(p * 100)}%`, 'busy') });
            this.renderFeatures(result, idx);
            this.log('Intelligence Scan complete.', 'success');
            this.setStatus('SYSTEM READY');
        } catch (err) {
            this.log(`Worker Exception: ${err.message}`, 'error');
            this.setStatus('SYSTEM FAILED', 'error');
        }
    }

    createMetricBlock(title, valStr, percentageNum, caption = '', verdict = null) {
        let color = 'var(--accent-red)', status = 'WEAK';
        if (percentageNum > 40) { color = 'var(--accent-yellow)'; status = 'MODERATE'; }
        if (percentageNum > 70) { color = 'var(--accent-green)'; status = 'STRONG'; }
        if (verdict) ({ color, status } = verdict);
        return `
        <div class="metric-block neo-box">
            <div class="metric-header">
                <div class="metric-name">${title}</div>
                <div class="metric-val" style="color:var(--primary); font-size: 22px;">${valStr}</div>
            </div>
            <div style="display:flex; align-items:center; gap:12px;">
                <div class="metric-bar-bg" style="flex:1;"><div class="metric-bar-fill" style="width:${Math.max(0, Math.min(100, percentageNum))}%; background:${color}; border-right:3px solid var(--primary);"></div></div>
                <div class="metric-status" style="color:${color};">${status}</div>
            </div>
            ${caption ? `<div class="hint" style="margin-top:6px;">${caption}</div>` : ''}
        </div>`;
    }

    renderFeatures(result, targetIdx) {
        const run = this.activeRun;
        const names = run.channelNames;
        const t = result.find(f => f.channelIndex === targetIdx) || result[0];
        const eventsMode = t.mode === 'events';
        const others = result.filter(f => f.channelIndex !== targetIdx);
        const max = key => Math.max(...result.map(f => f[key]), 1e-12);
        const rank = (key, v) => result.filter(f => f[key] > v).length + 1;

        document.getElementById('feature-mode').textContent = eventsMode
            ? 'ANOVA: mu-band (8–13 Hz) log power per cue epoch, Rest vs T1 vs T2'
            : 'No cue annotations: ANOVA tests stationarity of 1 s power across 8 segments';

        const pFmt = p => p < 1e-4 ? p.toExponential(1) : p.toFixed(4);
        let html = '';
        html += this.createMetricBlock(eventsMode ? 'Task ANOVA F' : 'Stationarity F', t.anova.toFixed(2), (t.etaSq / max('etaSq')) * 100,
            `p = ${pFmt(t.anovaP)} · η² = ${t.etaSq.toFixed(3)} · rank ${rank('etaSq', t.etaSq)}/${result.length}`,
            t.anovaP < 0.01 ? { color: 'var(--accent-green)', status: 'p<.01' }
                : t.anovaP < 0.05 ? { color: 'var(--accent-yellow)', status: 'p<.05' }
                    : { color: 'var(--accent-red)', status: 'N.S.' });
        if (eventsMode) html += this.createMetricBlock('Fisher T1 vs T2', t.fisher.toFixed(3), (t.fisher / max('fisher')) * 100, `rank ${rank('fisher', t.fisher)}/${result.length} channels`);
        const meanCorr = others.reduce((s, f) => s + Math.abs(f.corr), 0) / Math.max(others.length, 1);
        html += this.createMetricBlock('Mean |r| to others', meanCorr.toFixed(3), meanCorr * 100, 'volume conduction / shared reference');
        const meanMi = others.reduce((s, f) => s + f.mi, 0) / Math.max(others.length, 1);
        html += this.createMetricBlock('Mean mutual info', meanMi.toFixed(3) + ' nats', (meanMi / Math.max(...others.map(f => f.mi), 1e-9)) * 100, '16-bin histogram estimator');
        html += this.createMetricBlock('Signal log10 var', t.logVar.toFixed(2), (1 - (rank('logVar', t.logVar) - 1) / result.length) * 100, `rank ${rank('logVar', t.logVar)}/${result.length} by power`,
            { color: '#000', status: 'INFO' });
        document.getElementById('feature-metrics-grid').innerHTML = html;

        // Radar: target channel relative to the best channel per metric
        const labels = eventsMode ? ['Task η²', 'Fisher T1/T2', 'Power', 'Mean |r|', 'Mean MI'] : ['Stationarity η²', 'Power', 'Mean |r|', 'Mean MI'];
        const sigLog = result.map(f => f.logVar);
        const powerNorm = (t.logVar - Math.min(...sigLog)) / ((Math.max(...sigLog) - Math.min(...sigLog)) || 1);
        const vals = eventsMode
            ? [t.etaSq / max('etaSq'), t.fisher / max('fisher'), powerNorm, meanCorr, meanMi / Math.max(...others.map(f => f.mi), 1e-9)]
            : [t.etaSq / max('etaSq'), powerNorm, meanCorr, meanMi / Math.max(...others.map(f => f.mi), 1e-9)];
        this.chartManager.updateRadarChart(labels, vals.map(v => Math.max(0, Math.min(100, v * 100))));

        // Topomap of separability
        const key = eventsMode ? 'etaSq' : 'corr';
        const topoVals = result.map(f => eventsMode ? f.etaSq : Math.abs(f.corr));
        this.registerRedraw('sep-topo', () => drawTopomap(document.getElementById('separabilityTopo'), {
            values: topoVals, channelNames: names, cmap: 'sequential',
            title: eventsMode ? 'TASK EFFECT SIZE η² (MU POWER)' : `|CORRELATION| WITH ${names[targetIdx]}`, highlight: [names[targetIdx]],
        }));

        // Ranking
        if (result.length < 2) return this.showView('results');
        const sorted = result.slice().sort((a, b) => (eventsMode ? b.etaSq - a.etaSq : Math.abs(b.corr) - Math.abs(a.corr)))
            .filter(f => eventsMode || f.channelIndex !== targetIdx).slice(0, 8);
        document.getElementById('ranking-title').textContent = eventsMode ? 'MOST TASK-RESPONSIVE CHANNELS (MU POWER ANOVA)' : `CHANNELS MOST CORRELATED WITH ${names[targetIdx]}`;
        document.getElementById('ranking-metric').textContent = eventsMode ? 'η² · p-value' : '|r|';
        const top = eventsMode ? sorted[0].etaSq : Math.abs(sorted[0].corr);
        document.querySelector('#ranking-table tbody').innerHTML = sorted.map((f, i) => {
            const v = eventsMode ? f.etaSq : Math.abs(f.corr);
            return `<tr>
                <td>#${i + 1}</td>
                <td style="font-weight:900;">${escapeHtml(names[f.channelIndex])}</td>
                <td><div style="display:flex; align-items:center; gap:12px;">
                    <div style="font-family:var(--font-data); width:150px; font-size:14px;">${v.toFixed(3)}${eventsMode ? ` · p=${pFmt(f.anovaP)}` : ''}</div>
                    <div style="flex:1; max-width:200px; height:18px; border:3px solid #000; background:#fff;"><div style="width:${(v / (top || 1)) * 100}%; background:var(--accent-blue); height:100%;"></div></div>
                </div></td></tr>`;
        }).join('');
        this.showView('results');
    }

    // ------------------------------------------------------------------ Motor imagery lab
    groupFiles(subject, group) {
        const runs = this.subjects.get(subject);
        if (!runs) return [];
        return TASK_GROUPS[group].runs.map(r => runs.get(r)).filter(Boolean);
    }

    /** Files for the active subject's task group, or the active run itself if no library is open. */
    labInputs() {
        const group = this.labTask.value;
        const subj = this.activeRun?.info?.subject;
        const files = subj ? this.groupFiles(subj, group) : [];
        if (files.length) return { files, desc: `S${pad3(subj)} · ${files.map(f => f.name.slice(4, 7)).join(' + ')}` };
        if (this.activeRun && this.activeRun.events.some(e => e.code === 'T1')) {
            const r = this.activeRun;
            return { runs: [{ dataset: r.dataset, channelNames: r.channelNames, sampleRate: r.sampleRate, events: r.events }], desc: `${r.fileName || 'active run'} only` };
        }
        return null;
    }

    updateLabSource() {
        const src = this.labInputs();
        document.getElementById('lab-source').textContent = src ? `Data: ${src.desc}` : 'Load a motor task run (or the dataset folder) first.';
        const proto = RUN_PROTOCOL[TASK_GROUPS[this.labTask.value].runs[0]];
        document.getElementById('erd-t1-title').textContent = `T1 · ${proto.T1.toUpperCase()}`;
        document.getElementById('erd-t2-title').textContent = `T2 · ${proto.T2.toUpperCase()}`;
    }

    classNames() {
        const proto = RUN_PROTOCOL[TASK_GROUPS[this.labTask.value].runs[0]];
        return [proto.T1, proto.T2];
    }

    async runERD() {
        const src = this.labInputs();
        if (!src) return this.log('Motor Imagery Lab needs a task run with T1/T2 cues.', 'warn');
        const band = document.getElementById('erd-band').value.split(',').map(Number);
        this.setStatus('COMPUTING ERD...', 'busy');
        this.log(`ERD/ERS ${band[0]}–${band[1]} Hz on ${src.desc}`);
        try {
            const res = await this.callWorker(this.bciWorker, 'ERD', { files: src.files, runs: src.runs, band });
            this.renderERD(res);
            this.setStatus('SYSTEM READY');
        } catch (err) {
            this.log(`ERD failed: ${err.message}`, 'error');
            this.setStatus('SYSTEM FAILED', 'error');
        }
    }

    renderERD(res) {
        const [n1, n2] = this.classNames();
        this.chartManager.updateERDChart(this.erdT1Chart, res.times, res.curves.T1);
        this.chartManager.updateERDChart(this.erdT2Chart, res.times, res.curves.T2);
        const all = [...res.topo.T1, ...res.topo.T2].map(Math.abs);
        const lim = Math.max(10, Math.min(80, all.sort((a, b) => a - b)[Math.floor(all.length * 0.95)] || 50));
        const diff = res.topo.T1.map((v, i) => res.topo.T2[i] - v);
        const dLim = Math.max(5, ...diff.map(Math.abs));
        const hl = ['C3', 'C4', 'Cz'];
        this.registerRedraw('erd-topos', () => {
            drawTopomap(document.getElementById('erdTopoT1'), { values: res.topo.T1, channelNames: res.channelNames, cmap: 'diverging', vmin: -lim, vmax: lim, title: `${n1.toUpperCase()} (n=${res.counts.T1})`, unit: 'ERD %', highlight: hl });
            drawTopomap(document.getElementById('erdTopoT2'), { values: res.topo.T2, channelNames: res.channelNames, cmap: 'diverging', vmin: -lim, vmax: lim, title: `${n2.toUpperCase()} (n=${res.counts.T2})`, unit: 'ERD %', highlight: hl });
            drawTopomap(document.getElementById('erdTopoDiff'), { values: diff, channelNames: res.channelNames, cmap: 'diverging', vmin: -dLim, vmax: dLim, title: `${n2.toUpperCase()} − ${n1.toUpperCase()}`, unit: 'Δ %', highlight: hl });
        });

        const ci = n => res.channelNames.indexOf(n);
        const v = (cls, ch) => res.topo[cls][ci(ch)];
        const fmt = x => `${x > 0 ? '+' : ''}${x.toFixed(1)}%`;
        let text = `${res.band[0]}–${res.band[1]} Hz power, ${res.window[0]}–${res.window[1]} s after the cue vs the 1 s before it. `;
        if (ci('C3') >= 0 && ci('C4') >= 0) {
            text += `${n1}: C3 ${fmt(v('T1', 'C3'))}, C4 ${fmt(v('T1', 'C4'))}. ${n2}: C3 ${fmt(v('T2', 'C3'))}, C4 ${fmt(v('T2', 'C4'))}. `;
            if (this.labTask.value.startsWith('lr')) {
                // Require a 3-point margin so noise-level differences are not reported as lateralisation.
                const leftOk = v('T1', 'C4') < v('T1', 'C3') - 3, rightOk = v('T2', 'C3') < v('T2', 'C4') - 3;
                text += leftOk && rightOk
                    ? '<b>Contralateral ERD confirmed for both hands</b>: each hand desynchronises the opposite motor cortex.'
                    : leftOk || rightOk
                        ? `<b>Contralateral ERD for the ${leftOk ? 'left' : 'right'} hand only</b>; the other class is bilateral or ipsilateral in this subject.`
                        : '<b>No clear contralateral pattern</b> in this subject. That is common (BCI inefficiency affects ~15–30% of users).';
            } else {
                text += 'For fists vs feet, expect lateral C3/C4 ERD for fists and a more central (Cz) pattern for feet.';
            }
        }
        document.getElementById('erd-summary').innerHTML = text;
        this.log(`ERD computed from ${res.counts.T1 + res.counts.T2} trials.`, 'success');
    }

    async runDecoder() {
        const src = this.labInputs();
        if (!src) return this.log('Decoder needs a task run with T1/T2 cues.', 'warn');
        const options = {
            channels: document.getElementById('dec-channels').value,
            band: document.getElementById('dec-band').value.split(',').map(Number),
            tmin: Number(document.getElementById('dec-window').value.split(',')[0]),
            tmax: Number(document.getElementById('dec-window').value.split(',')[1]),
            car: document.getElementById('dec-car').checked,
            folds: 5, repeats: 10, m: 3,
        };
        if (src.runs && options.channels === 'motor' && !MOTOR_CHANNELS.every(c => src.runs[0].channelNames.includes(c))) options.channels = 'all';
        this.setStatus('TRAINING DECODER...', 'busy');
        document.getElementById('dec-acc').textContent = '...';
        this.log(`CSP+LDA: ${options.band.join('–')} Hz, ${options.tmin}–${options.tmax} s, ${options.channels} channels, on ${src.desc}`);
        try {
            const res = await this.callWorker(this.bciWorker, 'DECODE', { files: src.files, runs: src.runs, options });
            this.renderDecoder(res);
            this.setStatus('SYSTEM READY');
        } catch (err) {
            document.getElementById('dec-acc').textContent = '--';
            this.log(`Decoder failed: ${err.message}`, 'error');
            this.setStatus('SYSTEM FAILED', 'error');
        }
    }

    renderDecoder(res) {
        const names = this.classNames();
        document.getElementById('dec-acc').textContent = pct(res.accuracy);
        document.getElementById('dec-acc').style.color = res.significant ? 'var(--accent-green)' : '#fff';
        document.getElementById('dec-sub').textContent = `${res.repeats}× repeated stratified ${res.folds}-fold · ± ${pct(res.sd)} across folds · CSP refit inside every fold`;
        document.getElementById('dec-acc-fill').style.width = pct(res.accuracy);
        const mark = document.getElementById('dec-chance-mark');
        mark.style.display = 'block';
        mark.style.left = pct(res.chance);
        mark.title = `Chance threshold ${pct(res.chance)}`;
        const pv = res.pValue < 1e-4 ? res.pValue.toExponential(1) : res.pValue.toFixed(4);
        document.getElementById('dec-stats').innerHTML = `
            <div>Trials <b>${res.nTrials}</b> (${res.nPerClass.join(' / ')})</div>
            <div>Chance (p&lt;.05) <b>${pct(res.chance)}</b></div>
            <div>Binomial p <b>${pv}</b></div>
            <div>ITR <b>${res.itr.toFixed(2)} bits/min</b></div>
            <div>Channels <b>${res.config.nChannels}</b></div>
            <div>Verdict <b style="color:${res.significant ? 'var(--accent-green)' : 'var(--accent-red)'}">${res.significant ? 'ABOVE CHANCE' : 'NOT SIGNIFICANT'}</b></div>`;

        const cm = res.confusion;
        const rowTot = cm.map(r => r[0] + r[1]);
        document.getElementById('dec-confusion').innerHTML = `
            <table class="cm-table">
                <tr><th>TRUE ↓ / PRED →</th><th>${escapeHtml(names[0])}</th><th>${escapeHtml(names[1])}</th></tr>
                ${[0, 1].map(r => `<tr><th>${escapeHtml(names[r])}</th>${[0, 1].map(c => `<td class="${r === c ? 'diag' : 'off'}">${cm[r][c]}<br><span style="font-size:11px;">${pct(cm[r][c] / (rowTot[r] || 1), 0)}</span></td>`).join('')}</tr>`).join('')}
            </table>
            <div class="hint" style="margin-top:8px;">Counts pooled over ${res.repeats} repetitions; recall per row.</div>`;

        this.chartManager.updateScatter(this.scatterChart, res.features, res.y, names);

        const holder = document.getElementById('csp-patterns');
        holder.innerHTML = '';
        const m = res.patterns.length / 2;
        res.patterns.forEach((p, i) => {
            const c = document.createElement('canvas');
            c.className = 'topo-canvas';
            holder.appendChild(c);
            c.dataset.title = i < m ? `CSP ${i + 1} · ${names[0]}↑` : `CSP ${i + 1} · ${names[1]}↑`;
        });
        this.registerRedraw('csp-patterns', () => holder.querySelectorAll('canvas').forEach((c, i) => {
            drawTopomap(c, { values: res.patterns[i], channelNames: res.channelNames, cmap: 'diverging', title: c.dataset.title, unit: 'a.u.', highlight: ['C3', 'C4'] });
        }));
        this.log(`Decoder: ${pct(res.accuracy)} ± ${pct(res.sd)} (chance ${pct(res.chance)}, p=${pv}).`, res.significant ? 'success' : 'warn');
    }

    // ------------------------------------------------------------------ Cohort benchmark
    async runBenchmark() {
        const group = this.benchTask.value;
        const from = Number(document.getElementById('bench-from').value) || 1;
        const to = Number(document.getElementById('bench-to').value) || 109;
        const subjects = Array.from(this.subjects.keys()).filter(s => s >= from && s <= to).sort((a, b) => a - b)
            .map(s => ({ subject: s, files: this.groupFiles(s, group) }))
            .filter(s => s.files.length === TASK_GROUPS[group].runs.length);
        if (!subjects.length) {
            document.getElementById('bench-status').textContent = 'No subjects with all three runs in range. Open the dataset folder first.';
            return this.log('Benchmark: no subjects with complete runs in range.', 'warn');
        }
        this.benchRows = [];
        this.benchMeta = { group, channels: document.getElementById('bench-channels').value };
        document.getElementById('btn-stop-bench').style.display = 'inline-flex';
        document.getElementById('btn-run-bench').disabled = true;
        this.setStatus('BENCHMARKING...', 'busy');
        this.log(`Cohort benchmark: ${TASK_GROUPS[group].label}, ${subjects.length} subjects.`);
        const t0 = performance.now();
        try {
            const rows = await this.callWorker(this.bciWorker, 'BENCHMARK', {
                subjects, options: { channels: this.benchMeta.channels, band: [8, 30], tmin: 0.5, tmax: 2.5, folds: 5, repeats: 5 },
            }, {
                onProgress: (p, msg, row) => {
                    if (row) { this.benchRows.push(row); this.renderBenchmark(); }
                    const eta = p > 0 ? ((performance.now() - t0) / p) * (1 - p) / 1000 : 0;
                    document.getElementById('bench-status').textContent = `${msg} · ${this.benchRows.length}/${subjects.length} · ETA ${eta.toFixed(0)} s`;
                },
            });
            this.benchRows = rows;
            this.renderBenchmark();
            document.getElementById('bench-status').textContent = `Done in ${((performance.now() - t0) / 1000).toFixed(1)} s · 5× repeated 5-fold CV per subject`;
            this.log(`Benchmark complete for ${rows.length} subjects.`, 'success');
            this.setStatus('SYSTEM READY');
        } catch (err) {
            if (err.message !== 'stopped') {
                this.log(`Benchmark failed: ${err.message}`, 'error');
                this.setStatus('SYSTEM FAILED', 'error');
            }
        } finally {
            document.getElementById('btn-stop-bench').style.display = 'none';
            document.getElementById('btn-run-bench').disabled = false;
        }
    }

    stopBenchmark() {
        this.bciWorker.terminate();
        for (const [id, req] of this.pending) if (/^(BENCHMARK|ERD|DECODE)_/.test(id)) { req.reject(new Error('stopped')); this.pending.delete(id); }
        this.bciWorker = this.createBciWorker();
        this.setProgress(null);
        this.setStatus('STOPPED', 'idle');
        document.getElementById('bench-status').textContent = `Stopped after ${this.benchRows.length} subjects.`;
        this.log(`Benchmark stopped after ${this.benchRows.length} subjects.`, 'warn');
    }

    renderBenchmark() {
        const ok = this.benchRows.filter(r => !r.error);
        this.chartManager.updateBenchChart(this.benchChart, this.benchRows);
        this.chartManager.updateHistChart(this.histChart, this.benchRows);
        if (!ok.length) return;
        const mean = ok.reduce((s, r) => s + r.accuracy, 0) / ok.length;
        const sig = ok.filter(r => r.significant).length;
        const best = ok.reduce((a, b) => (b.accuracy > a.accuracy ? b : a));
        document.getElementById('bt-n').textContent = ok.length;
        document.getElementById('bt-mean').textContent = pct(mean);
        document.getElementById('bt-sig').textContent = `${sig} (${pct(sig / ok.length, 0)})`;
        document.getElementById('bt-best').textContent = `S${pad3(best.subject)} ${pct(best.accuracy, 0)}`;
        const top = ok.slice().sort((a, b) => b.accuracy - a.accuracy).slice(0, 10);
        document.querySelector('#bench-table tbody').innerHTML = top.map(r => `
            <tr style="cursor:pointer;" data-subject="${r.subject}">
                <td style="font-weight:900;">S${pad3(r.subject)}</td>
                <td>${pct(r.accuracy)} ± ${pct(r.sd, 0)}</td>
                <td style="font-family:var(--font-data);">${r.pValue < 1e-4 ? r.pValue.toExponential(1) : r.pValue.toFixed(4)}</td>
            </tr>`).join('');
        document.querySelectorAll('#bench-table tbody tr').forEach(tr => tr.addEventListener('click', () => this.openSubjectInLab(Number(tr.dataset.subject))));
        document.getElementById('btn-export-bench').style.display = 'inline-flex';
    }

    async openSubjectInLab(subject) {
        const group = this.benchMeta?.group || this.benchTask.value;
        const f = this.groupFiles(subject, group)[0];
        if (!f) return;
        this.subjectSelect.value = String(subject);
        this.renderRunGrid();
        await this.loadFile(f);
        this.labTask.value = group;
        this.updateLabSource();
        this.showView('lab');
        this.runERD();
        this.runDecoder();
    }

    exportBenchmark() {
        const header = 'subject,accuracy,sd,chance_p05,binomial_p,significant,n_trials,sample_rate,error';
        const lines = this.benchRows.map(r => [
            `S${pad3(r.subject)}`, r.accuracy?.toFixed(4) ?? '', r.sd?.toFixed(4) ?? '', r.chance?.toFixed(4) ?? '',
            r.pValue?.toExponential(3) ?? '', r.significant ?? '', r.nTrials ?? '', r.sampleRate ?? '', r.error ? `"${r.error}"` : '',
        ].join(','));
        const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `cortexa-benchmark-${this.benchMeta?.group || 'task'}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    // ------------------------------------------------------------------ CSV
    parseCSV(text) {
        const lines = text.trim().split(/\r?\n/);
        if (lines.length < 2) throw new Error('CSV is empty');
        const headers = lines[0].split(',').map(h => h.trim());
        const data = [];
        for (let i = 1; i < lines.length; i++) {
            const values = lines[i].split(',').map(v => parseFloat(v.trim()));
            if (values.length === headers.length && values.every(v => !isNaN(v))) data.push(values);
        }
        if (data.length === 0) throw new Error('No valid data rows');
        // A leading time column (seconds) gives the true sample rate.
        let sampleRate = 256;
        let start = 0;
        if (/^(time|t|timestamp|sec|seconds)$/i.test(headers[0]) && data.length > 2) {
            const dt = (data[data.length - 1][0] - data[0][0]) / (data.length - 1);
            if (dt > 0) sampleRate = Math.round(1 / dt);
            start = 1;
        }
        const cols = headers.slice(start);
        const dataset = cols.map((_, c) => Float32Array.from(data, row => row[c + start]));
        return { channelNames: cols, dataset, sampleRate };
    }
}

document.addEventListener('DOMContentLoaded', () => window.app = new UIController());
