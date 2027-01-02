// Kitaplık görünümü HTML şablonu. ID'ler davranış kabloları ve testler tarafından kullanılır.
// bookreader-library-template module.
(function (root) {
    const html = `
            <div class="library-header">
                <h1 class="library-title" data-i18n="lib.title">Kitaplık</h1>
                <div class="library-controls">
                    <!-- Birincil satır: günlük akışta sık kullanılan eylemler -->
                    <div class="library-primary-actions">
                        <input type="search" id="library-search" class="library-search" placeholder="Kitap ara..." autocomplete="off" data-i18n-placeholder="lib.search.placeholder" data-i18n-aria="lib.search.aria">
                        <select id="library-sort" class="library-sort" title="Sıralama" data-i18n-title="lib.sort.title" data-i18n-aria="lib.sort.title">
                            <option value="added" data-i18n="lib.sort.added">Eklenme tarihi</option>
                            <option value="recent" data-i18n="lib.sort.recent">Son okunan</option>
                            <option value="title" data-i18n="lib.sort.titleOption">Başlık (A-Z)</option>
                        </select>
                        <select id="library-format-filter" class="library-sort" title="Biçime göre filtrele" aria-label="Biçime göre filtrele" data-i18n-title="lib.filter.title" data-i18n-aria="lib.filter.aria">
                            <option value="all" data-i18n="lib.filter.all">Tümü</option>
                            <option value="pdf">PDF</option>
                            <option value="epub">EPUB</option>
                        </select>
                        <button class="library-add-btn" id="library-add-btn">
                            <i class="material-icons-outlined">add</i>
                            <span data-i18n="lib.add">Kitap Ekle</span>
                        </button>
                        <button class="library-add-btn" id="opds-open-btn" data-i18n="opds.button" data-i18n-title="opds.button" title="OPDS Katalogları">
                            <i class="material-icons-outlined">rss_feed</i>
                            <span data-i18n="opds.button">OPDS Katalogları</span>
                        </button>
                        <button class="library-add-btn" id="library-trash-toggle" data-i18n-title="lib.trash.title" title="Çöp Kutusu">
                            <i class="material-icons-outlined">delete_outline</i>
                            <span data-i18n="lib.trash.title">Çöp Kutusu</span>
                        </button>
                        <button type="button" class="library-add-btn" id="library-global-search-toggle" aria-expanded="false" aria-controls="library-global-search-panel" data-i18n="lib.globalSearch.btn" data-i18n-title="lib.globalSearch.toggle.title" title="Kitapların içeriğinde ara">
                            <i class="material-icons-outlined">search</i>
                            <span data-i18n="lib.globalSearch.btn">Kitaplarda Ara</span>
                        </button>
                        <div class="library-tools">
                            <button type="button" class="library-add-btn" id="library-tools-btn" aria-haspopup="true" aria-expanded="false" aria-controls="library-tools-menu" data-i18n-title="lib.tools.title" title="Diğer araçlar"><i class="material-icons-outlined">more_horiz</i> <span data-i18n="lib.tools">Araçlar</span></button>
                            <div class="library-tools-menu" id="library-tools-menu" hidden>
                                <div class="tools-group">
                                    <div class="tools-group-title" data-i18n="lib.tools.add">Ekle</div>
                                    <input type="url" id="library-url-input" class="library-url-input" placeholder="EPUB/PDF bağlantısı yapıştırın" autocomplete="off" spellcheck="false" data-i18n-placeholder="lib.url.placeholder">
                                    <button class="library-add-btn" id="library-url-add-btn" data-i18n-title="lib.url.button" title="URL'den Ekle">
                                        <i class="material-icons-outlined">link</i>
                                        <span data-i18n="lib.url.button">URL'den Ekle</span>
                                    </button>
                                </div>
                                <div class="tools-group">
                                    <div class="tools-group-title" data-i18n="lib.tools.backup">Yedekleme</div>
                                    <button class="library-add-btn" id="backup-export-btn" data-i18n="lib.backup.export">Yedek Al</button>
                                    <button class="library-add-btn" id="backup-full-btn" title="Kitap dosyalarını da içeren yedek" data-i18n="lib.backup.full" data-i18n-title="lib.backup.full.title">Tam Yedek Al</button>
                                    <label class="backup-encrypt-label">
                                        <input type="checkbox" id="backup-encrypt-check"> <span data-i18n="lib.backup.encrypt">Parola ile şifrele</span>
                                    </label>
                                    <input type="password" id="backup-password" class="backup-password" placeholder="Parola" aria-label="Yedek parolası" autocomplete="off" hidden data-i18n-placeholder="lib.backup.password.placeholder" data-i18n-aria="lib.backup.password.aria">
                                    <label class="backup-encrypt-label">
                                        <input type="checkbox" id="backup-auto-encrypt-check"> <span data-i18n="lib.backup.autoEncrypt">Otomatik yedeği parolayla koru</span>
                                    </label>
                                    <button class="library-add-btn" id="backup-import-btn" data-i18n="lib.backup.import">Yedeği Yükle</button>
                                </div>
                                <div class="tools-group">
                                    <div class="tools-group-title" data-i18n="lib.tools.metadata">Üstveri ve dışa aktarma</div>
                                    <button class="library-add-btn" id="library-enrich-batch-btn" data-i18n="lib.enrichBatch.button" data-i18n-title="lib.enrichBatch.title" title="ISBN veya DOI kayıtlı kitaplardaki eksik bilgileri toplu tamamla">Eksik Üstverileri Tamamla (ISBN/DOI)</button>
                                    <div class="lib-export-row">
                                        <button class="library-add-btn" id="library-export-highlights-btn" data-i18n="lib.exportLibraryHighlights" data-i18n-title="lib.exportLibraryHighlights.title" title="Tüm kitaplardaki vurguları Markdown olarak dışa aktar">Vurguları Dışa Aktar</button>
                                        <span class="lib-export-formats" role="group" aria-label="Dışa aktarma biçimi" data-i18n-aria="lib.exportHighlights.formatGroup">
                                            <button type="button" class="link-button" data-library-highlight-export="csv" title="Vurguları CSV dosyası olarak kaydet" data-i18n-title="notes.exportCsv.title">CSV</button>
                                            <button type="button" class="link-button" data-library-highlight-export="json" title="Vurguları JSON dosyası olarak kaydet" data-i18n-title="notes.exportJson.title">JSON</button>
                                        </span>
                                    </div>
                                    <button class="library-add-btn" id="btn-export-diagnostics" title="Hata bildirimine eklemek için log + sürüm + kitaplık özeti JSON" data-i18n="lib.diagnostics" data-i18n-title="lib.diagnostics.title">Tanılama Raporu</button>
                                    <button class="library-add-btn" id="library-health-btn" data-i18n="lib.health.button" data-i18n-title="lib.health.title" title="Eksik dosya, özet ve yinelenen kayıtları denetle">Kitaplık Denetimi</button>
                                </div>
                                <div class="tools-group">
                                    <div class="tools-group-title" data-i18n="lib.tools.views">Görünümler</div>
                                    <button type="button" class="library-add-btn" id="library-views-toggle" aria-expanded="false" aria-controls="library-views" data-i18n="lib.views.toggle" data-i18n-title="lib.views.toggle.title" title="Kayıtlı görünüm çiplerini göster/gizle"><span data-i18n="lib.views.toggle">Görünüm Çipleri</span></button>
                                </div>
                            </div>
                        </div>
                        <span id="library-enrich-batch-status" class="library-backup-status" aria-live="polite"></span>
                        <span id="backup-status" class="library-backup-status"></span>
                        <span id="diagnostics-status" class="library-backup-status"></span>
                        <input type="file" id="backup-file-input" accept="application/json,.json" hidden>
                    </div>
                    <!-- Bağlam satırı: seçim/çöp kutusu eylemleri (gerekince görünür) -->
                    <div class="library-selection-actions" id="library-selection-actions" hidden>
                        <button class="library-add-btn" id="library-select-all">
                            <i class="material-icons-outlined">select_all</i>
                            <span data-i18n="lib.selectAll">Tümünü Seç</span>
                        </button>
                        <button class="library-add-btn" id="library-clear-selection" hidden>
                            <i class="material-icons-outlined">deselect</i>
                            <span data-i18n="lib.clearSelection">Seçimi Temizle</span>
                        </button>
                        <button class="library-add-btn" id="library-bulk-tag" hidden>
                            <i class="material-icons-outlined">label</i>
                            <span data-i18n="lib.bulkTag">Etiket Ekle</span>
                        </button>
                        <button class="library-add-btn" id="library-bulk-untag" hidden>
                            <i class="material-icons-outlined">label_off</i>
                            <span data-i18n="lib.bulkUntag">Etiketi Kaldır</span>
                        </button>
                        <button class="library-add-btn danger" id="library-delete-selected" hidden>
                            <span data-i18n="lib.deleteSelected">Seçilenleri Sil</span> (<span id="library-selected-count">0</span>)
                        </button>
                        <button class="library-add-btn danger" id="library-empty-trash" hidden>
                            <span data-i18n="lib.trash.emptyAll">Çöp Kutusunu Boşalt</span>
                        </button>
                    </div>
                </div>
            </div>
            <div class="library-tags" id="library-tags" hidden></div>
            <div class="tag-rename-panel" id="tag-rename-panel" hidden>
                <span id="tag-rename-old"></span>
                <input type="text" id="tag-rename-new" class="book-edit-input" placeholder="Yeni etiket adı" aria-label="Yeni etiket adı" autocomplete="off" data-i18n-placeholder="lib.tags.renameNew.placeholder" data-i18n-aria="lib.tags.renameNew.aria">
                <button type="button" class="library-add-btn" id="tag-rename-save" data-i18n="lib.edit.save">Kaydet</button>
                <button type="button" class="library-add-btn" id="tag-rename-cancel" data-i18n="lib.edit.cancel">Vazgeç</button>
                <span id="tag-rename-status" class="library-backup-status" aria-live="polite"></span>
            </div>
            <div class="library-views" id="library-views" hidden>
                <span class="library-views-label" data-i18n="lib.views.label">Görünümler:</span>
                <span id="library-views-chips"></span>
                <button type="button" class="library-add-btn" id="library-views-save-open" data-i18n="lib.views.save">Görünümü Kaydet</button>
            </div>
            <div class="tag-rename-panel library-view-save-panel" id="library-view-save-panel" hidden>
                <input type="text" id="library-view-name" class="book-edit-input" placeholder="Görünüm adı" aria-label="Görünüm adı" autocomplete="off" data-i18n-placeholder="lib.views.name.placeholder" data-i18n-aria="lib.views.name.aria">
                <button type="button" class="library-add-btn" id="library-view-save-confirm" data-i18n="lib.edit.save">Kaydet</button>
                <button type="button" class="library-add-btn" id="library-view-save-cancel" data-i18n="lib.edit.cancel">Vazgeç</button>
                <span id="library-view-status" class="library-backup-status" aria-live="polite"></span>
            </div>
            <div class="library-global-search" id="library-global-search-panel" hidden>
                <input type="search" id="library-global-search" class="library-search" placeholder="Tüm kitaplarda ara..." aria-label="Tüm kitaplarda metin ara" autocomplete="off" data-i18n-placeholder="lib.globalSearch.placeholder" data-i18n-aria="lib.globalSearch.aria">
                <button type="button" id="library-global-search-btn" class="library-add-btn" data-i18n="lib.globalSearch.btn">Kitaplarda Ara</button>
                <button type="button" id="library-global-search-cancel" class="library-add-btn danger" hidden data-i18n="lib.globalSearch.cancel">İptal</button>
                <button type="button" id="library-global-search-close" class="link-button" hidden data-i18n="lib.globalSearch.close">Kapat</button>
                <span id="library-global-status" class="library-backup-status" aria-live="polite"></span>
                <button type="button" id="library-global-export-md" class="library-add-btn" hidden data-i18n="lib.globalSearch.exportMd">Sonuçları Dışa Aktar (MD)</button>
                <button type="button" id="library-global-export-csv" class="library-add-btn" hidden data-i18n="lib.globalSearch.exportCsv">Tablo (CSV)</button>
                <small class="library-global-hint" data-i18n="lib.globalSearch.hint">Kitapların içeriğinde (metin + OCR) arar; sonuçlar kitap ve sayfa gösterir.</small>
                <div id="library-global-results" class="library-global-results" hidden></div>
            </div>
            <div class="book-edit-panel" id="book-edit-panel" hidden>
                <input type="text" id="book-edit-title" class="book-edit-input" placeholder="Kitap başlığı" aria-label="Kitap başlığı" autocomplete="off" data-i18n-placeholder="lib.edit.title.placeholder" data-i18n-aria="lib.edit.title.aria">
                <input type="text" id="book-edit-author" class="book-edit-input" placeholder="Yazar" aria-label="Yazar" autocomplete="off" data-i18n-placeholder="lib.edit.author.placeholder" data-i18n-aria="lib.edit.author.aria">
                <input type="text" id="book-edit-tags" class="book-edit-input" placeholder="Etiketler (virgülle)" aria-label="Etiketler" autocomplete="off" list="book-edit-tags-list" data-i18n-placeholder="lib.edit.tags.placeholder" data-i18n-aria="lib.edit.tags.aria">
                <datalist id="book-edit-tags-list"></datalist>
                <input type="text" id="book-edit-doi" class="book-edit-input" placeholder="DOI veya ISBN (ör. https://doi.org/10.5281/zenodo.25546885)" aria-label="DOI veya ISBN" autocomplete="off" spellcheck="false" data-i18n-placeholder="lib.edit.identifier.placeholder" data-i18n-aria="lib.edit.identifier.aria">
                <button type="button" class="library-add-btn" id="book-edit-save" data-i18n="lib.edit.save">Kaydet</button>
                <button type="button" class="library-add-btn" id="book-edit-cancel" data-i18n="lib.edit.cancel">Vazgeç</button>
                <button type="button" class="library-add-btn" id="book-enrich-btn" data-i18n="lib.enrich.button" data-i18n-title="lib.enrich.title" title="ISBN veya DOI ile başlık/yazar/konu/kapak bilgisini doldur">Üstveriyi Zenginleştir (ISBN/DOI)</button>
                <span id="book-enrich-status" class="library-backup-status" aria-live="polite"></span>
            </div>
            <div class="library-grid" id="library-grid"></div>
            <div class="library-empty" id="library-empty">
                <i class="material-icons-outlined">menu_book</i>
                <p data-i18n="lib.empty">Kitaplık boş. Kitap eklemek için yukarıdaki butona tıklayın.</p>
            </div>
`;
    root.LibraryTemplate = { html };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.LibraryTemplate;
})(typeof window !== 'undefined' ? window : globalThis);
