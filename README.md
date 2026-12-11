# Cortexa — Deep-Tissue Brainwave Analytics

A high-performance, single-page application (SPA) EEG analysis platform for real-time visualization, advanced frequency transformations, and AI-powered brain state interpretation. Designed with a strict Neobrutalist UI, Cortexa blends raw architectural styling with scientific metric reliability exactly tailored for research-grade BCI (Brain-Computer Interface) exploration.

## Overview

Cortexa is a purely client-side application. Everything, including a full motor-imagery BCI pipeline, runs in the browser with Web Workers, so recorded datasets can be analysed **completely offline**.

Built around the [PhysioNet EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) (109 subjects × 14 runs, 64 channels, 160 Hz, EDF+ with `T0/T1/T2` cue annotations), but any EDF/EDF+ or CSV file also works.

| View | What it does |
|---|---|
| **1. Telemetry** | Dataset browser (open the whole dataset folder; runs are read lazily on demand), run/task decoding from file names, raw trace with cue shading, STFT spectrogram with cue markers |
| **2. Brain States** | Band decomposition, Welch PSD, **64-electrode scalp topography** per band, and spectral interpretation grounded in the 1/f exponent, individual alpha peak, engagement index and theta/beta ratio |
| **3. Intelligence** | Per-channel features. With cue annotations: mu-band one-way ANOVA (Rest vs T1 vs T2) with exact F-distribution p-values, Fisher scores, and a task effect-size scalp map |
| **4. Motor Imagery Lab** | **ERD/ERS** time courses at C3/Cz/C4 plus scalp maps per class and their difference; a **CSP + shrinkage-LDA decoder** with repeated stratified k-fold CV (CSP refit inside every fold, no leakage), binomial chance level, p-value, ITR, confusion matrix, CSP spatial patterns |
| **5. Cohort Benchmark** | Runs the decoder across every subject in the folder in a background worker, with live per-subject results, accuracy distribution, share of subjects above chance, and CSV export |

The last loaded run is persisted in IndexedDB and restored on the next visit. Chart.js and Lucide are vendored in `vendor/`, so no CDN is required (web fonts fall back to system fonts offline).

### Using the PhysioNet dataset

1. Serve the app (see below) and open it in Chrome or Edge.
2. Click **OPEN DATASET FOLDER** and select the folder that contains `S001`, `S002`, ... (for example `BCI DATASET/files`). Files are indexed, not loaded, so this is instant.
3. Pick a subject and run in the browser. R04/R08/R12 (imagined left vs right fist) are the classic motor-imagery runs.
4. Open **Motor Imagery Lab**, then **COMPUTE ERD** and **TRAIN & VALIDATE**. Or open **Cohort Benchmark** and run all subjects.

Within-subject CSP+LDA accuracy on imagined left/right ranges from chance to about 95% depending on the subject. "BCI inefficiency" in a sizeable minority of users is a known finding, and the benchmark makes it visible.

### Signal-processing notes

- Filtering: 4th-order Butterworth sections (bilinear transform), applied forward-backward (zero phase) with reflection padding.
- Bands: delta 0.5–4, theta 4–8, alpha 8–13, beta 13–30, gamma 30–45 Hz (capped below Nyquist and the 60 Hz mains line).
- ERD% = (A − R) / R × 100 with R the mean power in the 1 s before the cue (Pfurtscheller & Lopes da Silva, 1999).
- CSP via whitening + Jacobi eigen-decomposition; patterns shown as forward models (Haufe et al., 2014).
- Chance level: binomial threshold at p < 0.05 for the actual trial count (Combrisson & Jerbi, 2015).

## Project Architecture

```text
.
├── index.html                   # Single Page Application Entry
├── css/main.css                 # Neobrutalist design system
├── vendor/                      # Chart.js 4.4.1, Lucide 0.460 (offline)
├── core/                        # Scientific logic (pure ES modules: browser, workers, Node)
│   ├── edf.js                   # EDF/EDF+ reader incl. TAL annotations, run protocol table
│   ├── filters.js               # Zero-phase Butterworth band-pass / notch
│   ├── fft.js                   # FFT, Welch PSD, band split, STFT spectrogram
│   ├── bci.js                   # Epoching, ERD/ERS, CSP, LDA, cross-validation
│   ├── linalg.js                # Covariance, Jacobi eigen, Cholesky solve
│   ├── stats.js                 # F / binomial distributions, ANOVA, chance level, ITR
│   ├── montage.js               # 10-10 electrode positions (2D projection)
│   ├── brain-insights.js        # Spectral interpretation (1/f, alpha peak, indices)
│   ├── signal-processing.js     # Channel features (correlation, MI, Fisher)
│   ├── dwt.js                   # Haar wavelet transform
│   └── state.js                 # Shared state object
├── ui/
│   ├── components.js            # App controller (library, views, worker RPC)
│   ├── charts.js                # Chart.js managers + event shading plugin
│   ├── topomap.js               # Scalp map renderer (canvas, IDW interpolation)
│   ├── spectrogram.js           # Spectrogram renderer
│   └── colormaps.js             # viridis / RdBu lookup tables
├── workers/
│   ├── processing.worker.js     # Bands, PSD, topography, spectrogram, features
│   └── bci.worker.js            # ERD, decoding, cohort benchmark (parses EDF in-worker)
└── storage/indexeddb.js         # Session persistence
```

## Getting Started

Because Cortexa relies on Web Workers (which browsers block on `file://` protocols for security reasons), you must serve the directory using a local web server.

### 1. Clone repository

```bash
git clone https://github.com/devaprasannaprincem/EEG-Signal-Analysis-Suite.git
cd EEG-Signal-Analysis-Suite
```

### 2. Run Locally

#### Using Python

```bash
python -m http.server 8080
```
Then navigate to: `http://localhost:8080/`

#### Using Node

```bash
npx serve -l 8080
```

## Documentation Reference 

Cortexa's internal data pipelines, setup guides, and logic references are thoroughly mapped:

- [QUICK_START.md](QUICK_START.md): The basics of getting the environment active.
- [REAL_PROCESSING_IMPLEMENTATION.md](REAL_PROCESSING_IMPLEMENTATION.md): Guidelines replacing simulated EEG streams targeting backend WebSockets.
- [CODEBASE_ANALYSIS.md](CODEBASE_ANALYSIS.md): Detailed look at the internal module coupling.
- [MOCK_DATA_DEPENDENCIES.md](MOCK_DATA_DEPENDENCIES.md): Explanations of synthetic streams.
- [EVENTS_AND_CALLBACKS.md](EVENTS_AND_CALLBACKS.md): DOM triggers, observer maps, and app lifecycle flow.

## Author
Developed by [devaprasannaprincem](https://github.com/devaprasannaprincem)
