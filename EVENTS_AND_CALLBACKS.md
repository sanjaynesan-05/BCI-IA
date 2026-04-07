# Cortexa — Events and Callbacks Maps

The Cortexa SPA does not use reactive frameworks like React or Vue. Instead, it relies on strict procedural Vanilla JavaScript event handling attached onto the DOM elements on page initialization via `ui/components.js`.

## Primary Flow Configuration

On load (`index.html`), scripts are designated as `type="module"`, allowing global imports.

### 1. The Global Initialization Phase

When the DOMContentLoaded event fires, Cortexa initiates its global listeners:
```javascript
document.addEventListener("DOMContentLoaded", () => {
    // 1. Instantiate the chart.js canvases 
    // 2. Attach click delegates to Neobrutalist buttons
    // 3. Spawns Web Worker readiness scripts
});
```

### 2. UI Event Handlers (`ui/components.js`)

Most data flows start with user interactions bound locally in `components.js`:

| Event Trigger | Associated Method / Handler | Action Result |
| --- | --- | --- |
| `<input type="file" />` `.on('change')` | File Parser Engine | Reads the binary ArrayBuffer, dispatches rows into `indexeddb.js` layer. |
| `.btn-primary` `.on('click')` (Analyze) | `signalProcessor.run()` | Pings the `state.js` variables to gather the current UI values (e.g., active algorithm dropdowns) |
| `.slider` `.on('input')` | `ChartManager.updateRealtime()` | Tweaks Chart.js axis sizes asynchronously without causing layout shifts. |

### 3. State Subscription Model (`core/state.js`)

To prevent complex spaghetti callbacks, Cortexa relies on an Observer abstraction:

```javascript
// core/state.js
class StateManager {
   constructor() {
       this.listeners = [];
       this.brainData = null;
   }
   
   publishUpdate() {
       this.listeners.forEach(fn => fn(this.data));
   }
}
```

Components subscribe to this central truth model.

### 4. Asynchronous Web Worker Callbacks (`workers/processing.worker.js`)

Workers prevent UI thread locking during massive matrix arrays calculations (like transforming a huge EEG dataset via FFT).

**Interaction Flow**:
1. `core/signal-processing.js` executes `worker.postMessage({ type: 'CALCULATE_FFT', payload: channelData })`.
2. The UI continues to process Neobrutalism CSS animations seamlessly.
3. The Worker processes data.
4. The Worker pushes a command backward: `self.postMessage({ type: 'FFT_COMPLETE', result: metricBuffer })`.
5. The `onmessage` callback in `signal-processing.js` intercepts the return payload and pipes it right into `state.js` invoking an update across the UI components and the `charts.js` canvases.
