# Cortexa — Mock Data & Synthetic Simulation Dependencies

To allow developers to evaluate the Cortexa frontend without needing access to clinical `.edf` or heavy `.csv` electroencephalography datasets, the application ships with a robust internal simulation engine driven natively by mathematical constants within the `core/` folder.

## The Synthetic Architecture

Older legacy versions of this project relied on a global `window.EEGSim` variable. This has been completely deprecated in Cortexa. Mock components are now handled purely inside JavaScript modules keeping global window space immaculate.

### 1. The Sine Wave Assembly (`core/signal-processing.js`)

When a user elects to 'Simulate EEG Signal', the `signal-processing.js` triggers a function that builds a complex time-series payload from raw trigonometric fundamentals.

**The Equation Base:**
```
Synthetic Signal[t] = 
    sin(2π * BaseFreq * t)                [Fundamental Wave]
  + 0.5 * sin(2π * HarmonicA * t)         [First Harmonic]
  + RandomNoise(AmplitudeMultiplier)      [Sensor Noise]
```

This returns an array spanning typical sizes (e.g., 256 or 512 floating-point items).

### 2. Frequency Output Mocking (`ui/charts.js`)

Certain metric displays related to the AI insights mapping will extrapolate these values into pseudo-bands immediately:
- **Delta (0.5 – 4 Hz)**
- **Theta (4 – 8 Hz)**
- **Alpha (8 – 13 Hz)**
- **Beta (13 – 30 Hz)**
- **Gamma (30 – 100 Hz)**

These randomized but mathematically weighted numbers are handed over cleanly to `brain-insights.js` ensuring that the Neobrutalism UI renders accurate-looking mock data that doesn't skew into illogical scientific bounds.

### 3. Radar Attributes Mocking

For evaluating algorithm superiority (FFT vs STFT):
Metrics like **Signal-to-Noise Ratio (dB)**, **Compression Rates**, and **Data Transfer Speeds** are procedurally generated against baseline boundaries.

- FFT generates expected baseline speeds (fast calculation).
- DWT generates heavier compression metrics.
- Output matches logic constraints so users can see how Cortexa processes differences in payload formats.
