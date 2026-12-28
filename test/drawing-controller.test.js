// DrawingController testleri: kaplama canvas kurulumu, mod açma/kapama,
// pointer olaylarıyla vuruş kaydı (PDF sayfa numarasıyla), EPUB tek-sayfa kuralı,
// araç seçimi (kalem/parlatıcı/silgi) ve kayıtlı vuruşların yeniden çizimi.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SharedDrawingAnnotations = require('../src/shared/drawing-annotations.js');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'drawing-controller.js'), 'utf8');

function makeCtxRecorder() {
    const calls = [];
    const rec = (name) => (...args) => { calls.push([name, ...args]); };
    return {
        calls,
        // gerçek çizim yüzeyi yok: tüm yöntemler kayda geçer
        save: rec('save'), restore: rec('restore'),
        beginPath: rec('beginPath'), closePath: rec('closePath'),
        moveTo: rec('moveTo'), lineTo: rec('lineTo'),
        arc: rec('arc'), fill: rec('fill'), stroke: rec('stroke'),
        clearRect: rec('clearRect'),
        setStrokeStyle: rec('setStrokeStyle'),
        globalCompositeOperation: 'source-over',
        strokeStyle: '', lineWidth: 1, globalAlpha: 1, fillStyle: '',
        lineCap: 'butt', lineJoin: 'miter',
    };
}

function makeEnv() {
    const byId = new Map();
    const overlays = [];
    const diag = [];
    const storage = new Map(); // SharedDrawingAnnotations Map-benzeri API bekler
    // kitaplık depolama yüzeyi get/set/remove üçlüsünü sunar
    storage.remove = (k) => storage.delete(k);

    function makeCanvas() {
        const handlers = {};
        const canvas = {
            className: '',
            style: {},
            width: 0,
            height: 0,
            clientWidth: 0,
            clientHeight: 0,
            classList: {
                _s: new Set(),
                add(c) { this._s.add(c); },
                remove(c) { this._s.delete(c); },
                toggle(c, f) { (f === undefined ? !this._s.has(c) : f) ? this._s.add(c) : this._s.delete(c); },
                contains(c) { return this._s.has(c); },
            },
            addEventListener(name, fn) { handlers[name] = fn; },
            fire(name, e) { return handlers[name]?.(e); },
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
            getContext: () => canvas._ctx,
        };
        canvas._ctx = makeCtxRecorder();
        overlays.push(canvas);
        return canvas;
    }

    function makeButton(id) {
        const btn = {
            id,
            className: '',
            classList: {
                _s: new Set(),
                add(c) { this._s.add(c); },
                remove(c) { this._s.delete(c); },
                toggle(c, f) { (f === undefined ? !this._s.has(c) : f) ? this._s.add(c) : this._s.delete(c); },
                contains(c) { return this._s.has(c); },
            },
            handlers: {},
            addEventListener(name, fn) { this.handlers[name] = fn; },
            click() { return this.handlers.click?.({}); },
        };
        byId.set(id, btn);
        return btn;
    }

    const overlay = makeCanvas();
    for (const id of ['btn-draw-pen', 'btn-draw-highlighter', 'btn-draw-eraser', 'btn-draw-clear', 'btn-draw-toggle']) {
        makeButton(id);
    }

    const window = {
        SharedDrawingAnnotations,
        localStorage: { getItem: () => null, setItem: () => {} },
    };
    const document = {
        body: { appendChild: (el) => { /* kaplama gövdeye eklenir */ } },
        createElement: (tag) => (String(tag).toLowerCase() === 'canvas' ? overlay : makeCanvas()),
        getElementById: (id) => byId.get(id) || null,
    };

    vm.runInNewContext(SCRIPT, { window, document, console, diagAction: (n, d) => diag.push([n, d]) });

    const facade = { getLibrary: () => ({ storage }) };
    window.DrawingController.init(facade);
    const btn = (id) => byId.get(id);
    return { ctrl: window.DrawingController, overlay, btn, storage, diag };
}

const pointer = (x, y) => ({ clientX: x, clientY: y });

test('init: kaplama canvas görünmez ve pasif oluşturulur', () => {
    const { overlay } = makeEnv();
    assert.equal(overlay.className, 'drawing-overlay');
    assert.equal(overlay.style.pointerEvents, 'none');
    assert.equal(overlay.style.display, 'none');
    assert.equal(overlay.style.zIndex, '100');
});

test('toggleDrawingMode: modu açar/kapatır, pointer olaylarını etkinleştirir', () => {
    const { ctrl, overlay, diag } = makeEnv();
    ctrl.toggleDrawingMode();
    assert.equal(ctrl.isActive(), true);
    assert.equal(overlay.style.pointerEvents, 'auto');
    assert.ok(overlay.classList.contains('active'));
    assert.deepEqual(diag[0], ['drawing-toggle', { active: true }]);
    ctrl.toggleDrawingMode();
    assert.equal(ctrl.isActive(), false);
    assert.equal(overlay.style.pointerEvents, 'none');
});

test('pasif modda pointer olayları vuruş kaydetmez', () => {
    const { ctrl, overlay, storage } = makeEnv();
    ctrl.onPageChange(3, 'b1', 'pdf');
    overlay.fire('pointerdown', pointer(10, 10));
    overlay.fire('pointermove', pointer(20, 20));
    overlay.fire('pointerup', {});
    assert.equal(storage.size, 0);
});

test('aktif modda çizim: PDF sayfa numarasıyla vuruş saklanır', () => {
    const { ctrl, overlay, storage } = makeEnv();
    ctrl.onPageChange(3, 'b1', 'pdf'); // clientWidth 0 → 800x600 varsayılanı
    ctrl.toggleDrawingMode();
    overlay.fire('pointerdown', pointer(100, 50));
    overlay.fire('pointermove', pointer(150, 80));
    overlay.fire('pointerup', {});
    const data = SharedDrawingAnnotations.load(storage, 'b1', 3);
    assert.equal(data.strokes.length, 1);
    assert.equal(data.strokes[0].tool, 'pen');
    assert.deepEqual(data.strokes[0].points, [{ x: 100, y: 50 }, { x: 150, y: 80 }]);
});

test('EPUB: kaydetme, silme ve yeniden yükleme aynı konum anahtarını kullanır', () => {
    const { ctrl, overlay, btn, storage } = makeEnv();
    const cfi = 'epubcfi(/6/2!/4/2)';
    ctrl.onPageChange(cfi, 'b2', 'epub');
    ctrl.toggleDrawingMode();
    overlay.fire('pointerdown', pointer(5, 5));
    overlay.fire('pointerup', {});
    assert.equal(SharedDrawingAnnotations.load(storage, 'b2', cfi).strokes.length, 1);
    overlay._ctx.calls.length = 0;
    ctrl.onPageChange(cfi, 'b2', 'epub');
    assert.ok(overlay._ctx.calls.some(([name]) => name === 'moveTo'), 'kayıtlı çizim yeniden çizilmedi');
    btn('btn-draw-clear').click();
    assert.equal(SharedDrawingAnnotations.load(storage, 'b2', cfi), null);
});

test('araç seçimi: parlatıcı kalın/yarı saydam, silgi beyaz ve geniştir', () => {
    const { ctrl, overlay, btn, storage } = makeEnv();
    ctrl.onPageChange(1, 'b3', 'pdf');
    ctrl.toggleDrawingMode();

    btn('btn-draw-highlighter').click();
    overlay.fire('pointerdown', pointer(0, 0));
    overlay.fire('pointerup', {});
    let s = SharedDrawingAnnotations.load(storage, 'b3', 1).strokes.pop();
    assert.equal(s.tool, 'highlighter');
    assert.equal(s.width, 12);
    assert.equal(s.opacity, 0.4);

    btn('btn-draw-eraser').click();
    overlay.fire('pointerdown', pointer(1, 1));
    overlay.fire('pointerup', {});
    s = SharedDrawingAnnotations.load(storage, 'b3', 1).strokes.pop();
    assert.equal(s.tool, 'eraser');
    assert.equal(s.color, '#ffffff');
    assert.equal(s.width, 16);

    btn('btn-draw-pen').click();
    overlay.fire('pointerdown', pointer(2, 2));
    overlay.fire('pointerup', {});
    s = SharedDrawingAnnotations.load(storage, 'b3', 1).strokes.pop();
    assert.equal(s.tool, 'pen');
    assert.equal(s.width, 4);
    assert.equal(s.opacity, 1);
});

test('temizle düğmesi: sayfa vuruşlarını siler', () => {
    const { ctrl, overlay, btn, storage } = makeEnv();
    ctrl.onPageChange(4, 'b4', 'pdf');
    ctrl.toggleDrawingMode();
    overlay.fire('pointerdown', pointer(1, 1));
    overlay.fire('pointerup', {});
    assert.ok(SharedDrawingAnnotations.load(storage, 'b4', 4).strokes.length === 1);
    btn('btn-draw-clear').click();
    assert.equal(SharedDrawingAnnotations.load(storage, 'b4', 4), null);
});

test('sayfa değişimi: kayıtlı vuruşlar yeniden çizilir', () => {
    const { ctrl, overlay, storage } = makeEnv();
    // saklamayı doğrudan yap (controller henüz bilmese de)
    SharedDrawingAnnotations.addStroke(storage, 'b5', 2, {
        tool: 'pen', color: '#ff0000', width: 4, opacity: 1,
        points: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
    });
    ctrl.onPageChange(2, 'b5', 'pdf');
    const c = overlay._ctx.calls;
    assert.ok(c.some(([n, ...a]) => n === 'moveTo' && a[0] === 1 && a[1] === 2));
    assert.ok(c.some(([n, ...a]) => n === 'lineTo' && a[0] === 3 && a[1] === 4));
    assert.ok(c.some(([n]) => n === 'stroke'));
});

test('pointercancel/pointerleave de vuruşu bitirir', () => {
    const { ctrl, overlay, storage } = makeEnv();
    ctrl.onPageChange(1, 'b6', 'pdf');
    ctrl.toggleDrawingMode();
    overlay.fire('pointerdown', pointer(7, 7));
    overlay.fire('pointercancel', {});
    assert.ok(SharedDrawingAnnotations.load(storage, 'b6', 1).strokes.length === 1);
    // yeni vuruş başlamadan ikinci bir end çağrısı no-op olmalı
    overlay.fire('pointerleave', {});
    assert.ok(SharedDrawingAnnotations.load(storage, 'b6', 1).strokes.length === 1);
});
