// Kayıtlı kitaplık görünümleri: adlandırılmış (arama + biçim + sıralama) durumları.
// Saf liste işlemleri + localStorage adaptörü (sidebar-state kalıbı).
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedLibraryViews = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const KEY = 'library-views';
    const MAX_VIEWS = 12;
    const NAME_MAX = 40;
    const QUERY_MAX = 120;
    const FORMATS = ['all', 'pdf', 'epub'];
    const SORTS = ['added', 'recent', 'title'];
    const RULES = ['unread', 'in-progress', 'added-month'];

    const sameName = (a, b) => String(a).toLocaleLowerCase('tr') === String(b).toLocaleLowerCase('tr');

    // Girdi görünümü normalize eder; adı boşsa null (kaydedilemez).
    function normalizeView(input) {
        const name = String(input?.name ?? '').trim().slice(0, NAME_MAX);
        if (!name) return null;
        return {
            name,
            query: String(input?.query ?? '').slice(0, QUERY_MAX),
            format: FORMATS.includes(input?.format) ? input.format : 'all',
            sort: SORTS.includes(input?.sort) ? input.sort : 'added',
            rule: RULES.includes(input?.rule) ? input.rule : '',
        };
    }

    // storage: localStorage benzeri { getItem, setItem }; bozuk veri boş liste sayılır.
    function load(storage) {
        try {
            const parsed = JSON.parse(storage.getItem(KEY) || '[]');
            if (!Array.isArray(parsed)) return [];
            return parsed.map(normalizeView).filter(Boolean).slice(0, MAX_VIEWS);
        } catch (_) {
            return [];
        }
    }

    function save(storage, views) {
        try {
            const list = (Array.isArray(views) ? views : [])
                .map(normalizeView).filter(Boolean).slice(0, MAX_VIEWS);
            storage.setItem(KEY, JSON.stringify(list));
            return true;
        } catch (_) {
            return false;
        }
    }

    // Aynı adlı görünüm yerinde güncellenir; sınır aşımında en eski kayıt düşer.
    function upsert(views, input) {
        const list = Array.isArray(views) ? views.slice() : [];
        const view = normalizeView(input);
        if (!view) return list;
        const idx = list.findIndex((v) => sameName(v?.name, view.name));
        if (idx >= 0) list[idx] = view;
        else {
            list.push(view);
            while (list.length > MAX_VIEWS) list.shift();
        }
        return list;
    }

    function removeView(views, name) {
        return (Array.isArray(views) ? views : []).filter((v) => !sameName(v?.name, name));
    }

    function findView(views, name) {
        return (Array.isArray(views) ? views : []).find((v) => sameName(v?.name, name)) || null;
    }

    // Akıllı liste kuralı: kitap kurala uyuyor mu? Tanınmayan kural filtrelemez
    // (her kitap geçer), kitapsız girdi geçmez.
    // 'unread': hiç okunmamış — seçenek karar alanına hiç girmedi.
    // 'in-progress': başlanmış ama bitirilmemiş — "eldeki olanak" yüzeyi;
    // ilerleme SharedReadingProgress.percentFromPosition ile karttaki çubukla
    // AYNI kaynaktan (tutarlılık: kullanıcı gördüğü ilerleme ≠ kural girdisi).
    // pct=0 (yeni açılmış) dahil; pct>=100 bitmiş sayılır.
    // 'added-month': now ile aynı yıl/ayda eklenmiş.
    function matchesRule(book, rule, now = Date.now()) {
        if (!book) return false;
        if (!RULES.includes(rule)) return true;
        if (rule === 'unread') return !book.lastReadAt;
        if (rule === 'in-progress') {
            if (!book.lastReadAt) return false;
            const SP = root.SharedReadingProgress;
            if (SP && typeof SP.percentFromPosition === 'function') {
                return SP.percentFromPosition(book.lastPosition, book.totalPages) < 100;
            }
            // SP yoksa (modül sırası/test) yedek: sayfa tabanlı kaba hesap.
            const page = Number(book.lastPosition?.page) || 0;
            const total = Number(book.totalPages) || 0;
            return !(total > 0 && page >= total);
        }
        const added = new Date(book.addedAt || 0);
        const ref = new Date(now);
        return added.getFullYear() === ref.getFullYear() && added.getMonth() === ref.getMonth();
    }

    // İki görünüm durumu aynı mı (aktif çip vurgusu için).
    function sameState(a, b) {
        return !!a && !!b
            && String(a.query ?? '') === String(b.query ?? '')
            && String(a.format ?? 'all') === String(b.format ?? 'all')
            && String(a.sort ?? 'added') === String(b.sort ?? 'added')
            && String(a.rule ?? '') === String(b.rule ?? '');
    }

    return { KEY, MAX_VIEWS, RULES, normalizeView, load, save, upsert, removeView, findView, sameState, matchesRule };
});
