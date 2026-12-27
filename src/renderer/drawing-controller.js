// Dokunmatik çizim/vurgu denetleyici.
// PDF sayfaları ve EPUB iframe'i üzerine şeffaf canvas katmanı ekler,
// pointer/touch olaylarıyla çizim yapar, SharedDrawingAnnotations ile saklar.
(function () {
    let active = false;
    let facade = null; // { getCurrentBook, getCurrentFormat, getPdfViewer, getEpubViewer }

    // DOM öğeleri
    let overlayCanvas = null;
    let ctx = null;
    let isDrawing = false;
    let currentStroke = null;

    // Ayarlar
    let tool = 'pen'; // 'pen' | 'highlighter' | 'eraser'
    let color = '#ff0000';
    let width = 4;
    let opacity = 1;

    // Mevcut konum
    let currentBookId = null;
    let currentFormat = null;
    let currentPage = 1;
    let strokePage = 1; // çizginin başladığı PDF sayfası
    let observer = null;
    const PAGE_WINDOW = 3; // bellek için yalnız yakın sayfalara katman açılır

    const getStorage = () => facade?.getLibrary?.()?.storage || window.Storage;
    const pdfRoot = () => {
        if (currentFormat !== 'pdf') return null;
        const el = document.getElementById('pdf-container');
        return el?.querySelectorAll ? el : null;
    };

    function init(nextFacade) {
        facade = nextFacade || null;
        createOverlay();
        bindUI();
        bindPointerEvents();
        watchPdf();
    }

    function createOverlay() {
        overlayCanvas = document.createElement('canvas');
        overlayCanvas.className = 'drawing-overlay';
        overlayCanvas.style.position = 'absolute';
        overlayCanvas.style.top = '0';
        overlayCanvas.style.left = '0';
        overlayCanvas.style.width = '100%';
        overlayCanvas.style.height = '100%';
        overlayCanvas.style.pointerEvents = active ? 'auto' : 'none';
        overlayCanvas.style.zIndex = '100';
        overlayCanvas.style.display = 'none';
        document.body?.appendChild(overlayCanvas);
        ctx = overlayCanvas.getContext('2d');
    }

    function bindUI() {
        // Araç seçimi (toolbar'a eklenecek düğmeler)
        const btnPen = document.getElementById('btn-draw-pen');
        const btnHighlighter = document.getElementById('btn-draw-highlighter');
        const btnEraser = document.getElementById('btn-draw-eraser');
        const btnClear = document.getElementById('btn-draw-clear');

        btnPen?.addEventListener('click', () => { tool = 'pen'; width = 4; opacity = 1; updateUI(); });
        btnHighlighter?.addEventListener('click', () => { tool = 'highlighter'; width = 12; opacity = 0.4; updateUI(); });
        btnEraser?.addEventListener('click', () => { tool = 'eraser'; width = 16; opacity = 1; updateUI(); });
        btnClear?.addEventListener('click', clearCurrentPage);
    }

    function bindPointerEvents(canvas = overlayCanvas) {
        if (!canvas) return;

        const start = (e) => {
            if (!active) return;
            overlayCanvas = canvas;
            ctx = canvas.getContext('2d');
            strokePage = Number(canvas.dataset?.page) || currentPage;
            const rect = overlayCanvas.getBoundingClientRect();
            const x = (e.clientX - rect.left) * (overlayCanvas.width / rect.width);
            const y = (e.clientY - rect.top) * (overlayCanvas.height / rect.height);
            isDrawing = true;
            currentStroke = { tool, color: tool === 'eraser' ? '#ffffff' : color, width, opacity, points: [{ x, y }] };
            drawPoint(x, y);
        };

        const move = (e) => {
            if (!isDrawing) return;
            const rect = overlayCanvas.getBoundingClientRect();
            const x = (e.clientX - rect.left) * (overlayCanvas.width / rect.width);
            const y = (e.clientY - rect.top) * (overlayCanvas.height / rect.height);
            currentStroke.points.push({ x, y });
            drawLineTo(x, y);
        };

        const end = () => {
            if (!isDrawing) return;
            isDrawing = false;
            saveStroke(currentStroke);
            currentStroke = null;
        };

        canvas.addEventListener('pointerdown', start);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('pointerleave', end);
    }

    function setStrokeStyle(stroke) {
        if (!ctx) return;
        ctx.save();
        ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.width;
        ctx.globalAlpha = stroke.opacity;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
    }

    function drawPoint(x, y) {
        const ink = tool === 'eraser' ? '#ffffff' : color;
        setStrokeStyle({ tool, color: ink, width, opacity });
        ctx.beginPath();
        ctx.arc(x, y, width / 2, 0, Math.PI * 2);
        ctx.fillStyle = ink;
        ctx.globalAlpha = opacity;
        ctx.fill();
        ctx.restore();
    }

    function drawLineTo(x, y) {
        if (!ctx || !currentStroke) return;
        setStrokeStyle(currentStroke);
        ctx.beginPath();
        const prev = currentStroke.points[currentStroke.points.length - 2];
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.restore();
    }

    function saveStroke(stroke) {
        if (!currentBookId || !currentFormat || !stroke) return;
        const pageNum = currentFormat === 'pdf' ? strokePage : 1; // EPUB: tek sayfa gibi değer
        window.SharedDrawingAnnotations?.addStroke(getStorage(), currentBookId, pageNum, stroke);
    }

    function clearCurrentPage() {
        if (!ctx || !currentBookId) return;
        const layer = pdfRoot()?.querySelector(`.drawing-page-layer[data-page="${currentPage}"]`);
        const target = layer || overlayCanvas;
        target.getContext('2d').clearRect(0, 0, target.width, target.height);
        window.SharedDrawingAnnotations?.clear(getStorage(), currentBookId, currentPage);
    }

    function toggleDrawingMode() {
        active = !active;
        if (overlayCanvas) {
            if (active) syncFromReader();
            const paged = !!pdfRoot();
            overlayCanvas.style.display = active && !paged ? 'block' : 'none';
            overlayCanvas.classList.toggle('active', active && !paged);
            overlayCanvas.style.pointerEvents = active && !paged ? 'auto' : 'none';
            if (paged) syncPdfLayers();
        }
        updateUI();
        const btn = document.getElementById('btn-draw-toggle');
        if (btn) btn.classList.toggle('active', active);
        diagAction?.('drawing-toggle', { active });
    }

    function updateUI() {
        const activeTool = document.getElementById(`btn-draw-${tool}`);
        ['pen', 'highlighter', 'eraser'].forEach(t => {
            const b = document.getElementById(`btn-draw-${t}`);
            if (b) b.classList.toggle('active', t === tool);
        });
    }

    // PDF sayfa değiştiğinde çağrılır
    function onPageChange(pageNum, bookId, format) {
        currentPage = pageNum;
        currentBookId = bookId || facade?.getCurrentBook?.()?.id || null;
        currentFormat = format;
        if (!overlayCanvas) return;
        if (pdfRoot()) {
            overlayCanvas.style.display = 'none';
            syncPdfLayers();
            return;
        }
        if (active) {
            overlayCanvas.style.display = 'block';
            overlayCanvas.classList.add('active');
            overlayCanvas.style.pointerEvents = 'auto';
        }
        mount();
        redrawSaved();
    }

    // PDF: her yakın sayfanın kendi katmanı vardır; kayıtlı çizimler mod kapalıyken de görünür.
    function syncPdfLayers() {
        const root = pdfRoot();
        if (!root || !currentBookId) return;
        for (const host of root.querySelectorAll('.pdf-page-container')) {
            const page = Number(host.dataset.page);
            let layer = host.querySelector('.drawing-page-layer');
            const near = Math.abs(page - currentPage) <= PAGE_WINDOW && host.clientWidth > 0;
            const saved = near ? window.SharedDrawingAnnotations?.load(getStorage(), currentBookId, page) : null;
            if (!near || (!active && !saved?.strokes.length)) { layer?.remove(); continue; }
            const height = Math.round(1000 * host.clientHeight / host.clientWidth);
            if (!layer || layer.dataset.book !== String(currentBookId) || layer.height !== height) {
                layer?.remove();
                layer = document.createElement('canvas');
                layer.className = 'drawing-page-layer';
                layer.dataset.page = String(page);
                layer.dataset.book = String(currentBookId);
                layer.width = 1000;
                layer.height = height;
                host.style.position = 'relative';
                host.appendChild(layer);
                bindPointerEvents(layer);
                if (saved) paint(layer, saved.strokes);
            }
            layer.classList.toggle('active', active);
        }
    }

    function paint(canvas, strokes) {
        const previous = ctx;
        ctx = canvas.getContext('2d');
        strokes.forEach(replayStroke);
        ctx = previous;
    }

    // Kitap açılışı ve yakınlaştırma sayfaları yeniden kurar: katmanları eşitle.
    // (İlk açılışta onPageChange çağrılmadığı için durum okuyucudan alınır.)
    function watchPdf() {
        const root = document.getElementById('pdf-container');
        if (observer || !root?.querySelectorAll || !window.MutationObserver) return;
        let timer = null;
        observer = new window.MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                if (facade?.getCurrentFormat?.() !== 'pdf') return;
                currentFormat = 'pdf';
                currentBookId = facade.getCurrentBook?.()?.id || currentBookId;
                currentPage = facade.getPdfViewer?.()?.getCurrentPage?.() || currentPage;
                syncPdfLayers();
            }, 150);
        });
        observer.observe(root, { childList: true, subtree: true });
    }

    // Katmanı okunan sayfanın üstüne yerleştirir (araç çubuğunu kapatmaz).
    function mount() {
        const selector = currentFormat === 'pdf'
            ? `.pdf-page-container[data-page="${currentPage}"]`
            : '#epub-container';
        const host = document.querySelector?.(selector);
        if (host && overlayCanvas.parentElement !== host) {
            host.style.position = 'relative';
            host.appendChild(overlayCanvas);
        }
        const w = overlayCanvas.clientWidth;
        const h = overlayCanvas.clientHeight;
        // Sabit mantıksal genişlik: yakınlaştırınca çizimler kaymaz.
        overlayCanvas.width = w && h ? 1000 : 800;
        overlayCanvas.height = w && h ? Math.round(1000 * h / w) : 600;
    }

    // Mod açıldığında kitap/sayfa bilgisini okuyucudan alır.
    function syncFromReader() {
        const format = facade?.getCurrentFormat?.();
        if (!format) return;
        const page = format === 'pdf' ? (facade.getPdfViewer?.()?.getCurrentPage?.() || 1) : currentPage;
        onPageChange(page, facade.getCurrentBook?.()?.id, format);
    }

    function redrawSaved() {
        if (!ctx || !currentBookId) return;
        ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
        const saved = window.SharedDrawingAnnotations?.load(getStorage(), currentBookId, currentPage);
        if (!saved) return;
        for (const s of saved.strokes) {
            replayStroke(s);
        }
    }

    function replayStroke(stroke) {
        if (!ctx) return;
        setStrokeStyle(stroke);
        const pts = stroke.points;
        if (pts.length === 0) return;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
        ctx.restore();
    }

    window.DrawingController = {
        init,
        toggleDrawingMode,
        onPageChange,
        isActive: () => active,
    };
})();
