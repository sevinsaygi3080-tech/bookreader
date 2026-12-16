// Odak modu: kenar menüsü + üst/alt barlar gizli; ilerleme çubuğu ve çıkış düğmesi kalır.
// 'f' tuşu veya üst bar düğmesiyle açılır; Esc/çıkış düğmesi kapatır; kitaplığa dönünce kapanır.
// app.js'teki BookReaderApp odak grubu buraya taşındı (davranış aynı); dışarıdan
// window.setReaderFocusMode(force) ile sıfırlanır.
(function () {
    let focusMode = false;

    function toggleFocusMode(force) {
        const next = force !== undefined ? !!force : !focusMode;
        if (next === focusMode) return;
        focusMode = next;
        document.body.classList.toggle('focus-mode', next);
        document.getElementById('focus-toggle-btn')?.setAttribute('aria-pressed', String(next));
    }

    window.setReaderFocusMode = (force) => toggleFocusMode(force);

    window.bindFocusMode = (hasCurrentBook) => {
        document.getElementById('focus-toggle-btn')?.addEventListener('click', () => toggleFocusMode());
        document.getElementById('focus-exit-btn')?.addEventListener('click', () => toggleFocusMode(false));
        // Odak eylemleri gizli üst bar düğmelerine vekâlet eder (tek işleyici kalır).
        document.getElementById('focus-bookmark-btn')?.addEventListener('click', () => {
            document.getElementById('bookmark-toggle-btn')?.click();
        });
        document.getElementById('focus-library-btn')?.addEventListener('click', () => {
            document.getElementById('back-to-library')?.click();
        });
        document.addEventListener('keydown', (e) => {
            if (e.defaultPrevented) return; // bağlam menüsü Esc'i öncelikli işler
            if (e.key === 'Escape' && focusMode) {
                toggleFocusMode(false);
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const t = e.target;
            if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
            if (e.key.toLowerCase() === 'f' && hasCurrentBook?.()) {
                e.preventDefault();
                toggleFocusMode();
            }
        });
    };
})();
