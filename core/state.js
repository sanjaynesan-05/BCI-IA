export const AppState = {
    metadata: null, // { channelNames, sampleRate, numSamples, numChannels }
    selectedChannels: [], // indices
    activeBands: {
        delta: true,
        theta: true,
        alpha: true,
        beta: true,
        gamma: true
    },
    filterOptions: {
        bandpassEnabled: true,
        lowCut: 1,
        highCut: 40
    },
    currentView: 'dashboard', // dashboard | analysis | results
    isProcessing: false,
    processingProgress: 0,
    processingStatus: '',

    // Global listener array
    listeners: new Set(),
    
    subscribe(callback) {
        this.listeners.add(callback);
    },
    
    unsubscribe(callback) {
        this.listeners.delete(callback);
    },
    
    notify() {
        this.listeners.forEach(cb => cb(this));
    },

    update(newState) {
        Object.assign(this, newState);
        this.notify();
    }
};
