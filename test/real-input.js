// Gerçek CDP giriş olayları için küçük, enjeksiyonlu yardımcı.
// `el.click()` DOM üzerinden olay üretir ve hit-test'i atlar; buradaki yardımcılar
// gerçek fare/tuş olayları kullanır. Zamanlayıcı/bekleme politikası testlere aittir;
// her adım önce görünürlük ve üstteki öğe (overlay) doğrulaması yapar.
'use strict';

function createRealInput({ send, evaluate, sleep }) {
    if (typeof send !== 'function' || typeof evaluate !== 'function') {
        throw new TypeError('send ve evaluate gerekli');
    }
    const wait = typeof sleep === 'function' ? sleep : (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function centerOf(selector) {
        const raw = await evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const top = document.elementFromPoint(cx, cy);
          const label = (node) => node ? (node.id ? '#' + node.id : node.tagName + '.' + String(node.className).split(' ')[0]) : null;
          return JSON.stringify({
            x: Math.round(cx), y: Math.round(cy),
            width: r.width, height: r.height,
            display: getComputedStyle(el).display,
            visibility: getComputedStyle(el).visibility,
            hit: !!top && (top === el || el.contains(top)),
            top: label(top),
          });
        })()`);
        const info = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!info) throw new Error(`öğe yok: ${selector}`);
        if (info.display === 'none' || info.visibility === 'hidden' || info.width <= 0 || info.height <= 0) {
            throw new Error(`öğe görünmez: ${selector} (${JSON.stringify(info)})`);
        }
        if (!info.hit) {
            // Self-heal: geçici yerleşim durumları (panel oturma, devam eden
            // kaydırma, ErrorBoundary afişinin sönümü) tek hit-test'i ıskalayabilir.
            // Küçük bütçeyle (5×200ms) yenile; hâlâ isabet yoksa teşhisli fırlat.
            // Kanıt (2027-01-01): crop build 3 koşu FARKLI adımlarda iki farklı
            // örtme/pencere-dışı moduyla kırmızı, 4. koşu yeşil (124 adım) —
            // geçici durum; diyalog ask-text flake precedent'iyle aynı desen.
            for (let attempt = 0; attempt < 5 && !info.hit; attempt++) {
                await wait(200);
                const retryRaw = await evaluate(`(() => {
                    const el = document.querySelector(${JSON.stringify(selector)});
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    const cx = r.left + r.width / 2;
                    const cy = r.top + r.height / 2;
                    const top = document.elementFromPoint(cx, cy);
                    return JSON.stringify({ x: Math.round(cx), y: Math.round(cy), hit: !!top && (top === el || el.contains(top)) });
                })()`);
                const ri = retryRaw ? JSON.parse(retryRaw) : null;
                if (ri) { info.x = ri.x; info.y = ri.y; info.hit = ri.hit; }
            }
        }
        if (!info.hit) {
            // Teşhis: örtme/nokta-dışı başarısızlığın kök nedenini kaydet.
            // (2027-01-01 duman koşulları iki farklı kök neden gösterdi ama hata
            // ikisini de yutuyordu: ErrorBoundary afişi (.app .error) linki örttü;
            // başka koşuda elementFromPoint null döndü — öğe pencere dışında.)
            const diag = await evaluate(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                const r = el ? el.getBoundingClientRect() : null;
                const banner = document.querySelector('.app .error');
                const bannerVisible = !!(banner && !banner.classList.contains('hidden'));
                const bannerText = bannerVisible
                    ? (banner.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 200)
                    : '';
                return JSON.stringify({
                    win: [window.innerWidth, window.innerHeight],
                    rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null,
                    scroll: [window.scrollX, window.scrollY],
                    docSize: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
                    bannerVisible, bannerText,
                });
            })()`);
            throw new Error(`öğenin üstü kapalı: ${selector} (${info.top || 'bilinmeyen'}; teşhis: ${diag})`);
        }
        return info;
    }

    async function clickPoint(x, y) {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    }

    async function click(selector) {
        const point = await centerOf(selector);
        await clickPoint(point.x, point.y);
        return point;
    }

    async function key(key, code, windowsVirtualKeyCode, { shiftKey = false } = {}) {
        const base = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
        if (shiftKey) base.modifiers = 8;
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    }

    // Oranlı sürükleme: aynı öğenin içinden başka orana; her hareket sol tuş basılı gider.
    async function drag(selector, fromRatio = 0.15, toRatio = 0.85) {
        const raw = await evaluate(`(() => {
          const fromRatio = ${JSON.stringify(fromRatio)};
          const toRatio = ${JSON.stringify(toRatio)};
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return JSON.stringify({ left: r.left, top: r.top, width: r.width, height: r.height, fromRatio, toRatio });
        })()`);
        const box = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!box) throw new Error(`sürüklenecek öğe yok: ${selector}`);
        const x1 = Math.round(box.left + box.width * fromRatio);
        const y1 = Math.round(box.top + box.height / 2);
        const x2 = Math.round(box.left + box.width * toRatio);
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 6; i++) {
            const x = Math.round(x1 + (x2 - x1) * i / 6);
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: y1, button: 'left', clickCount: 1 });
            await wait(40);
        }
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y1, button: 'left', clickCount: 1 });
        return { x1, y1, x2 };
    }

    // Durum tabanlı bekleme: fonksiyon gövdesi string olarak verilir; son değer de hata metnine eklenir.
    async function waitFor(fnStr, { timeoutMs = 30000, intervalMs = 250, label = 'durum' } = {}) {
        const started = Date.now();
        let last;
        while (Date.now() - started < timeoutMs) {
            last = await evaluate(`(() => { try { return (${fnStr})(); } catch (e) { return 'hata: ' + (e && e.message); } })()`);
            if (last && last !== 'hata: null') return last;
            await wait(intervalMs);
        }
        throw new Error(`zaman aşımı: ${label} (${JSON.stringify(last)})`);
    }

    return { centerOf, click, clickPoint, key, drag, waitFor };
}

module.exports = { createRealInput };
