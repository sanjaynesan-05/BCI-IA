export class DBManager {
    constructor() {
        this.dbName = 'NeuroSyncDB';
        this.version = 1;
        this.db = null;
    }

    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.version);

            request.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('eeg_metadata')) {
                    db.createObjectStore('eeg_metadata', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('eeg_channels')) {
                    db.createObjectStore('eeg_channels', { keyPath: 'channelIndex' });
                }
            };

            request.onsuccess = (e) => {
                this.db = e.target.result;
                resolve();
            };

            request.onerror = (e) => reject(e.target.error);
        });
    }

    async saveDataset(channelNames, sampleRate, dataset, extra = {}) {
        if (!this.db) await this.init();

        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['eeg_metadata', 'eeg_channels'], 'readwrite');
            const metaStore = tx.objectStore('eeg_metadata');
            const channelsStore = tx.objectStore('eeg_channels');

            metaStore.put({
                id: 'current',
                channelNames,
                sampleRate,
                numSamples: dataset[0]?.length || 0,
                numChannels: channelNames.length,
                ...extra
            });

            channelsStore.clear();

            dataset.forEach((data, index) => {
                // Storing as Float32Array is more efficient for binary storage in IDB
                const floatArray = new Float32Array(data);
                channelsStore.put({
                    channelIndex: index,
                    data: floatArray
                });
            });

            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    async loadMetadata() {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction('eeg_metadata', 'readonly');
            const store = tx.objectStore('eeg_metadata');
            const req = store.get('current');
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = (e) => reject(e.target.error);
        });
    }

    async loadChannel(channelIndex) {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction('eeg_channels', 'readonly');
            const store = tx.objectStore('eeg_channels');
            const req = store.get(channelIndex);
            // Convert Float32Array back to regular Array for processing if needed, 
            // but Float32Array is often better. We'll return Float32Array directly for perf.
            req.onsuccess = () => resolve(req.result ? req.result.data : null);
            req.onerror = (e) => reject(e.target.error);
        });
    }

    /** All channels in one transaction, ordered by channel index. */
    async loadAllChannels() {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const req = this.db.transaction('eeg_channels', 'readonly').objectStore('eeg_channels').getAll();
            req.onsuccess = () => resolve(req.result.sort((x, y) => x.channelIndex - y.channelIndex).map(r => r.data));
            req.onerror = (e) => reject(e.target.error);
        });
    }

    async clearAll() {
        if (!this.db) await this.init();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['eeg_metadata', 'eeg_channels'], 'readwrite');
            tx.objectStore('eeg_metadata').clear();
            tx.objectStore('eeg_channels').clear();
            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });
    }
}
