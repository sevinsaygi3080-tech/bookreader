/**
 * PDF Toolbar Component
 * Modern ES6+ implementation with dropdown menus
 * Features: Zoom, Search, Print, Rotate controls
 * 
 * @author BookReader Team
 * @version 1.0.0
 */

class PDFToolbar {
  // Private fields
  #container = null;
  #pdfViewer = null;
  #isVisible = false;
  #searchResults = [];
  #currentResultIndex = -1;
  #searchAbort = null;
  #wholeWord = false;
  #currentQuery = '';
  #pdfFileName = 'unknown';
  
  // CSS Selectors
  static SELECTORS = {
    CONTAINER: '#pdf-toolbar',
    ZOOM_DROPDOWN: '#zoom-dropdown',
    SEARCH_DROPDOWN: '#search-dropdown',
    TOOLS_DROPDOWN: '#tools-dropdown',
    ZOOM_LEVEL: '#zoom-level-display'
  };

  // Icons using Material Design
  static ICONS = {
    ZOOM_IN: 'zoom_in',
    ZOOM_OUT: 'zoom_out',
    FIT_WIDTH: 'fit_screen',
    RESET: 'refresh',
    SEARCH: 'search',
    CLEAR: 'clear',
    PRINT: 'print',
    ROTATE_LEFT: 'rotate_left',
    ROTATE_RIGHT: 'rotate_right',
    MORE: 'more_vert',
    ARROW_DOWN: 'keyboard_arrow_down'
  };

  /**
   * @param {string} containerSelector - CSS selector for toolbar container
   * @param {PdfViewer} pdfViewer - PDF viewer instance
   */
  constructor(containerSelector, pdfViewer) {
    this.#container = document.querySelector(containerSelector);
    this.#pdfViewer = pdfViewer;
    
    if (!this.#container) {
      throw new Error(`Toolbar container not found: ${containerSelector}`);
    }
    
    this.#init();
  }

  /**
   * Initialize toolbar
   * @private
   */
  #init() {
    this.#render();
    this.#attachEventListeners();
    this.#setupKeyboardShortcuts();
  }

  /**
   * Render toolbar HTML structure - Direct buttons (no dropdown)
   * @private
   */
  #render() {
    const template = `
      <div class="pdf-toolbar__row">
        <!-- Sayfa gezinmesi ve sesli okuma (zoom'un soluna) -->
        <div class="pdf-toolbar__nav-group" role="group" aria-label="Sayfa gezinmesi ve sesli okuma">
          <button type="button" class="skip-link" id="skip-to-content">İçeriğe geç</button>
          <button class="prev hidden pdf-toolbar__btn" id="reader-prev" aria-label="Önceki sayfa" title="Önceki sayfa">
            <span class="material-icons-outlined">chevron_left</span>
          </button>
          <button class="next hidden pdf-toolbar__btn" id="reader-next" aria-label="Sonraki sayfa" title="Sonraki sayfa">
            <span class="material-icons-outlined">chevron_right</span>
          </button>
          <span class="loc" id="reader-loc" aria-live="polite" aria-atomic="true"></span>
          <input type="number" id="reader-page-input" class="reader-page-input" min="1" step="1"
                 aria-label="Sayfa numarasına git" title="Sayfa numarasına git">
          <div class="tts-controls" role="group" aria-label="Sesli okuma">
            <button type="button" class="tts-btn" id="tts-play" aria-label="Sesli okumayı başlat veya duraklat" aria-pressed="false">
              <i class="icon material-icons-outlined">play_arrow</i>
            </button>
            <button type="button" class="tts-btn" id="tts-stop" aria-label="Sesli okumayı durdur">
              <i class="icon material-icons-outlined">stop</i>
            </button>
            <select id="tts-rate-select" class="pdf-toolbar__select" aria-label="Okuma hızı" title="Okuma hızı">
              <option value="0.75">0.75x</option>
              <option value="1" selected>1x</option>
              <option value="1.25">1.25x</option>
              <option value="1.5">1.5x</option>
            </select>
            <label class="tts-continuous-label" title="Sayfa bitince sonraki sayfaya geç">
              <input type="checkbox" id="tts-continuous"> Sürekli
            </label>
            <span class="tts-status" role="status" aria-live="polite"></span>
          </div>
        </div>

        <span class="pdf-toolbar__divider"></span>

        <!-- Zoom Controls -->
        <button class="pdf-toolbar__btn" data-action="zoom-in" title="Yakınlaştır (+)">
          <span class="material-icons-outlined">zoom_in</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="zoom-out" title="Uzaklaştır (-)">
          <span class="material-icons-outlined">zoom_out</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="fit-width" title="Genişliğe Sığdır (W)">
          <span class="material-icons-outlined">fit_screen</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="fit-page" title="Sayfaya Sığdır (F)">
          <span class="material-icons-outlined">aspect_ratio</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="reset-zoom" title="Sıfırla (0)">
          <span class="material-icons-outlined">refresh</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="toggle-crop" title="Kenarları kırp (taranmış PDF)" aria-label="Kenarları kırp">
          <span class="material-icons-outlined">crop</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="toggle-thumbs" title="Sayfa minyatürleri" aria-label="Sayfa minyatürleri">
          <span class="material-icons-outlined">view_sidebar</span>
        </button>
        
        <span class="pdf-toolbar__divider"></span>
        
        <!-- Arama yalnızca sağ kenar menüsünde (sidebar) yapılır -->
        
        <!-- Tools -->
        <button class="pdf-toolbar__btn" data-action="highlight" title="Seçili metni vurgula">
          <span class="material-icons-outlined">highlight</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="delete-highlights" title="Vurguları sil">
          <span class="material-icons-outlined">ink_eraser</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="export-highlights" title="Vurguları dışa aktar">
          <span class="material-icons-outlined">file_download</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="night-mode" title="Gece modu">
          <span class="material-icons-outlined">dark_mode</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="pan-mode" title="El ile kaydırma (fareyle tutup sürükle)">
          <span class="material-icons-outlined">pan_tool</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="ocr-page" title="Bu sayfayı OCR ile tanı">
          <span class="material-icons-outlined">text_fields</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="ocr-book" title="Kitabı OCR ile tara (tüm taranmış sayfalar)">
          <span class="material-icons-outlined">document_scanner</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="ocr-edit" title="OCR metnini düzenle">
          <span class="material-icons-outlined">edit_note</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="ocr-cancel" title="Süren toplu OCR'ı durdur" hidden>
          <span class="material-icons-outlined">cancel</span>
        </button>
        <select id="ocr-language-select" class="pdf-toolbar__select" aria-label="OCR dili" title="OCR dili">
          <option value="tur">TR</option>
          <option value="eng">EN</option>
        </select>
        <button class="pdf-toolbar__btn" data-action="print" title="Yazdır (Ctrl+P)">
          <span class="material-icons-outlined">print</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="rotate-left" title="Sola Döndür (Shift+R)">
          <span class="material-icons-outlined">rotate_left</span>
        </button>
        <button class="pdf-toolbar__btn" data-action="rotate-right" title="Sağa Döndür (R)">
          <span class="material-icons-outlined">rotate_right</span>
        </button>
        
        <span class="pdf-toolbar__divider"></span>
        
        <!-- Zoom Level -->
        <span id="ocr-progress" class="pdf-toolbar__counter" hidden></span>
        <span id="zoom-level-display" class="pdf-toolbar__zoom-text">100%</span>
      </div>
    `;

    this.#container.innerHTML = template;
    this.#container.classList.add('pdf-toolbar');
  }

  /**
   * Attach event listeners - Direct button clicks
   * @private
   */
  #attachEventListeners() {
    // All buttons with data-action
    this.#container.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const action = btn.dataset.action;
        console.log('[PDFToolbar] Button clicked:', action);
        this.#handleAction(action);
      });
    });

    // OCR dili değişimi uygulama ayarı olarak kaydedilir
    this.#container.querySelector('#ocr-language-select')?.addEventListener('change', (e) => {
      window.dispatchEvent(new CustomEvent('ocr-language-change', { detail: { lang: e.target.value } }));
    });

    // Sayfa numarası alanı: Enter/değişimde o sayfaya atla (sınırlar içinde kırpılır)
    const pageInput = this.#container.querySelector('#reader-page-input');
    const goToInputPage = () => {
      const total = this.#pdfViewer?.getTotalPages?.() || 0;
      const n = Math.round(Number(pageInput.value));
      if (total > 0 && Number.isFinite(n)) {
        this.#pdfViewer.goToPage(Math.max(1, Math.min(total, n)));
      }
    };
    pageInput?.addEventListener('change', goToInputPage);
    pageInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        goToInputPage();
      }
    });
  }

  /**
   * Setup keyboard shortcuts
   * @private
   */
  #setupKeyboardShortcuts() {
    this._keydownHandler = (e) => {
      if (!this.#isVisible) return;

      // F4: Esc arama sonuçlarını ve vurguları temizler
      if (e.key === 'Escape') {
        this.clearSearch();
        return;
      }

      // Yazı alanlarında kısayollar devre dışı; arama sidebar'daki Enter ile yapılır (Y8)
      const isTyping = e.target.tagName === 'INPUT' ||
                       e.target.tagName === 'TEXTAREA' ||
                       e.target.isContentEditable;
      if (isTyping) return;

      // Arama sonuçlarında ↑/↓ ile gezinme (kılavuzdaki klavye kısayolu)
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const nav = document.querySelector('.sidebar .search-nav');
        if (nav && !nav.hidden && this.#searchResults.length > 0) {
          e.preventDefault();
          const action = e.key === 'ArrowUp' ? 'prev' : 'next';
          document.querySelector(`[data-search-nav="${action}"]`)?.click();
        }
        return;
      }

      // Ctrl/Cmd yalnızca burada ele alınır (Y7) - diğerleri sisteme bırakılır
      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'p') {
          e.preventDefault();
          this.#handleAction('print');
        }
        // Ctrl/Cmd + H artık global tam ekran kısayolu (script.js); burada işlem yapılmaz.
        return;
      }
      if (e.altKey) return;

      // EPUB modunda +/- EPUB yazı boyutuna ayrılmıştır (script.js'te işlenir)
      if (document.querySelector('.app')?.classList.contains('mode-epub')) return;

      const shortcuts = {
        '+': () => this.#handleAction('zoom-in'),
        '=': () => this.#handleAction('zoom-in'),
        '-': () => this.#handleAction('zoom-out'),
        '_': () => this.#handleAction('zoom-out'),
        '0': () => this.#handleAction('reset-zoom'),
        'w': () => this.#handleAction('fit-width'),
        'W': () => this.#handleAction('fit-width'),
        'f': () => this.#handleAction('fit-page'),
        'F': () => this.#handleAction('fit-page'),
        'r': () => this.#handleAction('rotate-right'),
        'R': () => this.#handleAction(e.shiftKey ? 'rotate-left' : 'rotate-right')
      };

      const handler = shortcuts[e.key];
      if (handler) {
        e.preventDefault();
        handler();
      }
    };
    document.addEventListener('keydown', this._keydownHandler);
  }

  /**
   * Handle toolbar actions
   * @param {string} action - Action name
   * @private
   */
  #handleAction(action) {
    if (!this.#pdfViewer) {
      console.warn('PDF viewer not available');
      return;
    }

    const actions = {
      'zoom-in': () => {
        this.#pdfViewer.zoomIn();
        this.#updateZoomDisplay();
      },
      'zoom-out': () => {
        this.#pdfViewer.zoomOut();
        this.#updateZoomDisplay();
      },
      'fit-width': () => {
        this.#pdfViewer.fitToWidth();
        this.#updateZoomDisplay();
      },
      'fit-page': () => {
        this.#pdfViewer.fitToPage();
        this.#updateZoomDisplay();
      },
      'reset-zoom': () => {
        this.#pdfViewer.resetZoom();
        this.#updateZoomDisplay();
      },
      'toggle-crop': () => this.#pdfViewer.toggleCrop?.(),
      'toggle-thumbs': () => this.#pdfViewer.toggleThumbs?.(),
      'highlight': () => this.#pdfViewer.highlightSelection?.(),
      'delete-highlights': () => this.#pdfViewer.deleteHighlights?.(),
      'export-highlights': () => {
        const md = this.#pdfViewer.exportHighlights?.();
        if (md) window.showToast?.('success', (globalThis.I18n?.t?.('hl.mdCopied') ?? 'Vurgular panoya kopyalandı (Markdown).'));
      },
      'ocr-page': () => this.#pdfViewer.recognizeCurrentPage?.(),
      'ocr-book': () => window.bookReaderApp?.startOcrBatch?.('missing-text'),
      'ocr-edit': () => window.bookReaderApp?.editOcrPage?.(),
      'ocr-cancel': () => window.bookReaderApp?.cancelOcr?.(),
      'night-mode': () => this.#pdfViewer.toggleNightMode?.(),
      'pan-mode': () => this.#pdfViewer.togglePanMode?.(),
      'print': () => this.#pdfViewer.printPdf(),
      'rotate-left': () => this.#pdfViewer.rotateLeft(),
      'rotate-right': () => this.#pdfViewer.rotateRight(),
      // Arama ve sonuç gezinmesi yalnızca sidebar üzerinden yapılır
    };

    const handler = actions[action];
    if (handler) {
      handler();
    } else {
      console.warn(`Unknown action: ${action}`);
    }
  }

  /**
   * Perform search
   * @private
   */
  async #performSearch(query) {
    query = String(query || '').trim();
    if (!query) return;
    this.#currentQuery = query;

    // Önceki aramayı iptal et; yeni arama kendi AbortController'ını kullanır
    if (this.#searchAbort) this.#searchAbort.abort();
    const controller = new AbortController();
    this.#searchAbort = controller;

    const nav = document.querySelector('.sidebar .search-nav');
    const counter = document.querySelector('.sidebar .search-counter');
    const cancelBtn = document.querySelector('[data-search-nav="cancel"]');
    if (nav) nav.hidden = false;
    if (cancelBtn) cancelBtn.hidden = false;
    const total = this.#pdfViewer.getTotalPages?.() || 0;
    if (counter) counter.textContent = `0/${total}`;

    try {
      // Sayfa sayfa ilerleme + iptal desteği
      const pageResults = await this.#pdfViewer.searchText(query, {
        wholeWord: this.#wholeWord,
        signal: controller.signal,
        onProgress: ({ done, total: pages }) => {
          const c = document.querySelector('.sidebar .search-counter');
          if (c) c.textContent = `${done}/${pages} sayfa`;
        },
      });
      this.#searchResults = [];
      
      pageResults.forEach(pageResult => {
        pageResult.matches.forEach((match, idx) => {
          this.#searchResults.push({
            page: pageResult.page,
            matchIndex: idx,
            text: match.text,
            pageText: pageResult.pageText,
            index: match.index // Y11: gerçek eşleşme konumu
          });
        });
      });
      
      this.#pdfViewer.highlightSearchResults(pageResults, query);
      
      if (this.#searchResults.length > 0) {
        this.#currentResultIndex = 0;
        this.#goToCurrentResult();
      }
      this.#populateResultsPanel(query);
      this.#updateSearchCounter();
      
      // Log search results to TOML
      this.#logSearchToToml(query);
    } catch (error) {
      if (error?.name === 'AbortError') {
        const c = document.querySelector('.sidebar .search-counter');
        if (c) c.textContent = 'iptal edildi';
        this.#searchResults = [];
        this.#currentResultIndex = -1;
        this.#pdfViewer.clearSearchHighlights?.();
        this.#populateResultsPanel(query);
      } else {
        console.error('Search failed:', error);
        const list = document.querySelector('.sidebar .search-results');
        if (list) {
          const err = document.createElement('div');
          err.className = 'pdf-toolbar__no-results';
          err.textContent = `Arama hatası: ${error?.message || error}`;
          list.replaceChildren(err);
        }
        this.#updateSearchCounter();
      }
    } finally {
      this.#searchAbort = null;
      if (cancelBtn) cancelBtn.hidden = true;
    }
  }

  /**
   * Sidebar arama kutusundan gelen sorguyla PDF araması yapar
   * @public
   */
  searchInPdf(query) {
    return this.#performSearch(query);
  }

  nextResult() { this.#navigateResult(1); }
  prevResult() { this.#navigateResult(-1); }

  setWholeWord(value) {
    this.#wholeWord = !!value;
  }
  clearSearch() { this.#clearSearch(); }
  cancelSearch() { this.#searchAbort?.abort(); }

  // Arama sonuçlarını Markdown veya CSV olarak dışa aktar
  async exportSearchResults(format = 'md') {
    if (!window.electronAPI?.exportSearchResults) return;
    const isCsv = format === 'csv';
    const args = {
      query: this.#currentQuery,
      book: this.#pdfFileName,
      results: this.#searchResults.map((r, i) => ({
        page: r.page,
        index: i + 1,
        text: r.text,
      })),
    };
    const content = isCsv ? SharedSearchExport.toCsv(args) : SharedSearchExport.toMarkdown(args);
    const defaultName = `arama-${this.#currentQuery || 'sonuclar'}-${new Date().toISOString().slice(0, 10)}.${isCsv ? 'csv' : 'md'}`;
    const result = await window.electronAPI.exportSearchResults(content, defaultName);
    const status = document.querySelector('.sidebar .search-counter');
    if (status && !result.canceled) {
      status.textContent = result.success ? (globalThis.I18n?.t?.('export.done') ?? 'Dışa aktarıldı') : (globalThis.I18n?.t?.('export.error') ?? 'Dışa aktarma hatası');
    }
  }

  /**
   * Log search results to TOML file via main process
   * @param {string} query - Search query
   * @private
   */
  async #logSearchToToml(query) {
    try {
      if (window.electronAPI && window.electronAPI.logSearchResults) {
        const logData = {
          query: query,
          timestamp: new Date().toISOString(),
          totalResults: this.#searchResults.length,
          pdfFile: this.#pdfFileName,
          results: this.#searchResults.map(r => ({
            page: r.page,
            text: r.text
          }))
        };
        
        const result = await window.electronAPI.logSearchResults(logData);
        if (result.success) {
          console.log('[PDFToolbar] Search results logged to:', result.filePath);
        } else {
          console.error('[PDFToolbar] Failed to log search results:', result.error);
        }
      }
    } catch (error) {
      console.error('[PDFToolbar] Error logging search results:', error);
    }
  }

  /**
   * Navigate to search result
   * @param {number} direction - -1 for previous, 1 for next
   * @private
   */
  #navigateResult(direction) {
    if (this.#searchResults.length === 0) return;
    
    this.#currentResultIndex = SharedNavigation.nextIndex(
      this.#currentResultIndex, direction, this.#searchResults.length);
    
    this.#goToCurrentResult();
    this.#updateSearchCounter();
    const items = document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item');
    items.forEach((el, i) => el.classList.toggle('active', i === this.#currentResultIndex));
  }

  /**
   * Go to current search result
   * @private
   */
  #goToCurrentResult() {
    if (this.#currentResultIndex < 0 || this.#currentResultIndex >= this.#searchResults.length) return;
    
    const result = this.#searchResults[this.#currentResultIndex];
    // Aynı sayfadaki aynı kelimenin kaçıncı tekrarı olduğunu bul (vurgu sırasıyla aynı)
    const occurrence = this.#searchResults
      .slice(0, this.#currentResultIndex)
      .filter(r => r.page === result.page && r.text === result.text).length;
    this.#pdfViewer.scrollToSearchResult(result.page, result.text, occurrence);
  }

  /**
   * Update search counter display
   * @private
   */
  #updateSearchCounter() {
    const nav = document.querySelector('.sidebar .search-nav');
    const counter = document.querySelector('.sidebar .search-counter');
    const hasResults = this.#searchResults.length > 0;

    if (nav) nav.hidden = !hasResults;
    if (counter) {
      counter.textContent = hasResults
        ? `${this.#currentResultIndex + 1}/${this.#searchResults.length}`
        : '0/0';
    }
  }

  /**
   * Clear search
   * @private
   */
  #clearSearch() {
    this.#searchAbort?.abort();
    const box = document.querySelector('.sidebar .search-box');
    if (box) box.value = '';
    this.#searchResults = [];
    this.#currentResultIndex = -1;
    this.#updateSearchCounter();
    const list = document.querySelector('.sidebar .search-results');
    if (list) list.replaceChildren();
    this.#pdfViewer.clearSearchHighlights();
  }

  /**
   * Extract sentence containing the search match
   * @param {string} text - Full text
   * @param {string} match - Matched text
   * @param {number} matchIndex - Index of match in text
   * @returns {object} - Before text, match, after text
   * @private
   */
  #extractSentence(text, match, matchIndex) {
    // Sentence delimiters: . ! ? 。 । newline
    const delimiters = /[.!?。।\n]/;
    
    // Find start of sentence (look backwards from match)
    let sentenceStart = 0;
    for (let i = matchIndex - 1; i >= 0; i--) {
      if (delimiters.test(text[i])) {
        sentenceStart = i + 1;
        break;
      }
    }
    
    // Find end of sentence (look forwards from match end)
    let sentenceEnd = text.length;
    const matchEndIndex = matchIndex + match.length;
    for (let i = matchEndIndex; i < text.length; i++) {
      if (delimiters.test(text[i])) {
        sentenceEnd = i + 1;
        break;
      }
    }
    
    // Extract sentence parts
    const beforeMatch = text.substring(sentenceStart, matchIndex).trimStart();
    const afterMatch = text.substring(matchEndIndex, sentenceEnd).trimEnd();
    
    return { beforeMatch, afterMatch };
  }

  /**
   * Populate search results panel
   * @param {string} query - Search query
   * @private
   */
  #populateResultsPanel(query) {
    // Sonuçlar yalnızca sağ kenar menüsünde listelenir
    const list = document.querySelector('.sidebar .search-results');
    if (!list) return;
    
    list.replaceChildren();

    if (this.#searchResults.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'pdf-toolbar__no-results';
      empty.textContent = `"${query}" için sonuç bulunamadı`;
      list.appendChild(empty);
      return;
    }
    
    this.#searchResults.forEach((result, index) => {
      const item = document.createElement('div');
      item.className = 'pdf-toolbar__result-item';
      if (index === this.#currentResultIndex) item.classList.add('active');
      item.dataset.index = index;
      
      // Y11: arama sırasında kaydedilen gerçek indeksi kullan
      const matchIndex = typeof result.index === 'number'
        ? result.index
        : result.pageText.indexOf(result.text);
      
      // Extract full sentence containing the match
      const { beforeMatch, afterMatch } = this.#extractSentence(
        result.pageText, 
        result.text, 
        matchIndex
      );
      
      // K1: metin ve sorgu HTML olarak yorumlanmasın
      const pageLabel = document.createElement('div');
      pageLabel.className = 'pdf-toolbar__result-page';
      pageLabel.textContent = `Sayfa ${result.page}`;

      const textWrap = document.createElement('div');
      textWrap.className = 'pdf-toolbar__result-text';
      textWrap.append(
        this.#makeTextSpan('pdf-toolbar__result-context', beforeMatch),
        this.#makeTextSpan('pdf-toolbar__result-match', result.text),
        this.#makeTextSpan('pdf-toolbar__result-context', afterMatch)
      );

      item.append(pageLabel, textWrap);
      
      item.addEventListener('click', () => {
        this.#currentResultIndex = index;
        this.#goToCurrentResult();
        this.#updateSearchCounter();
        // Highlight active item
        list.querySelectorAll('.pdf-toolbar__result-item').forEach(el => el.classList.remove('active'));
        item.classList.add('active');
      });
      
      list.appendChild(item);
    });
  }

  /**
   * Metin içeren güvenli span üretir (K1)
   * @private
   */
  #makeTextSpan(className, text) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

  /**
   * Update zoom level display
   * @private
   */
  #updateZoomDisplay() {
    const display = this.#container.querySelector(PDFToolbar.SELECTORS.ZOOM_LEVEL);
    if (display && this.#pdfViewer) {
      const scale = this.#pdfViewer.getScale?.() ?? 1.0;
      display.textContent = `${Math.round(scale * 100)}%`;
    }
  }

  /**
   * Show toolbar
   * @public
   */
  show() {
    this.#container.hidden = false;
    this.#isVisible = true;
    this.#container.classList.add('pdf-toolbar--visible');
  }

  /**
   * Hide toolbar
   * @public
   */
  hide() {
    this.#container.hidden = true;
    this.#isVisible = false;
    this.#container.classList.remove('pdf-toolbar--visible');
  }

  /**
   * Check if toolbar is visible
   * @returns {boolean}
   * @public
   */
  get isVisible() {
    return this.#isVisible;
  }

  /**
   * Destroy toolbar and cleanup
   * @public
   */
  destroy() {
    // D7: klavye dinleyicisini kaldır
    if (this._keydownHandler) {
      document.removeEventListener('keydown', this._keydownHandler);
      this._keydownHandler = null;
    }
    this.#container.innerHTML = '';
    this.#container.classList.remove('pdf-toolbar');
  }

  /**
   * Set PDF file name for logging
   * @param {string} fileName - PDF file name
   * @public
   */
  setPdfFileName(fileName) {
    this.#pdfFileName = fileName || 'unknown';
  }
}

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PDFToolbar };
}
