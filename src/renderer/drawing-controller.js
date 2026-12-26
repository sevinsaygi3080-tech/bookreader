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

    function init(nextFacade) {
        facade = nextFacade || null;
        createOverlay();
        bindUI();
        bindPointerEvents();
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

    function bindPointerEvents() {
        if (!overlayCanvas) return;

        const start = (e) => {
            if (!active) return;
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

        overlayCanvas.addEventListener('pointerdown', start);
        overlayCanvas.addEventListener('pointermove', move);
        overlayCanvas.addEventListener('pointerup', end);
        overlayCanvas.addEventListener('pointercancel', end);
        overlayCanvas.addEventListener('pointerleave', end);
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
        const pageNum = currentFormat === 'pdf' ? currentPage : 1; // EPUB: tek sayfa gibi değer
        const lib = facade?.getLibrary?.();
        const storage = lib?.storage || window.Storage;
        window.SharedDrawingAnnotations?.addStroke(storage, currentBookId, pageNum, stroke);
    }

    function clearCurrentPage() {
        if (!ctx || !currentBookId) return;
        ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
        const lib = facade?.getLibrary?.();
        const storage = lib?.storage || window.Storage;
        window.SharedDrawingAnnotations?.clear(storage, currentBookId, currentPage);
    }

    function toggleDrawingMode() {
        active = !active;
        if (overlayCanvas) {
            overlayCanvas.style.display = active ? 'block' : 'none';
            if (active) syncFromReader();
            overlayCanvas.classList.toggle('active', active);
            overlayCanvas.style.pointerEvents = active ? 'auto' : 'none';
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
        mount();
        redrawSaved();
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
        const lib = facade?.getLibrary?.();
        const storage = lib?.storage || window.Storage;
        const saved = window.SharedDrawingAnnotations?.load(storage, currentBookId, currentPage);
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
