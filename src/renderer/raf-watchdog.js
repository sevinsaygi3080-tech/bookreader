// rAF bekçisi: yerel requestAnimationFrame ateşlenmezse (penceresiz/arka plan
// bağlam) her çağrı 50ms içinde setTimeout ile tamamlanır. pdf.js render
// kuyruğu ve epub.js Queue karelere bağımlıdır; sınırsız bekleme yüklemeyi
// sonsuza asar. Yerel yol canlıysa davranış değişmez (yedek devreye girmez).
// epub.js rAF'ı modül yüklenirken yakaladığından bu dosya kütüphanelerden
// ÖNCE yüklenmeli.
(function () {
    if (window.__rafWatchdog) return;
    window.__rafWatchdog = true;
    const nativeRaf = window.requestAnimationFrame;
    if (typeof nativeRaf !== 'function') {
        window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
        return;
    }
    const boundRaf = nativeRaf.bind(window);
    const timeouts = new Map();
    window.requestAnimationFrame = function (cb) {
        let done = false;
        let id = null;
        let to = null;
        const cleanup = () => {
            if (to !== null) clearTimeout(to);
            if (id !== null) timeouts.delete(id);
        };
        const fire = (t) => {
            if (done) { cleanup(); return; }
            done = true;
            cleanup();
            cb(t);
        };
        // Yerel rAF kimliği korunur: iptal doğal olarak ona bağlı kalır.
        id = boundRaf(fire);
        to = setTimeout(() => fire(performance.now()), 50);
        timeouts.set(id, to);
        if (done) cleanup(); // yerel yol eşzamanlı ateşlendiyse kayıt da düşer
        return id;
    };
    if (typeof window.cancelAnimationFrame === 'function') {
        const nativeCancel = window.cancelAnimationFrame.bind(window);
        window.cancelAnimationFrame = function (id) {
            const to = timeouts.get(id);
            if (to) { clearTimeout(to); timeouts.delete(id); }
            nativeCancel(id);
        };
    }
})();
