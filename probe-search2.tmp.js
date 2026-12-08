const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const WS = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
const APP = path.resolve('dist/ePubViewer-4.0.5.AppImage');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'br-'));
const PORT = 9550 + Math.floor(Math.random() * 60);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${PORT}`], { env: { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') }, stdio: ['ignore','pipe','pipe'], detached: true });
  try {
    let target;
    for (let i = 0; i < 120; i++) { try { const l = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()); target = l.find(t => t.type === 'page' && t.url.includes('index.html')); if (target) break; } catch (e) {} await sleep(500); }
    const ws = new WS(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params={}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id:i,method,params})); });
    const ev = async (expr, aw=false) => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: aw, returnByValue: true}); return r.result?.result?.value ?? (r.result?.exceptionDetails?.exception?.description || r.result?.exceptionDetails?.text); };
    for (let i = 0; i < 60; i++) { if (await ev('!!window.bookReaderApp')) break; await sleep(250); }
    console.log(await ev(`(async () => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('BookLibrary', 4); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const cover = new Blob([new Uint8Array(200 * 1024)], { type: 'image/jpeg' });
      const titles = ['Şeker Portakalı', 'İnce Memed', 'Çalıkuşu', 'Kürk Mantolu Madonna', 'Tutunamayanlar', 'Aşk-ı Memnu'];
      await new Promise((res, rej) => {
        const t = db.transaction(['books'], 'readwrite'); const st = t.objectStore('books');
        for (let i = 0; i < 3000; i++) {
          const title = titles[i % titles.length] + ' ' + i;
          st.add({ title, author: 'Yazar ' + i, format: i % 2 ? 'pdf' : 'epub', totalPages: 100, addedAt: Date.now() - i, coverBlob: cover, fileHash: 'h' + i, tags: i % 10 === 0 ? ['favori'] : [] });
        }
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
      db.close();
      await window.bookReaderApp.showLibrary();
      const grid = document.querySelector('#library-grid');
      const search = document.querySelector('#library-search');
      const sort = document.querySelector('#library-sort');
      const out = {};
      let t0 = performance.now();
      await window.bookReaderApp.library.renderLibrary();
      out.ilkCizimMs = Math.round(performance.now() - t0);
      const measure = async (label, setup) => {
        setup();
        const t = performance.now();
        await window.bookReaderApp.library.renderLibrary();
        out[label] = Math.round(performance.now() - t);
        out[label + 'Sonuc'] = window.bookReaderApp.library.lastVirtualState?.total ?? null;
      };
      await measure('metinArama', () => { search.value = 'seker'; });
      await measure('turkceArama', () => { search.value = 'ince'; });
      await measure('etiketArama', () => { search.value = '#favori'; });
      await measure('baslikSiralama', () => { search.value = ''; sort.value = 'title'; });
      await measure('tekrarArama', () => { search.value = 'seker'; });
      return JSON.stringify(out);
    })()`, true));
    ws.close();
  } finally { try { process.kill(-child.pid, 'SIGKILL'); } catch (e) {} fs.rmSync(HOME, { recursive: true, force: true }); }
})();
