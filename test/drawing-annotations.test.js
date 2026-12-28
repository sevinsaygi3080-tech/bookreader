// SharedDrawingAnnotations: sayfa bazlı vektör çizim saklama (yerel, offline).
// Saf mantık: storage enjekte edilir, DOM yok.
const assert = require('assert');
const test = require('node:test');
const D = require('../src/shared/drawing-annotations.js');

function memStorage() {
    const m = new Map();
    return {
        get: (k) => (m.has(k) ? m.get(k) : null),
        set: (k, v) => m.set(k, String(v)),
        remove: (k) => m.delete(k),
    };
}

test('drawing-annotations: storageKey', () => {
    assert.strictEqual(D.storageKey('b1', 3), 'drawing-b1-p3');
    assert.strictEqual(D.storageKey('b2', 10), 'drawing-b2-p10');
});

test('drawing-annotations: load boş → null', () => {
    const s = memStorage();
    assert.strictEqual(D.load(s, 'b1', 1), null);
});

test('drawing-annotations: addStroke ve load', () => {
    const s = memStorage();
    const stroke = { tool: 'pen', color: '#ff0000', width: 4, opacity: 1, points: [{ x: 10, y: 20 }, { x: 30, y: 40 }] };
    const data = D.addStroke(s, 'b1', 1, stroke);
    assert.strictEqual(data.bookId, 'b1');
    assert.strictEqual(data.pageNum, 1);
    assert.strictEqual(data.strokes.length, 1);
    assert.strictEqual(data.strokes[0].tool, 'pen');
    assert.ok(data.updatedAt);

    const loaded = D.load(s, 'b1', 1);
    assert.strictEqual(loaded.strokes.length, 1);
    assert.strictEqual(loaded.strokes[0].points[0].x, 10);
});

test('drawing-annotations: loadAllForBook', () => {
    const s = memStorage();
    D.addStroke(s, 'b1', 1, { tool: 'pen', color: '#000', width: 2, opacity: 1, points: [{ x: 1, y: 1 }] });
    D.addStroke(s, 'b1', 5, { tool: 'pen', color: '#000', width: 2, opacity: 1, points: [{ x: 2, y: 2 }] });
    D.addStroke(s, 'b2', 1, { tool: 'pen', color: '#000', width: 2, opacity: 1, points: [{ x: 3, y: 3 }] });

    const all = D.loadAllForBook(s, 'b1', [1, 5]);
    assert.strictEqual(Object.keys(all).length, 2);
    assert.strictEqual(all['1'].strokes.length, 1);
    assert.strictEqual(all['5'].strokes.length, 1);
});

test('drawing-annotations: clear', () => {
    const s = memStorage();
    D.addStroke(s, 'b1', 1, { tool: 'pen', color: '#000', width: 2, opacity: 1, points: [{ x: 1, y: 1 }] });
    assert.ok(D.load(s, 'b1', 1));
    D.clear(s, 'b1', 1);
    assert.strictEqual(D.load(s, 'b1', 1), null);
});

test('drawing-annotations: strokesToSVG', () => {
    const strokes = [
        { tool: 'pen', color: '#ff0000', width: 4, opacity: 1, points: [{ x: 10, y: 20 }, { x: 30, y: 40 }] },
    ];
    const svg = D.strokesToSVG(strokes, 100, 100);
    assert.ok(svg.startsWith('<svg'));
    assert.ok(svg.includes('#ff0000'));
    assert.ok(svg.includes('10,20'));
    assert.ok(svg.includes('30,40'));
    assert.ok(svg.endsWith('</svg>'));
});

test('drawing-annotations: normalize bozuk giriş', () => {
    assert.strictEqual(D.normalize(null), null);
    // {} has valid structure (empty strokes), so normalize returns normalized object
    const r = D.normalize({});
    assert.strictEqual(r.bookId, '');
    assert.strictEqual(r.pageNum, 0);
    assert.deepStrictEqual(r.strokes, []);
    assert.deepStrictEqual(D.normalize({ strokes: [] }).strokes, []);
    assert.deepStrictEqual(D.normalize({ strokes: [{ points: [] }] }).strokes, []);
    assert.deepStrictEqual(D.normalize({ bookId: 'x', pageNum: 5, strokes: [], updatedAt: 't' }).strokes, []);
    // EPUB konum anahtarı CFI dizisidir; normalize sayıya çevirip silmemeli
    assert.strictEqual(D.normalize({ pageNum: 'epubcfi(/6/2!/4/2)', strokes: [] }).pageNum, 'epubcfi(/6/2!/4/2)');
});
