# Cortexa — Quick Start Guide

Cortexa is a purely client-side Single Page Application (SPA). To accommodate Web Workers handling the heavy signal-processing computations off the main thread, Cortexa requires a local development server avoiding CORS issues typical of `file://` protocols.

## Requirements

You must have either Python or Node.js installed on your machine.
- [Python 3+](https://www.python.org/downloads/)
- [Node.js](https://nodejs.org/en/)

## 1. Launching the App 

Navigate into your project folder and start a static web server. 

### Method A: Python (Recommended, no installation overhead)

```bash
python -m http.server 8080
```

### Method B: Node.js 

```bash
npx serve -l 8080
```
OR
```bash
npx http-server -p 8080
```

## 2. Using Cortexa 

Open your browser and navigate to:
**[http://localhost:8080/](http://localhost:8080/)**

### Understanding The Architecture

Because Cortexa relies heavily on `IndexedDB` and decoupled Web Workers script execution (`processing.worker.js`), opening the raw `index.html` file via absolute paths locally will cause immediate loading errors on the frontend processing matrix.

If the port `8080` is in use, modify the port parameter (`8081` etc.) and navigate accordingly.

---

*Note on Browser Support:* Cortexa uses native ES6 JavaScript `type="module"` attributes and HTML Canvas elements. Use a modern web browser like Google Chrome, Mozilla Firefox, or Microsoft Edge for the correct Neobrutalist CSS rendering and JS Engine execution speed.
