if (!Store.isNative() && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('./service-worker.js').catch(e => console.error('[SW]', e));
}
