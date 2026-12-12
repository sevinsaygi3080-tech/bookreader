// Büyük PDF araması: ilerleme, iptal ve sayfa metni önbelleği.
// shared/search-pages gerçek modülü doğrudan test edilir; kaynak metin çıkarımı yok.
const assert = require('assert');
const { searchPages } = require('../src/shared/search-pages.js');
const SharedSearchMatches = require('../src/shared/search-matches.js');

function makeCtx(pages = 8) {
    const state = { getPageCalls: 0, cleaned: 0 };
    const ctx = {
        totalPages: pages,
        textCache: new Map(),
        findMatches: SharedSearchMatches.findMatches,
        validateFn: () => ({ valid: true }),
        logger: { log: () => {} },
        getPageText: async (pageNum) => {
            state.getPageCalls++;
            return `sayfa ${pageNum} merhaba ikinci satır`;
        },
    };
    return { ctx, state };
}

(async () => {
    // 1) İlerleme her sayfa için gelir
    {
        const { ctx, state } = makeCtx(8);
        const progress = [];
        const res = await searchPages(ctx, 'merhaba', {
            onProgress: (p) => progress.push(p),
        });
        assert.equal(progress.length, 8);
        assert.deepEqual(progress[0], { done: 1, total: 8, page: 1 });
        assert.equal(state.getPageCalls, 8);
        assert.ok(res.length > 0);
        console.log('ok  ilerleme: sayfa sayfa bildirim');
    }

    // 2) İkinci arama sayfa metinlerini yeniden okumaz
    {
        const { ctx, state } = makeCtx(8);
        await searchPages(ctx, 'merhaba');
        const callsAfterFirst = state.getPageCalls;
        await searchPages(ctx, 'satır');
        assert.equal(state.getPageCalls, callsAfterFirst, 'önbellek kullanılmadı');
        assert.equal(ctx.textCache.size, 8);
        console.log('ok  önbellek: ikinci aramada sayfa okunmadı');
    }

    // 3) İptal edilen arama AbortError verir ve kalan sayfaları okumaz
    {
        const { ctx, state } = makeCtx(200);
        const controller = new AbortController();
        let err = null;
        try {
            await searchPages(ctx, 'merhaba', {
                signal: controller.signal,
                onProgress: () => controller.abort(),
            });
        } catch (e) {
            err = e;
        }
        assert.ok(err, 'iptal hatası fırlatılmadı');
        assert.equal(err.name, 'AbortError');
        assert.ok(state.getPageCalls < 200, 'iptalden sonra sayfalar okundu');
        console.log('ok  iptal: AbortError ve erken çıkış');
    }

    // 4) Boş sorgu hiç sayfa okumaz
    {
        const { ctx, state } = makeCtx(8);
        assert.deepEqual(await searchPages(ctx, '   '), []);
        assert.equal(state.getPageCalls, 0);
        console.log('ok  boş sorgu: sayfa okunmadı');
    }

    // 5) validateFn doğru sayfa numarasını ve sıralı eşleşme indeksini alır
    {
        const { ctx } = makeCtx(2);
        const seen = [];
        ctx.validateFn = (text, query, pageNum, index) => {
            seen.push(`${pageNum}:${index}`);
            return { valid: true };
        };
        await searchPages(ctx, 'merhaba', { validate: true });
        assert.deepEqual(seen, ['1:1', '2:1']);
        console.log('ok  doğrulama: sayfa ve eşleşme indeksi doğru');
    }

    // 6) Debug seçeneği başlangıç ve özet günlüğü üretir
    {
        const { ctx } = makeCtx(2);
        const logs = [];
        ctx.logger = { log: (m) => logs.push(m) };
        const res = await searchPages(ctx, 'merhaba', { debug: true });
        assert.ok(logs.some(m => m.includes('Searching for')), `debug başlangıç logu yok: ${logs}`);
        assert.ok(logs.some(m => /Found \d+ matches in \d+ pages/.test(m)), `debug özet logu yok: ${logs}`);
        assert.ok(res.length > 0);
        console.log('ok  debug: başlangıç ve özet günlükleri');
    }

    console.log('\nARAMA İLERLEME TESTİ GEÇTİ');
})().catch((e) => {
    console.error('BAŞARISIZ:', e.stack || e.message);
    process.exit(1);
});
