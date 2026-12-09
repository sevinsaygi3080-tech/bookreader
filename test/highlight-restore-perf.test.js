// Geri yükleme performans bütçesi: büyük sayfada (2000 span) şema-v2 ve legacy yolun
// süresi üst sınırda kalır. Eşikler kasıtlı gevşektir (yerel ölçümler v2 ~80 ms,
// legacy ~320 ms); amaç saniyeler mertebesindeki regresyonu yakalamaktır.
const assert = require('assert');
const test = require('node:test');
const { setup, NodeFilter } = require('./mini-dom.js');
const { applyStoredHighlights } = require('../src/shared/highlight-restore.js');

const SPANS = 2000;
const WORD = 'Lorem ipsum dolor sit amet '; // span başına 22 kompakt karakter

function makeEnv() {
    return setup(...Array.from({ length: SPANS }, () => WORD));
}

function run(env, highlights) {
    applyStoredHighlights({ container: env.container, highlights, document: env.doc, NodeFilter, onClick: () => {} }, 1);
}

function bestOf(label, makeHighlights) {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
        const env = makeEnv();
        const t0 = process.hrtime.bigint();
        run(env, makeHighlights());
        best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6);
    }
    console.log(`# perf ${label}: ${best.toFixed(1)} ms (en iyi, 3 koşu)`);
    return best;
}

test('restore perf bütçesi: şema-v2 200 vurgu 1500 ms altında', () => {
    const totalCompact = SPANS * 22;
    const step = Math.max(10, Math.floor(totalCompact / 220));
    const ms = bestOf('şema-v2', () => Array.from({ length: 200 }, (_, i) => {
        const start = i * step;
        return { page: 1, text: 'x', start, end: start + 5, groupId: `g${i}` };
    }));
    assert.ok(ms < 1500, `şema-v2 restore bütçesi aşıldı: ${ms.toFixed(1)} ms`);
});

test('restore perf bütçesi: legacy metin eşleşmesi 200 vurgu 4000 ms altında', () => {
    const ms = bestOf('legacy', () => Array.from({ length: 200 }, (_, i) => ({
        page: 1, text: 'Lorem ipsum', groupId: `l${i}`,
    })));
    assert.ok(ms < 4000, `legacy restore bütçesi aşıldı: ${ms.toFixed(1)} ms`);
});
