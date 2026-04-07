# Cortexa — Deep-Tissue Brainwave Analytics

A high-performance, single-page application (SPA) EEG analysis platform for real-time visualization, advanced frequency transformations, and AI-powered brain state interpretation. Designed with a strict Neobrutalist UI, Cortexa blends raw architectural styling with scientific metric reliability exactly tailored for research-grade BCI (Brain-Computer Interface) exploration.

## Overview

Cortexa is a purely client-side application utilizing local resources and Web Workers to deliver massive computation without latency. Functionality includes:

1. **Signal Processing**: Fast Fourier Transform (FFT) and Discrete Wavelet Transform (DWT)-style bands breakdown.
2. **AI Brain Insights**: Real-time AI interpretation derived from dynamic signal composition mapping (Alpha, Beta, Delta, Gamma, Theta frequencies).
3. **Advanced Visualizations**: Radar performance tracking, spectral bandwidths, and animated waveforms.
4. **Offline Persistence**: Session persistence utilizing `IndexedDB` storage to process raw signals without losing state.

## Core Features

- Modern **Neobrutalism UI** design (hard shadows, sharp borders, high-contrast cyan accents)
- **AI Brain State Interpreter** maps dominant frequency bands to mental capacities (e.g., Cognitive Load, Sleep, Meditative).
- Multidimensional transform options via decoupled logical processors (`fft.js`, `dwt.js`, `filters.js`).
- Web Worker asynchronous data crunching off the main UI loop (`processing.worker.js`).
- In-browser local storage via IndexedDB for persistent real-world analytical datasets.

## Project Architecture

Cortexa completely decouples UI operations from scientific calculations.

```text
.
├── index.html                   # Single Page Application Entry
├── css/
│   └── main.css                 # Neobrutalist design variables and utility classes
├── core/                        # Scientific Logic + Data
│   ├── brain-insights.js        # AI interpretation logic
│   ├── dwt.js                   # Wavelet transforms
│   ├── fft.js                   # Fast Fourier algorithms
│   ├── filters.js               # Signal band pass arrays
│   ├── signal-processing.js     # Master stream coordinator
│   └── state.js                 # Shared reactive state object
├── ui/                          # Render + Visualization
│   ├── charts.js                # Chart.js visualization managers
│   └── components.js            # DOM bindings and Event Managers
├── storage/
│   └── indexeddb.js             # Data persistence handler
├── workers/
│   └── processing.worker.js     # Heavy-duty async processing
├── QUICK_START.md
├── REAL_PROCESSING_IMPLEMENTATION.md
├── CODEBASE_ANALYSIS.md
├── MOCK_DATA_DEPENDENCIES.md
└── EVENTS_AND_CALLBACKS.md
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
