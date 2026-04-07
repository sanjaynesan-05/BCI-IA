# Cortexa — Real Processing Implementation Guide

While Cortexa is immensely powerful running entirely in the client-side browser utilizing `processing.worker.js` and vanilla JS data mutations, real-time live clinical applications typically require a persistent backend architecture. 

This guide dictates how to shift Cortexa from an isolated SPA (Single Page Application) processing uploaded files, into a synchronized streaming dashboard.

## 1. Establishing Websocket Architecture

Current EEG upload logic reads fully-static binary or string blobs. To handle "live" hospital-bed streaming, transition the frontend into a WebSockets pipeline.

**Proposed Backend Additions:**
1. **Python FastAPI / Node Express Backend**: Handles the secure TCP connections.
2. **WebSockets (e.g., `socket.io` or `ws` module)**: Pipes raw arrays directly into the application.

**Modifying `core/signal-processing.js`:**
Replace the `FileReader` object calls with a websocket event listener mapping incoming chunks to a queue matrix.
```javascript
const ws = new WebSocket('ws://localhost:9000/eeg-stream');
ws.onmessage = (event) => {
    // 1. Parse chunk
    const rawChunk = JSON.parse(event.data);
    // 2. Append to IndexedDB ring buffer
    // 3. Delegate to brain-insights.js array thresholding
};
```

## 2. Pipelining Data to IndexedDB (`storage/indexeddb.js`)

Memory leaks are a fatal flaw of legacy web BCI dashboards. Browser RAM cannot hold continuous 64-channel 500Hz data for hours.

Cortexa contains a built-in `indexeddb.js` wrapper block. Utilize this module to create a cyclical "Ring Buffer". 
- Save stream arrays instantly into the persistent IndexedDB.
- Keep only the last **10 seconds** of data actively hot in the `state.js` RAM object.
- Cull the DB arrays historically based on user storage allowances.

## 3. Offloading Super-Computations to Python

If your hardware utilizes specialized ML/AI models (like PyTorch or TensorFlow) that browser JavaScript completely lacks, bypass the generic `core/` calculations.

- Route the data chunk via GraphQL or REST.
- Have the Python server evaluate the frequency domain.
- Python server returns just the JSON `{ delta: 12, alpha: 24.5... }`.
- Insert into `ui/charts.js` rendering arrays. 
This turns Cortexa purely into a visually-stunning 'Thin Client' frontend dashboard rather than a full processing engine.
