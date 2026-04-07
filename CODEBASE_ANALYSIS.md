# Cortexa BCI System — Codebase Analysis

**Project:** Cortexa — EEG BCI Analysis System  
**Framework:** Vanilla JS single-page application (SPA).  
**Architecture Theme:** Modular, Decoupled, Async-Worker First

---

## 1. Architectural Philosophy

Cortexa is fundamentally separated into three operational rings:
1. **The Dom (UI)**: Extremely lightweight interaction handling.
2. **Core Logic**: Mathematical transforms, filter coordination, AI heuristics.
3. **Async Workers**: Brute-force FFT calculations kept completely isolated from the UI thread to ensure consistent 60fps Neobrutalism CSS animation.

---

## 2. Directory & Module Breakdown

### `core/` — Scientific Algorithms and System State

The logic heart of Cortexa is driven by pure JavaScript math implementations.

- **`state.js`**: A central reactive state manager relying on observer patterns. All UI events dispatch updates here, which broadcast mutations back to the visual components.
- **`signal-processing.js`**: The central traffic controller. Distributes payload arrays across transformations and fetches mock data sequences. 
- **`fft.js`**: Performs computationally intense Fast Fourier Transforms across raw datasets to ascertain frequency spectrum breakdowns.
- **`dwt.js`**: Discrete Wavelet Transforms. Segregates and maps specific signal details vs approximations.
- **`filters.js`**: Common DSP (Digital Signal Processing) arrays. Band-pass filtering. 
- **`brain-insights.js`**: The AI interpretations model. Takes computed thresholds for Alpha, Beta, Delta, Gamma, Theta frequencies and builds conversational insights about cognitive load.

### `ui/` — Interactions and Render

- **`components.js`**: Listens for the DOM events from the `index.html`. Handles toggle switches, file unloads, and Neobrutalism CSS class appending. Maps DOM output to the `state.js` variables.
- **`charts.js`**: Responsible for the Canvas logic via Chart.js. Updates the visual radar mapping, bar graphs, and waveform displays using output computed from `signal-processing.js`.

### `workers/` — Asynchronous Computing

- **`processing.worker.js`**: The Web Worker daemon. When `signal-processing.js` has a massive data set (>64 channels at 256 samples), it issues a `postMessage` blob here. The worker consumes the payload with `fft.js` computations and resolves the payload back to the primary thread without locking the DOM.

### `storage/` — Caching Mechanisms

- **`indexeddb.js`**: Because navigating complex EEG analyses can be taxing on RAM, offline IndexedDB implementation securely pipelines state objects to persistent SSD local storage. Assures data integrity when sessions crash or are resumed.

### `css/main.css` — Visual System

Cortexa maps to the Neobrutalist design spectrum:
- Highly visible stark borders (`border: 4px solid #000;`).
- Non-smoothed drop solid offset shadows (`box-shadow: 6px 6px 0px #000;`).
- Vibrant contrast ratios using Cyans and deep greys.

---

## 3. Data Control Flow

1. **User Interaction**: User toggles the radar mapping slider (captured by `ui/components.js`). 
2. **State Modification**: Modifies `core/state.js` target values. 
3. **Execution Delegate**: Triggers an event listened to by `core/signal-processing.js`.
4. **Compute Phase**: Payload sent through `workers/processing.worker.js` returning isolated frequency bands.
5. **Insights AI Trigger**: `core/brain-insights.js` translates those metrics to text conclusions.
6. **Visualization Hook**: `ui/charts.js` renders the returned arrays while DOM components re-sync with textual evaluations.
