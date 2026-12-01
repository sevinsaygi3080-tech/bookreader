// Yalnızca tarayıcıda (Electron dışında) service worker kaydı.
if ('serviceWorker' in navigator && !window.electronAPI?.isElectron) {
    navigator.serviceWorker.register('sw.js').then(reg => {
        reg.onupdatefound = () => {
            const installingWorker = reg.installing;
            installingWorker.onstatechange = () => {
                if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                    location.reload();
                }
            };
        };
    }).catch(console.error);
}
