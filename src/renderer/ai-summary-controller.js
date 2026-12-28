// AI destekli özet ve soru-cevap denetleyici (yerel, offline).
// Mevcut sayfa içeriğini alır, SharedTextSummary ile özetler ve soru-cevap yapar.
// Sonuçları kenar menüsü paneli veya modal üzerinde gösterir.
(function () {
    let facade = null; // { getCurrentBook, getCurrentFormat, getEpubViewer, getPdfViewer, getSidebarOpen, setSidebarOpen }
    let summaryPanel = null;
    let isSummaryOpen = false;

    // Mevcut sayfa metnini çıkar
    async function getCurrentPageText() {
        const format = facade?.getCurrentFormat?.();

        if (format === 'epub') {
            const viewer = window.EpubViewer?.instance;
            if (!viewer || !viewer.getRendition) return '';
            const iframe = document.querySelector('#epub-container iframe');
            if (!iframe || !iframe.contentDocument) return '';
            return iframe.contentDocument.body?.innerText || '';
        }

        if (format === 'pdf') {
            const viewer = facade?.getPdfViewer?.() || window.PdfViewer?.instance;
            if (!viewer) return '';
            // PdfViewer'ın kendi getCurrentPageText metodunu kullan (varsa)
            if (typeof viewer.getCurrentPageText === 'function') {
                return viewer.getCurrentPageText();
            }
            const pageNum = viewer.getCurrentPage?.() || 1;
            const textLayer = document.querySelector(`.pdf-page-container[data-page="${pageNum}"] .textLayer`);
            if (textLayer) return textLayer.innerText || '';
            return '';
        }

        return '';
    }

    // Özet paneli oluştur/göster
    function ensurePanel() {
        if (summaryPanel) return summaryPanel;
        const panel = document.createElement('div');
        panel.className = 'sidebar ai-summary-panel hidden';
        panel.setAttribute?.('role', 'region');
        panel.setAttribute?.('aria-label', window.I18n?.t?.('ai.title') || 'AI Özet ve Soru-Cevap');
        panel.innerHTML = `
            <div class="sidebar-header">
                <h3 id="ai-summary-title"></h3>
                <button type="button" class="link-button" id="ai-summary-close" aria-label="Kapat">✕</button>
            </div>
            <div class="ai-summary-content">
                <div class="ai-section">
                    <label class="ai-label" id="ai-summary-label"></label>
                    <div id="ai-summary-result" class="ai-result"></div>
                    <button type="button" class="link-button ai-btn" id="ai-summary-btn"></button>
                </div>
                <div class="ai-section">
                    <label class="ai-label" id="ai-qa-label"></label>
                    <input type="text" id="ai-question-input" placeholder="" class="ai-input">
                    <button type="button" class="link-button ai-btn" id="ai-ask-btn"></button>
                    <div id="ai-answer-result" class="ai-result"></div>
                </div>
                <div class="ai-meta" id="ai-meta"></div>
            </div>
        `;
        document.body.appendChild(panel);
        summaryPanel = panel;

        const closeBtn = panel.querySelector('#ai-summary-close');
        closeBtn?.addEventListener('click', () => closePanel());

        const summaryBtn = panel.querySelector('#ai-summary-btn');
        summaryBtn?.addEventListener('click', async () => {
            const text = await getCurrentPageText();
            if (!text) {
                document.getElementById('ai-summary-result').textContent = window.I18n?.t?.('ai.noContent') || 'İçerik bulunamadı';
                return;
            }
            const result = window.SharedTextSummary?.summarize?.(text, 3) || { summary: '', keywords: [] };
            document.getElementById('ai-summary-result').textContent = result.summary;
            const meta = panel.querySelector('#ai-meta');
            if (result.keywords && result.keywords.length) {
                // Anahtar sözcükler kitap metninden gelir (güvenilmeyen girdi): DOM API ile yazılır.
                const strong = document.createElement('strong');
                strong.textContent = `${window.I18n?.t?.('ai.keywords') || 'Anahtar Kelimeler'}:`;
                meta.replaceChildren(strong, document.createTextNode(` ${result.keywords.join(', ')}`));
            }
            const ratio = window.SharedTextSummary?.compressionRatio?.(result.summary, text);
            if (ratio) {
                const ratioEl = document.createElement('div');
                ratioEl.className = 'ai-compression';
                ratioEl.textContent = `${window.I18n?.t?.('ai.compression') || 'Sıkıştırma'}: %${ratio}`;
                meta.appendChild(ratioEl);
            }
        });

        const askBtn = panel.querySelector('#ai-ask-btn');
        const questionInput = panel.querySelector('#ai-question-input');
        const answerResult = panel.querySelector('#ai-answer-result');
        askBtn?.addEventListener('click', async () => {
            const q = questionInput?.value?.trim();
            if (!q) return;
            const text = await getCurrentPageText();
            if (!text) {
                answerResult.textContent = window.I18n?.t?.('ai.noContent') || 'İçerik bulunamadı';
                return;
            }
            const result = window.SharedTextSummary?.answerQuestion?.(text, q, 3) || { answer: '', score: 0 };
            answerResult.textContent = result.answer || (window.I18n?.t?.('ai.noAnswer') || 'Cevap bulunamadı');
        });

        questionInput?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') askBtn?.click();
        });

        return panel;
    }

    function openPanel() {
        const panel = ensurePanel();
        panel.classList.remove('hidden');
        isSummaryOpen = true;
        if (facade?.setSidebarOpen) facade.setSidebarOpen(true, true);
        // Başlık ve etiketleri dil uygula
        document.getElementById('ai-summary-title').textContent = window.I18n?.t?.('ai.title') || 'AI Özet ve Soru-Cevap';
        document.getElementById('ai-summary-label').textContent = window.I18n?.t?.('ai.summary') || 'Özet';
        document.getElementById('ai-summary-btn').textContent = window.I18n?.t?.('ai.summarize') || 'Özetle';
        document.getElementById('ai-qa-label').textContent = window.I18n?.t?.('ai.question') || 'Soru';
        document.getElementById('ai-question-input').placeholder = window.I18n?.t?.('ai.questionPlaceholder') || 'Sorunuzu yazın...';
        document.getElementById('ai-ask-btn').textContent = window.I18n?.t?.('ai.ask') || 'Sor';
        // Özetlemeye başla
        const summaryBtn = panel.querySelector('#ai-summary-btn');
        if (summaryBtn) summaryBtn.click();
    }

    function closePanel() {
        if (summaryPanel) summaryPanel.classList.add('hidden');
        isSummaryOpen = false;
        if (facade?.setSidebarOpen) facade.setSidebarOpen(false, true);
    }

    function togglePanel() {
        if (isSummaryOpen) closePanel();
        else openPanel();
    }

    function isOpen() {
        return isSummaryOpen;
    }

    window.AISummaryController = {
        init(nextFacade) {
            facade = nextFacade || null;
        },
        toggle: togglePanel,
        open: openPanel,
        close: closePanel,
        isOpen,
    };
})();
