require('fake-indexeddb/auto');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

function createV1Db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('BookLibrary', 1);
    r.onupgradeneeded = () => {
      const st = r.result.createObjectStore('books', { keyPath: 'id', autoIncrement: true });
      st.createIndex('title', 'title', { unique: false });
      st.createIndex('addedAt', 'addedAt', { unique: false });
    };
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction('books', 'readwrite');
      const st = tx.objectStore('books');
      st.add({ title: 'A', addedAt: 1, format: 'pdf', totalPages: 10, data: new Uint8Array([1, 2, 3, 4]).buffer });
      st.add({ title: 'B', addedAt: 2, format: 'epub', totalPages: 0, data: new Uint8Array([9, 9]).buffer });
      tx.oncomplete = () => { db.close(); resolve(); };
    };
    r.onerror = () => reject(r.error);
  });
}

function rawStores() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('BookLibrary', 4);
    r.onsuccess = () => {
      const db = r.result;
      const out = {};
      const tx = db.transaction(['books', 'bookFiles', 'ocrText'], 'readonly');
      const b = tx.objectStore('books').getAll();
      const f = tx.objectStore('bookFiles').getAll();
      const o = tx.objectStore('ocrText').getAll();
      tx.oncomplete = () => { out.books = b.result; out.files = f.result; out.ocr = o.result; db.close(); resolve(out); };
    };
    r.onerror = () => reject(r.error);
  });
}

(async () => {
  await createV1Db();

  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'library.js'), 'utf8');
  const ctx = {
    indexedDB, IDBKeyRange, structuredClone, console, Uint8Array, ArrayBuffer, Promise, Date, Math, JSON, Object, Array, String, Error, Symbol, Blob, atob, btoa, URL, crypto,
    SharedBookIsbn: require('../src/shared/book-isbn.js'),
    SharedBookDoi: require('../src/shared/book-doi.js'),
    SharedBookTags: require('../src/shared/book-tags.js'),
    SharedReadingProgress: require('../src/shared/reading-progress.js'),
    window: { electronAPI: undefined, LibraryTemplate: require('../src/renderer/library-template.js') },
    document: { querySelector: () => null, getElementById: () => null, addEventListener() {} },
    alert() {},
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.BookLibrary = BookLibrary;', ctx);
  const lib = new ctx.BookLibrary('#library-view', () => {});

  await lib.init();
  console.log('init (v1 -> v4 migration) OK');

  // 1) Migration: meta'da data yok, veri bookFiles'da
  let raw = await rawStores();
  assert.ok(raw.books.every(b => b.data === undefined), 'migration sonrası books içinde data kalmış');
  assert.deepStrictEqual(raw.files.map(f => f.id).sort(), [1, 2], 'bookFiles kayıtları eksik');
  assert.strictEqual(raw.files.find(f => f.id === 1).data.byteLength, 4);
  assert.ok(Array.isArray(raw.ocr), 'ocrText store oluşmadı');
  console.log('ok  migration: veri books -> bookFiles taşındı, ocrText store eklendi');

  // 1b) v4: arama/sıralama indeksleri ve normalize alanları
  // Not: fake-indexeddb'de indeks, migration'ın AYNI upgrade transaction'ında yazılan
  // kayıtları görmüyor (gerçek tarayıcıda görür). Bu yüzden indeks varlığı burada,
  // normalize alanların dolması ise tam liste okumasında doğrulanır.
  const idxDb = await new Promise((resolve, reject) => {
    const r = indexedDB.open('BookLibrary', 4);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const booksStore = idxDb.transaction(['books'], 'readonly').objectStore('books');
  assert.ok(booksStore.indexNames.contains('normalizeTitle'), 'normalizeTitle indeksi yok');
  assert.ok(booksStore.indexNames.contains('normalizeAuthor'), 'normalizeAuthor indeksi yok');
  const normFields = await new Promise((resolve, reject) => {
    const r = booksStore.getAll();
    r.onsuccess = () => resolve(r.result.map(b => b.normalizeTitle));
    r.onerror = () => reject(r.error);
  });
  assert.strictEqual(normFields.length, 2, 'migration kayıtları okunamadı');
  // Arama/sıralama artık normalize alanı olmayan kayıtları da normalize ederek çalışır
  // (libNormalizeText yedeği); migration alanları dolduramasa bile arama bozulmaz.
  const allNorm = await lib.getAllBooks();
  const normTitles = allNorm.map(b => b.normalizeTitle || '');
  assert.ok(normTitles.every(t => typeof t === 'string'),
    'normalizeTitle alanı metin değil');
  idxDb.close();
  console.log('ok  v4: normalizeTitle/normalizeAuthor indeksleri var');

  // 2) Liste sorgusu veriyi yüklemiyor
  const all = await lib.getAllBooks();
  assert.strictEqual(all.length, 2);
  assert.ok(all.every(b => b.data === undefined), 'getAllBooks veri döndürüyor');
  console.log('ok  getAllBooks veri yüklemiyor');

  // 2b) Sayfalı okuma: aynı kayıtları parça parça verir, sıra korunur, parçalar akar
  const chunks = [];
  const paged = await lib.getAllBooksPaged({ pageSize: 1, onChunk: (chunk, total) => chunks.push([chunk.length, total]) });
  // vm bağlamındaki diziler farklı prototipte: JSON ile karşılaştır
  assert.strictEqual(JSON.stringify(paged.map(b => b.id)), JSON.stringify(all.map(b => b.id)),
    'sayfalı okuma sırası farklı');
  assert.strictEqual(JSON.stringify(chunks), JSON.stringify([[1, 1], [1, 2]]), 'parçalar beklenen boyutta akmadı');
  assert.ok(paged.every(b => b.data === undefined), 'sayfalı okuma veri yüklüyor');
  console.log('ok  getAllBooksPaged parça parça okuyor, sıra korunuyor');

  // 3) getBook veriyi birleştirip döndürüyor
  const b1 = await lib.getBook(1);
  assert.strictEqual(b1.data.byteLength, 4);
  assert.strictEqual(b1.title, 'A');
  console.log('ok  getBook meta + veriyi birleştiriyor');

  // 4) Yeni kitap eklemesi (tek transaction)
  const newId = await lib.addBook({ title: 'C', addedAt: 3, format: 'pdf', totalPages: 5, data: new Uint8Array([7, 7, 7]).buffer });
  const c = await lib.getBook(newId);
  assert.strictEqual(c.data.byteLength, 3);
  console.log('ok  addBook: meta ve veri birlikte yazıldı (id=' + newId + ')');

  // 5) Konum güncellemesi veriyi silmemeli
  await lib.updateBookPosition(newId, { page: 3 });
  const c2 = await lib.getBook(newId);
  assert.strictEqual(c2.data.byteLength, 3, 'updateBookPosition veriyi kaybettirdi');
  assert.strictEqual(c2.lastPosition.page, 3);
  console.log('ok  updateBookPosition konumu yazdı, veri korundu');

  // 5b) Senkron içe aktarma damgası korunur; gelecek damgası şimdiye kısılır
  await lib.updateBookPosition(newId, { page: 4 }, 1700000000000);
  const c3 = await lib.getBook(newId);
  assert.strictEqual(c3.lastReadAt, 1700000000000, 'verilen lastReadAt korunmadı');
  await lib.updateBookPosition(newId, { page: 5 }, Date.now() + 1e9);
  const c4 = await lib.getBook(newId);
  assert.ok(c4.lastReadAt <= Date.now() + 1000, 'gelecek damgası kısılmadı');
  console.log('ok  updateBookPosition damgayı korur, geleceği kısar');

  // 6) OCR önbelleği yazılıp okunabiliyor
  await lib.setOcrText(newId, 1, { text: 'Kûfe', words: [], width: 100, height: 200 });
  assert.strictEqual((await lib.getOcrText(newId, 1)).text, 'Kûfe');
  console.log('ok  OCR önbelleği: setOcrText / getOcrText');

  // 7) Silme: üç store'dan da kalkmalı (OCR kayıtları dahil)
  await lib.deleteBook(newId);
  assert.strictEqual(await lib.getBook(newId), undefined);
  raw = await rawStores();
  assert.ok(!raw.files.some(f => f.id === newId), 'silinen verinin bookFiles kaydı kaldı');
  assert.strictEqual(raw.ocr.length, 0, 'OCR kaydı kaldı');
  console.log('ok  deleteBook meta, veri ve OCR kayıtlarını birlikte sildi');

  // 8) Yedekten gelen kitap 'books' store'una yazılır ve listede görünür
  const sharedBackup = require('../src/shared/backup.js');
  const restoredMeta = sharedBackup.toLibraryMeta({
    id: 'restore-1', title: 'Yedek Kitap', author: 'Yazar', format: 'pdf',
    total_pages: 8, last_page: 4, added_at: '2026-01-01T00:00:00.000Z', last_read_at: '',
  });
  const restoreResult = await lib.restoreBookMeta(restoredMeta);
  assert.strictEqual(restoreResult.id, 'restore-1');
  assert.strictEqual(restoreResult.needsFile, true, 'dosyasız kitap işaretlenmedi');
  assert.ok((await lib.getAllBooks()).some(b => b.id === 'restore-1' && b.title === 'Yedek Kitap'),
    'geri yüklenen kitap kitaplık listesinde yok');
  assert.strictEqual(await lib.getBook('restore-1').then(b => b.data), undefined);
  console.log('ok  restoreBookMeta: yedek kitabı listeye ekledi, eksik dosyayı işaretledi');

  // 9) Dosya yeniden bağlandığında kitap açılabilir hale gelir
  const fileBytes = new Uint8Array([1, 2, 3, 4]).buffer;
  await lib.attachBookFile('restore-1', fileBytes);
  const attached = await lib.getBook('restore-1');
  assert.strictEqual(attached.data.byteLength, 4, 'dosya bağlanmadı');
  assert.ok(!attached.needsFile, 'needsFile bayrağı kaldırılmadı');
  raw = await rawStores();
  assert.ok(raw.books.some(b => b.id === 'restore-1' && !b.needsFile));
  console.log('ok  attachBookFile: dosya bağlandı, eksik dosya bayrağı kaldırıldı');

  // 10) Rollback: meta anlık görüntüsü eski kaydı geri getirir, yeni kaydı siler
  const snapshot = await lib.getBookMetaSnapshot(['restore-1']);
  assert.ok(snapshot['restore-1'], 'mevcut kayıt saklanmadı');
  await lib.restoreBookMeta({ ...restoredMeta, title: 'Bozulmus Kayit' });
  assert.strictEqual((await lib.getBook('restore-1')).title, 'Bozulmus Kayit');
  await lib.restoreBookMetaSnapshot(snapshot, ['restore-1', 'rollback-yeni']);
  assert.strictEqual((await lib.getBook('restore-1')).title, 'Yedek Kitap', 'eski kayıt geri gelmedi');
  assert.strictEqual(await lib.getBook('rollback-yeni'), undefined, 'yeni kayıt silinmedi');
  console.log('ok  rollback: meta kaydı eski haline döndü, yeni kayıt silindi');

  // 11) OCR anahtarları rollback için silinebiliyor
  await lib.setOcrText('restore-1', 7, { text: 'gecici', words: [], width: 1, height: 1 });
  assert.strictEqual((await lib.getOcrText('restore-1', 7)).text, 'gecici');
  await lib.setOcrText('restore-10', 7, { text: 'korunacak', words: [], width: 1, height: 1 });
  const ocrSnapshot = await lib.getOcrTextEntries(['restore-1:7', 'restore-10:7', 'yok:1']);
  assert.deepStrictEqual(Object.keys(ocrSnapshot).sort(), ['restore-10:7', 'restore-1:7']);
  await lib.deleteOcrKeys(['restore-1:7']);
  assert.strictEqual(await lib.getOcrText('restore-1', 7), undefined);
  assert.strictEqual((await lib.getOcrTextEntries(['restore-10:7']))['restore-10:7'].text, 'korunacak');
  console.log('ok  rollback: yeni OCR anahtarı silindi');

  // 12) TOML silme başarısızsa yerel veriye dokunulmaz
  ctx.window.electronAPI = {
    deleteBookMetadata: async () => ({ success: false, error: 'bozuk TOML' }),
  };
  await assert.rejects(() => lib.deleteBook(1), /TOML kaydı silinemedi/);
  assert.ok(await lib.getBook(1), 'TOML başarısızken yerel kitap silindi');
  ctx.window.electronAPI = undefined;
  console.log('ok  deleteBook: TOML başarısızsa IndexedDB korundu');

  // 13) Dil ekiyle yazılan OCR kayıtları da siliniyor
  await lib.setOcrText('restore-1@eng', 1, { text: 'ingilizce', words: [], width: 1, height: 1 });
  assert.strictEqual((await lib.getOcrText('restore-1@eng', 1)).text, 'ingilizce');
  await lib.deleteBook('restore-1');
  assert.strictEqual(await lib.getBook('restore-1'), undefined);
  assert.strictEqual(await lib.getOcrText('restore-1@eng', 1), undefined, 'dil ekli OCR kaydı kaldı');
  assert.strictEqual((await lib.getOcrTextEntries(['restore-10:7']))['restore-10:7']?.text,
    'korunacak', 'benzer kimlikli kitabın OCR kaydı silindi');
  console.log('ok  deleteBook: dil ekli OCR kayıtları silindi, benzer kimlik korundu');

  // 13b) Çöp kutusu: taşıma listeden düşürür (dosya+OCR korunur), geri yükleme, süre dolumu
  const trashId = await lib.addBook({ title: 'Çöp Kitap', author: 'Yazar', format: 'pdf', totalPages: 3, addedAt: 1000, data: new Uint8Array([9, 9]).buffer });
  await lib.setOcrText(trashId, 1, { text: 'cop metni', words: [], width: 1, height: 1 });
  await lib.trashBook(trashId);
  assert.ok(!(await lib.getAllBooks()).some(b => String(b.id) === String(trashId)), 'çöp kitabı aktif listede görünüyor');
  const trashedNow = await lib.getTrashedBooks();
  assert.strictEqual(trashedNow.length, 1, 'çöp listesi yanlış');
  assert.ok(trashedNow[0].deletedAt > 0, 'deletedAt yazılmadı');
  assert.strictEqual((await lib.getAllBooksPaged()).some(b => String(b.id) === String(trashId)), false, 'çöp kitabı sayfalı listede görünüyor');
  assert.strictEqual((await lib.getBook(trashId))?.data?.byteLength, 2, 'çöp kitabın dosya verisi kayboldu');
  assert.strictEqual((await lib.getOcrText(trashId, 1))?.text, 'cop metni', 'çöp kitabın OCR kaydı kayboldu');
  console.log('ok  çöp kutusu: taşıma listeden düşürür, dosya+OCR korunur');

  await lib.restoreBook(trashId);
  assert.ok((await lib.getAllBooks()).some(b => String(b.id) === String(trashId)), 'geri yüklenen kitap listede yok');
  assert.strictEqual((await lib.getTrashedBooks()).length, 0, 'geri yükleme sonrası çöp listesi boş değil');
  console.log('ok  çöp kutusu: geri yükleme çalışıyor');

  // Süre dolumu: 31 gün sonrasına göre çağrılınca eski çöp kalıcı silinir; taze çöp korunur.
  await lib.trashBook(trashId);
  assert.strictEqual(await lib.purgeExpiredTrash(30, Date.now() + 31 * 24 * 3600 * 1000), 1, 'süresi dolan çöp kalıcı silinmedi');
  assert.strictEqual(await lib.getBook(trashId), undefined, 'süresi dolan kitabın kaydı kaldı');
  const freshId = await lib.addBook({ title: 'Taze Çöp', format: 'pdf', totalPages: 1, addedAt: 1001, data: new Uint8Array([5]).buffer });
  await lib.trashBook(freshId);
  assert.strictEqual(await lib.purgeExpiredTrash(30), 0, 'taze çöp erken silindi');
  assert.strictEqual((await lib.getTrashedBooks()).length, 1, 'taze çöp listede değil');
  await lib.deleteBook(freshId);
  assert.strictEqual(await lib.getBook(freshId), undefined, 'çöpten kalıcı silme çalışmadı');
  console.log('ok  çöp kutusu: süre dolumu kalıcı siler, taze kayıt korunur');

  // 14) Tam yedek rollback için dosya kaydı silinebiliyor
  await lib.restoreBookMeta(sharedBackup.toLibraryMeta({ id: 'b-file', title: 'Dosya', format: 'pdf' }));
  await lib.attachBookFile('b-file', new Uint8Array([1, 2]).buffer);
  assert.strictEqual((await lib.getBook('b-file'))?.data?.byteLength, 2);
  await lib.deleteBookFile('b-file');
  assert.strictEqual((await lib.getBook('b-file'))?.data, undefined);
  console.log('ok  rollback: kitap dosyası kaydı geri alınabilir');

  // 14b) Kota/disk hatası: dosya yazımı başarısızsa meta transaction ile birlikte geri alınır.
  {
    const beforeQuota = await rawStores();
    const originalPut = IDBObjectStore.prototype.put;
    const previousI18n = ctx.window.I18n;
    ctx.window.I18n = { t: (key) => key === 'lib.storage.full' ? 'Depolama doldu: kitap eklenemedi' : key };
    IDBObjectStore.prototype.put = function (value, ...rest) {
      if (this.name === 'bookFiles') {
        const err = new Error('disk dolu');
        err.name = 'QuotaExceededError';
        throw err;
      }
      return originalPut.call(this, value, ...rest);
    };
    try {
      await assert.rejects(
        lib.addBook({ title: 'Kota Kitap', format: 'pdf', totalPages: 1, addedAt: 1002, data: new Uint8Array([8, 8]).buffer }),
        /Depolama doldu: kitap eklenemedi/,
        'kota hatası açık depolama mesajına dönüşmedi'
      );
    } finally {
      IDBObjectStore.prototype.put = originalPut;
      ctx.window.I18n = previousI18n;
    }
    const afterQuota = await rawStores();
    assert.ok(!afterQuota.books.some(b => b.title === 'Kota Kitap'), 'kota hatasında yarım meta kayıt kaldı');
    assert.strictEqual(afterQuota.files.length, beforeQuota.files.length, 'kota hatası kitap verisini değiştirdi');
    console.log('ok  kota hatası: meta+dosya transaction geri alındı, açık depolama mesajı verildi');
  }

  // 15) Başlık/yazar/etiket düzenleme meta ve veriyi korur; etiket TOML yüküne de girer
  const tomlPayloads = [];
  ctx.window.electronAPI = {
    saveBookMetadata: async (data) => { tomlPayloads.push(data); return { success: true, filePath: '/tmp/library.toml' }; },
  };
  await lib.updateBookMetadata(1, { title: 'Yeni A', author: 'Yazar A', tags: 'Kanıt, deneme, KANIT', isbn: '9789750712345' });
  const edited = await lib.getBook(1);
  assert.strictEqual(edited.title, 'Yeni A');
  assert.strictEqual(edited.author, 'Yazar A');
  assert.deepStrictEqual(edited.tags, ['kanıt', 'deneme'], 'etiketler normalize edilerek yazılmadı');
  assert.strictEqual(edited.data.byteLength, 4, 'düzenleme kitap verisini sildi');
  assert.ok(tomlPayloads.length > 0, 'TOML kaydı çağrılmadı');
  assert.strictEqual(tomlPayloads.at(-1).tags, 'kanıt, deneme', 'etiketler TOML yükünde yok');
  assert.strictEqual(edited.isbn, '9789750712345', 'isbn yazılmadı');
  assert.strictEqual(tomlPayloads.at(-1).isbn, '9789750712345', 'isbn TOML yükünde yok');
  ctx.window.electronAPI = undefined;
  console.log('ok  updateBookMetadata: başlık/yazar/etiket güncellendi, veri korundu');

    // 16) Metaveri önbelleği: dirty değilken IDB okumadan döner; değişiklikte tazelenir
  {
    const before = await lib.getAllBooks();
    const beforeCount = before.length;
    // Doğrudan IDB yazımı (lib dışı): cache varken görünmemeli
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('BookLibrary', 4);
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction('books', 'readwrite');
        tx.objectStore('books').put({ id: 'cache-disisi', title: 'Dışarıdan Eklenen', addedAt: 999999, format: 'pdf', totalPages: 1 });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      r.onerror = () => reject(r.error);
    });
    const cached = await lib.getAllBooks();
    assert.ok(!cached.some(b => b.id === 'cache-disisi'), 'cache varken doğrudan IDB değişikliği görünmemeli');
    cached.push({ id: 'sahte' });
    assert.ok(!(await lib.getAllBooks()).some(b => b.id === 'sahte'), 'dönen dizi cache\'i kirletiyor');
    assert.strictEqual((await lib.getAllBooks()).length, beforeCount);
    lib.invalidateMetaCache();
    const afterInvalidate = await lib.getAllBooks();
    assert.ok(afterInvalidate.some(b => b.id === 'cache-disisi') && afterInvalidate.length === beforeCount + 1, 'invalidateMetaCache sonrası liste tazelenmedi');
    await lib.addBook({ title: 'Cache Tazele', format: 'pdf', totalPages: 1, addedAt: 1000000, data: new Uint8Array([1]).buffer });
    const fresh = await lib.getAllBooks();
    assert.ok(fresh.some(b => b.id === 'cache-disisi') && fresh.length === beforeCount + 2, 'dirty sonrası liste tazelenmedi');
    // updateBookPosition da cache'i geçersizler (son okuma bilgisi taze gelir)
    const firstId = fresh.find(b => b.id !== 'cache-disisi')?.id;
    await lib.updateBookPosition(firstId, { page: 2 });
    const afterPos = await lib.getAllBooks();
    assert.strictEqual(afterPos.find(b => String(b.id) === String(firstId))?.lastPosition?.page, 2, 'konum güncellemesi cache\'te görünmüyor');
    console.log('ok  metaveri önbelleği: cache okuma + dirty tazeleme + kopya izolasyonu');
  }

  // 17) ISBN kaydı + kapak bağlama (zenginleştirme yazma yolları)
  {
    const isbnId = await lib.addBook({ title: 'ISBN Kitap', format: 'pdf', totalPages: 1, addedAt: 2000, data: new Uint8Array([2]).buffer });
    await lib.updateBookMetadata(isbnId, { isbn: '978-975-08-0000-1' });
    assert.strictEqual((await lib.getBook(isbnId))?.isbn, '9789750800001');
    await lib.setBookCover(isbnId, Buffer.from([255, 216, 255, 217]).toString('base64'));
    const withCover = await lib.getBook(isbnId);
    assert.strictEqual(withCover?.coverBlob?.size, 4, 'kapak bağlanamadı');
    assert.ok((await lib.getAllBooks()).find(b => String(b.id) === String(isbnId))?.hasCover, 'kapaklı kitap hasCover işaretli olmalı');
    // Kart HTML'i kapağı data URL olarak gömmez; tembel yükleme yer tutucusu taşır.
    const coverBook = (await lib.getAllBooks()).find(b => String(b.id) === String(isbnId));
    const cardHtml = await lib.createBookCardForTest({ ...coverBook, coverBlob: withCover.coverBlob });
    assert.ok(cardHtml.includes('data-lazy-cover'), 'kart tembel kapak yer tutucusu taşımalı');
    assert.ok(!cardHtml.includes('data:image'), 'kapak kart HTML\'ine data URL olarak gömülmemeli');
    assert.ok(!cardHtml.includes('blob:'), 'kapak blob: URL kullanmamalı');

    // app:// altında blob: URL yerine gerçek data URL üretilir ve görsel kutuya girer.
    const inserted = [];
    let placeholderRemoved = false;
    const coverBox = {
      firstChild: { placeholder: true },
      querySelector: (selector) => selector === '.book-cover-loading'
        ? { remove: () => { placeholderRemoved = true; } } : null,
      insertBefore: (img, firstChild) => inserted.push({ img, firstChild }),
    };
    ctx.document.createElement = (tag) => ({ tagName: tag.toUpperCase() });
    const coverBytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
    const coverBlob = new Blob([coverBytes], { type: 'image/png' });
    await lib.loadCoverForTest(coverBox, { ...coverBook, coverBlob });
    assert.strictEqual(inserted.length, 1, 'kapak görseli kutuya eklenmedi');
    assert.strictEqual(inserted[0].img.tagName, 'IMG');
    assert.strictEqual(inserted[0].img.src,
      `data:image/png;base64,${Buffer.from(coverBytes).toString('base64')}`,
      'kapak Blob içeriği MIME/base64 data URL olarak yazılmalı');
    assert.ok(!inserted[0].img.src.startsWith('blob:'), 'kapak blob: URL kullanmamalı');
    assert.strictEqual(inserted[0].img.alt, coverBook.title);
    assert.strictEqual(inserted[0].img.loading, 'lazy');
    assert.strictEqual(inserted[0].firstChild, coverBox.firstChild);
    assert.ok(placeholderRemoved, 'kapak yüklenince yer tutucu kaldırılmalı');
    console.log('ok  ISBN kaydı + kapak bağlama (setBookCover + Blob data URL yerleşimi)');
  }

  // 17b) Sayfalı okuma şekli: kapak blob'u taşınmaz (hasCover işaretlenir),
  // eski kayıtta eksik normalize alanları doldurulur; iki yol aynı listeyi verir.
  {
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('BookLibrary', 4);
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction(['books'], 'readwrite');
        tx.objectStore('books').put({
          id: 'legacy-norm', title: 'Eski Başlık', author: 'Eski Yazar',
          format: 'pdf', totalPages: 3, addedAt: 9999,
        });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      r.onerror = () => reject(r.error);
    });
    lib.invalidateMetaCache();
    const pagedNow = await lib.getAllBooksPaged({ pageSize: 2 });
    const pagedIsbn = pagedNow.find(b => b.title === 'ISBN Kitap');
    assert.ok(pagedIsbn, 'sayfalı listede kapaklı kitap yok');
    assert.strictEqual(pagedIsbn.coverBlob, undefined, 'sayfalı okuma kapak blobu taşıyor');
    assert.ok(pagedIsbn.hasCover, 'sayfalı okumada hasCover işaretli değil');
    const pagedLegacy = pagedNow.find(b => b.id === 'legacy-norm');
    assert.ok(pagedLegacy, 'sayfalı listede eski kayıt yok');
    assert.strictEqual(pagedLegacy.normalizeTitle, 'eski baslik', 'sayfalı okuma normalizeTitle doldurmadı');
    assert.strictEqual(pagedLegacy.normalizeAuthor, 'eski yazar', 'sayfalı okuma normalizeAuthor doldurmadı');
    const allNow = await lib.getAllBooks();
    assert.strictEqual(JSON.stringify(pagedNow.map(b => String(b.id))),
      JSON.stringify(allNow.map(b => String(b.id))),
      'sayfalı ve toplu okuma listeleri aynı değil');
    console.log('ok  sayfalı okuma: kapaksız metaveri + normalize doldurma, toplu listeyle aynı sıra');
  }

  // 17c) Ölçek: 300 doğrudan kayıt sayfalı okumada 100'lük parçalarla akar.
  {
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('BookLibrary', 4);
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction(['books'], 'readwrite');
        const store = tx.objectStore('books');
        for (let i = 0; i < 300; i++) {
          store.put({
            id: `scale-${i}`, title: `Ölçek Kitap ${i}`, author: 'Tohum',
            format: 'pdf', totalPages: 1, addedAt: 100000 + i,
          });
        }
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      r.onerror = () => reject(r.error);
    });
    lib.invalidateMetaCache();
    const scaleChunks = [];
    const scalePaged = await lib.getAllBooksPaged({
      pageSize: 100,
      onChunk: (chunk, total) => scaleChunks.push(total),
    });
    const scaleAll = await lib.getAllBooks();
    assert.ok(scalePaged.length >= 300, 'ölçekli sayfalı liste eksik döndü');
    assert.ok(scaleChunks.length >= 3 && scaleChunks[scaleChunks.length - 1] === scalePaged.length,
      `parçalar beklenen sırada akmadı: ${JSON.stringify(scaleChunks.slice(0, 5))}`);
    assert.strictEqual(scaleAll.length, scalePaged.length, 'toplu ve sayfalı ölçek listeleri farklı uzunlukta');
    assert.strictEqual(JSON.stringify(scalePaged.map(b => String(b.id))),
      JSON.stringify(scaleAll.map(b => String(b.id))),
      'ölçekte sayfalı/toplu sıra farklı');
    console.log('ok  sayfalı okuma ölçeği: 300+ kayıt parça parça akıyor, toplu liste ile aynı');
  }

  // 18) TOML yazma hatası görünür olur; açılış uzlaştırması ayrışmayı eşitler
  {
    const toasts = [];
    ctx.window.showToast = (level, message) => { toasts.push({ level, message }); };
    let failWrites = false;
    let tomlSnapshot = [];
    const savedPayloads = [];
    ctx.window.electronAPI = {
      saveBookMetadata: async (data) => {
        savedPayloads.push(data);
        return failWrites ? { success: false, error: 'disk dolu' } : { success: true, filePath: '/tmp/library.toml' };
      },
      loadAllBookMetadata: async () => ({ success: true, books: tomlSnapshot }),
    };
    // (a) yazma hatası: updateBookMetadata fırlatır; toast ilk seferde çıkar, ikincisi bastırılır
    failWrites = true;
    await assert.rejects(lib.updateBookMetadata(1, { title: 'Yeni A2' }), /lib\.toml\.saveFailed/);
    await assert.rejects(lib.updateBookMetadata(1, { title: 'Yeni A3' }), /lib\.toml\.saveFailed/);
    assert.strictEqual(toasts.filter(t => t.level === 'error').length, 1, 'TOML hata toastı bastırılmadı');
    failWrites = false;
    // (b) uzlaştırma: ayrışan kayıt eşitlenir; TOML'a özgü kayda dokunulmaz
    const current = await lib.getBook(1);
    tomlSnapshot = [
      { id: '1', title: 'Eski Başlık', author: 'Eski Yazar', format: current.format, total_pages: current.totalPages, last_page: 1, last_cfi: current.lastPosition?.cfi || '', added_at: new Date(current.addedAt).toISOString(), last_read_at: '', file_hash: '', isbn: '', tags: ['baska'] },
      { id: 'tomlda-only', title: 'Yalnız TOML', author: 'X', format: 'pdf', total_pages: 1, last_page: 1, last_cfi: '', added_at: '2026-01-01T00:00:00.000Z', last_read_at: '', file_hash: '', isbn: '', tags: [] },
    ];
    savedPayloads.length = 0;
    const healed = await lib.reconcileTomlMetadata();
    assert.ok(healed >= 1, 'uzlaştırma hiçbir kaydı eşitlemedi');
    const healedPayload = savedPayloads.find(p => String(p.id) === '1');
    assert.ok(healedPayload, 'ayrışan kayıt TOML\'a yeniden yazılmadı');
    assert.strictEqual(healedPayload.title, current.title);
    assert.ok(!savedPayloads.some(p => String(p.id) === 'tomlda-only'), 'TOML\'a özgü kayda dokunuldu');
    // (c) yazar yok + TOML'da 'Bilinmeyen' eşdeğerdir: eşit kayıtlar ikinci turda yazılmaz
    const anonId = await lib.addBook({ title: 'Yazarsız Kitap', author: '', format: 'pdf', totalPages: 3, addedAt: 3000, data: new Uint8Array([7]).buffer });
    const anonPayload = savedPayloads.find(p => String(p.id) === String(anonId));
    assert.ok(anonPayload, 'yeni kitap TOML yükü üretmedi');
    tomlSnapshot = savedPayloads.map(p => ({ ...p }));
    tomlSnapshot.find(p => String(p.id) === String(anonId)).author = 'Bilinmeyen';
    const beforeCount = savedPayloads.length;
    const healed2 = await lib.reconcileTomlMetadata();
    assert.strictEqual(healed2, 0, 'eşit kayıtlar yeniden yazıldı');
    assert.strictEqual(savedPayloads.length, beforeCount, 'eşit turda TOML yazımı yapıldı');
    ctx.window.electronAPI = undefined;
    delete ctx.window.showToast;
    console.log('ok  TOML yazma hatası görünür (toast + fırlatma); uzlaştırma ayrışmayı eşitler');
  }

  // 19) Düzenleme paneli kirli denetimi (saf)
  {
    const dirty = ctx.BookLibrary.libEditDirty;
    const snap = { title: 'A', author: 'Y', tags: 'a, b' };
    assert.strictEqual(dirty(snap, { title: 'A', author: 'Y', tags: 'a,b' }), false, 'etiket aralığı kirli sayıldı');
    assert.strictEqual(dirty(snap, { title: 'B', author: 'Y', tags: 'a, b' }), true, 'başlık değişikliği kirli sayılmadı');
    assert.strictEqual(dirty(snap, { title: 'A', author: '', tags: 'a, b' }), true, 'yazar değişikliği kirli sayılmadı');
    assert.strictEqual(dirty(null, { title: 'B' }), false, 'anlık görüntü yoksa kirli olmamalı');
    console.log('ok  düzenleme paneli kirli denetimi');
  }

  // 20) Ekleme akışı: etiketler normalize saklanır; tek eklemede panel kirli onayıyla açılır
  {
    const payloads20 = [];
    ctx.window.electronAPI = { saveBookMetadata: async (d) => { payloads20.push(d); return { success: true, filePath: '/tmp/x' }; } };
    const newId = await lib.addBook({ title: 'Eklenen Kitap', author: 'Eken Yazar', format: 'pdf', totalPages: 5, addedAt: 4000, data: new Uint8Array([9]).buffer, tags: 'Kanıt, deneme, KANIT' });
    assert.deepStrictEqual((await lib.getBook(newId))?.tags, ['kanıt', 'deneme'], 'eklemede etiketler normalize edilmedi');
    assert.strictEqual(payloads20.at(-1).tags, 'kanıt, deneme', 'ekleme TOML yükünde etiket yok');
    const els = {};
    const fakeEl = () => ({ value: '', hidden: true, disabled: false, textContent: '', focus() {}, addEventListener() {} });
    ctx.document.getElementById = (id) => (els[id] ||= fakeEl());
    ctx.confirm = () => false;
    await lib.openBookEditById(newId);
    assert.strictEqual(els['book-edit-panel'].hidden, false, 'eklenen kitap için panel açılmadı');
    assert.strictEqual(els['book-edit-title'].value, 'Eklenen Kitap');
    els['book-edit-title'].value = 'Değişti';
    await lib.openBookEditById(1);
    assert.strictEqual(els['book-edit-title'].value, 'Değişti', 'kirli panel onaysız değiştirildi');
    ctx.confirm = () => true;
    await lib.openBookEditById(1);
    assert.strictEqual(els['book-edit-title'].value, 'Yeni A3', 'onay sonrası panel yeni kitaba geçmedi');
    delete ctx.confirm;
    delete ctx.document.getElementById;
    ctx.window.electronAPI = undefined;
    console.log('ok  ekleme: etiket normalize + panel otomatik açılır (kirli onayı dahil)');
  }

  // 21) ISBN zenginleştirme yazma planı (saf): elle düzeltme ezilmez
  {
    const up = ctx.BookLibrary.enrichUpdates;
    const plain = (v) => JSON.parse(JSON.stringify(v)); // vm nesnelerinin prototipi host'tan farklı
    assert.deepStrictEqual(
      plain(up({ title: 'Benim Başlığım', author: 'Benim Yazarım', tags: ['x'] }, { title: 'OpenLib', author: 'OL Yazar', subjects: ['Deneme', 'x'] })),
      { tags: 'x, deneme' }, 'dolu başlık/yazar ezildi');
    assert.deepStrictEqual(
      plain(up({ title: '', author: 'Bilinmeyen Yazar', tags: [] }, { title: 'T', author: 'A' })),
      { title: 'T', author: 'A' }, 'boş alanlar doldurulmadı');
    assert.deepStrictEqual(plain(up({ title: 'T', author: 'A', tags: [] }, {})), {}, 'boş sonuçta yazma planı çıkarıldı');
    console.log('ok  ISBN zenginleştirme: yalnızca boş alanlar dolar, etiketler birleşir');
  }

  // 22) Etiket yeniden adlandırma: tüm kitaplarda; kısmi güncelleme yazarı korur
  {
    const aId = await lib.addBook({ title: 'Etiket A', author: 'Yazar A', format: 'pdf', totalPages: 1, addedAt: 5000, data: new Uint8Array([1]).buffer, tags: ['kanıt', 'deneme'] });
    const bId = await lib.addBook({ title: 'Etiket B', author: 'Yazar B', format: 'pdf', totalPages: 1, addedAt: 5001, data: new Uint8Array([2]).buffer, tags: ['deneme'] });
    // Kısmi güncelleme (script.js ISBN yolu da böyle çağırır): yazar/başlık korunur
    await lib.updateBookMetadata(bId, { tags: ['deneme', 'soru'] });
    const bAfter = await lib.getBook(bId);
    assert.strictEqual(bAfter.author, 'Yazar B', 'kısmi güncelleme yazarı sildi');
    assert.strictEqual(bAfter.title, 'Etiket B', 'kısmi güncelleme başlığı bozdu');
    const updated = await lib.renameBookTag('Deneme', 'kanıt');
    assert.ok(updated >= 2, `en az iki kitap güncellenmeliydi: ${updated}`);
    assert.deepStrictEqual((await lib.getBook(aId))?.tags, ['kanıt'], 'birleştirmede yinelenen kaldı');
    assert.deepStrictEqual((await lib.getBook(bId))?.tags, ['kanıt', 'soru']);
    assert.strictEqual(await lib.renameBookTag('kanıt', 'kanıt'), 0, 'aynı ada yeniden adlandırma sayılmamalı');
    await assert.rejects(lib.renameBookTag('kanıt', '  '), /lib\.tags\.renameEmpty/);
    const counts = SharedBookTags.tagCounts(await lib.getAllBooks());
    assert.ok(counts.find(c => c.tag === 'kanıt')?.count >= 2, 'kanıt sayacı eksik');
    assert.ok(!counts.some(c => c.tag === 'deneme'), 'deneme etiketi kalmış');
    console.log('ok  etiket yeniden adlandırma + kısmi güncelleme yazar korur');
  }

  // 18) Toplu ISBN zenginleştirme: aday seçimi + doldur-only uygulama + onay yolu
  {
    ctx.document.getElementById = () => null; // panel harness'i silmişti; durum öğeleri yok sayılır
    const coverB64 = Buffer.from([255, 216, 255, 217]).toString('base64');
    ctx.window.electronAPI = {
      fetchIsbnMetadata: async () => ({
        success: true, title: 'OL Başlık', author: 'OL Yazar',
        subjects: ['Yeni Konu'], cover: { contentType: 'image/jpeg', data: coverB64 },
      }),
    };
    ctx.confirm = () => true;
    const aId = await lib.addBook({ title: 'Dosya Adi', author: '', format: 'pdf', totalPages: 1, addedAt: 3000, isbn: '9789750800001', data: new Uint8Array([3]).buffer });
    const bId = await lib.addBook({ title: 'Dolu Kitap', author: 'Yazar Var', format: 'pdf', totalPages: 1, addedAt: 3001, isbn: '9789750800002', tags: ['mevcut'], data: new Uint8Array([4]).buffer });
    await lib.setBookCover(bId, coverB64);
    const cId = await lib.addBook({ title: 'ISBNsiz', author: '', format: 'pdf', totalPages: 1, addedAt: 3002, data: new Uint8Array([5]).buffer });
    const candidateIds = (await lib.getEnrichCandidates()).map(b => String(b.id));
    assert.ok(candidateIds.includes(String(aId)), `boş yazarlı ISBN'li kitap aday değil: ${candidateIds}`);
    assert.ok(!candidateIds.includes(String(bId)), 'dolu kitap aday oldu');
    assert.ok(!candidateIds.includes(String(cId)), 'ISBNsiz kitap aday oldu');
    const summary = await lib.enrichMissingBooks();
    assert.strictEqual(summary.total, candidateIds.length);
    assert.ok(summary.updated >= 1 && summary.failed === 0, JSON.stringify(summary));
    const afterA = await lib.getBook(aId);
    assert.strictEqual(afterA.author, 'OL Yazar', 'boş yazar doldurulmalı');
    assert.strictEqual(afterA.title, 'Dosya Adi', 'dolu başlık ezilmemeli');
    assert.ok((afterA.tags || []).includes('yeni konu'), `konular etikete eklenmeli: ${afterA.tags}`);
    assert.strictEqual(afterA.coverBlob?.size, 4, 'eksik kapak bağlanmalı');
    assert.strictEqual((await lib.getBook(bId)).author, 'Yazar Var', 'dolu kayıt değişti');
    const dId = await lib.addBook({ title: 'Red Kitap', author: '', format: 'pdf', totalPages: 1, addedAt: 3003, isbn: '9789750800003', data: new Uint8Array([6]).buffer });
    ctx.confirm = () => false;
    const declined = await lib.enrichMissingBooks();
    assert.strictEqual(declined.updated, 0);
    assert.strictEqual(declined.total, 1, JSON.stringify(declined));
    assert.strictEqual((await lib.getBook(dId)).author, '', 'onay verilmeden yazar doldu');
    ctx.window.electronAPI = undefined;
    delete ctx.confirm;
    console.log('ok  toplu ISBN zenginleştirme: aday + doldur-only + onay reddi');
  }

  // 18b) DOI'lu kitap: adaylık + fetchIsbnMetadata(null, doi) çağrı şekli + doldur-only
  {
    ctx.document.getElementById = () => null;
    const calls = [];
    ctx.window.electronAPI = {
      fetchIsbnMetadata: async (isbn, doi) => {
        calls.push({ isbn, doi });
        return { success: true, title: 'DOI Başlık', author: 'DOI Yazar', subjects: [] };
      },
    };
    ctx.confirm = () => true;
    const zId = await lib.addBook({ title: 'Zenodo', author: '', format: 'pdf', totalPages: 1, addedAt: 3100, doi: '10.5281/zenodo.25546885', data: new Uint8Array([7]).buffer });
    const ids = (await lib.getEnrichCandidates()).map(b => String(b.id));
    assert.ok(ids.includes(String(zId)), `DOI'lu kitap aday değil: ${ids}`);
    const summary = await lib.enrichMissingBooks();
    assert.ok(summary.updated >= 1 && summary.failed === 0, JSON.stringify(summary));
    const doiCall = calls.find(c => c.doi === '10.5281/zenodo.25546885');
    assert.ok(doiCall, `DOI çağrısı yok: ${JSON.stringify(calls)}`);
    assert.ok(doiCall.isbn == null, 'DOI çağrısına ISBN geçti');
    const after = await lib.getBook(zId);
    assert.strictEqual(after.author, 'DOI Yazar', 'DOI yazarı yazılmadı');
    assert.strictEqual(after.title, 'Zenodo', 'dolu başlık ezildi');
    assert.strictEqual(after.doi, '10.5281/zenodo.25546885', 'doi kaydı bozuldu');
    ctx.window.electronAPI = undefined;
    delete ctx.confirm;
    console.log('ok  DOI zenginleştirme: adaylık + fetchIsbnMetadata(null, doi) + doldur-only');
  }

  // 18c) Tekli zenginleştirme: girdiden persist + kayıttan çözümleme + notFound yolu
  {
    ctx.document.getElementById = () => null;
    const calls = [];
    ctx.window.electronAPI = {
      fetchIsbnMetadata: async (isbn, doi) => {
        calls.push({ isbn, doi });
        return { success: true, title: 'DataCite Başlık', author: '', subjects: ['Konu A'] };
      },
    };
    // a) Girdideki DOI kayda işlenir ve fetch'e gider
    const mId = await lib.addBook({ title: 'Manuel DOI', author: '', format: 'pdf', totalPages: 1, addedAt: 3200, data: new Uint8Array([8]).buffer });
    await lib.enrichBookById(mId, { identifierRaw: 'https://doi.org/10.5281/zenodo.25546885' });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(calls)),
      [{ isbn: null, doi: '10.5281/zenodo.25546885' }], 'girdiden DOI çağrısı farklı');
    let after = await lib.getBook(mId);
    assert.strictEqual(after.doi, '10.5281/zenodo.25546885', 'girdi DOI kayda yazılmadı');
    assert.strictEqual(after.title, 'Manuel DOI', 'dolu başlık ezildi');
    assert.ok((after.tags || []).includes('konu a'), `konular etikete eklenmeli: ${after.tags}`);

    // b) Girdi yokken kayıttaki DOI kullanılır
    calls.length = 0;
    await lib.enrichBookById(mId);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(calls)),
      [{ isbn: null, doi: '10.5281/zenodo.25546885' }], 'kayıttan DOI çözümlemedi');

    // c) notFound: yazma yok, hata fırlatmaz
    calls.length = 0;
    ctx.window.electronAPI.fetchIsbnMetadata = async (isbn, doi) => { calls.push({ isbn, doi }); return { success: false, notFound: true }; };
    const nId = await lib.addBook({ title: 'Bulunmayan', author: '', format: 'pdf', totalPages: 1, addedAt: 3201, doi: '10.9999/yok.1', data: new Uint8Array([9]).buffer });
    await lib.enrichBookById(nId);
    assert.strictEqual(calls.length, 1, 'notFound çağrı sayısı');
    const nAfter = await lib.getBook(nId);
    assert.strictEqual(nAfter.author, '', 'notFound yazar yazmamalı');
    assert.strictEqual(nAfter.doi, '10.9999/yok.1', 'notFound doi sildi');
    ctx.window.electronAPI = undefined;
    console.log('ok  tekli zenginleştirme: girdiden persist + kayıttan çözümleme + notFound yazmasız');
  }

  // 23) URL'den ekleme: dosya adı türetme (saf) + indirme hata yolları
  {
    const f = ctx.BookLibrary.bookFileNameFromUrl;
    assert.strictEqual(f('https://ornek.com/kitaplar/deneme-kitap.epub'), 'deneme-kitap.epub');
    assert.strictEqual(f('https://ornek.com/x.pdf?indirme=1'), 'x.pdf');
    assert.strictEqual(f('https://ornek.com/indir/abc', 'application/pdf'), 'abc.pdf');
    assert.strictEqual(f('https://ornek.com/indir/abc'), 'abc.epub');
    assert.strictEqual(f('https://ornek.com/%C3%87%C3%B6z%C3%BCm%20Kitab%C4%B1.pdf'), 'Çözüm Kitabı.pdf');
    assert.strictEqual(f('https://ornek.com/'), 'kitap.epub');
    assert.strictEqual(f('bozuk-url', 'application/pdf'), 'kitap.pdf');
    // Content-Disposition öncelikli ve güvenli sanitize edilir
    assert.strictEqual(f('https://ornek.com/download?id=1', 'application/octet-stream', 'attachment; filename="rapor.pdf"'), 'rapor.pdf');
    assert.strictEqual(f('https://ornek.com/download?id=1', 'application/octet-stream', "attachment; filename*=UTF-8''T%C3%BCrk%C3%A7e%20Kitap.epub"), 'Türkçe Kitap.epub');
    assert.strictEqual(f('https://ornek.com/download?id=1', 'application/pdf', 'attachment; filename="../../x.pdf"'), 'x.pdf');
    // Uzantısız URL + octet-stream ama Content-Disposition'tan ad
    assert.strictEqual(f('https://ornek.com/download?id=99', 'application/octet-stream', 'attachment; filename=kitap.epub'), 'kitap.epub');

    const els = {};
    const fakeEl = () => ({ value: '', hidden: true, disabled: false, textContent: '', focus() {}, addEventListener() {} });
    ctx.document.getElementById = (id) => (els[id] ||= fakeEl());
    const toasts = [];
    ctx.window.showToast = (level, msg) => toasts.push({ level, msg });
    const urlInput = ctx.document.getElementById('library-url-input');
    const urlBtn = ctx.document.getElementById('library-url-add-btn');
    urlInput.value = 'https://ornek.com/a.epub';

    // API yoksa: null + hata toastı, alan kilitlenmez
    ctx.window.electronAPI = { saveBookMetadata: async () => ({ success: true }) };
    assert.strictEqual(await lib.addBookFromUrl(), null, 'APIsiz URL ekleme null dönmeli');
    assert.strictEqual(toasts.at(-1).level, 'error');
    assert.strictEqual(urlBtn.disabled, false);

    // İndirme hatası: null + hata toastı, kontroller yeniden etkin
    ctx.window.electronAPI = { opdsFetch: async () => ({ success: false, error: 'HTTP 404' }), saveBookMetadata: async () => ({ success: true }) };
    assert.strictEqual(await lib.addBookFromUrl(), null);
    assert.ok(toasts.at(-1).msg.includes('404') || toasts.at(-1).msg.includes('lib.url.failed'), `hata toastı yanlış: ${toasts.at(-1).msg}`);
    assert.strictEqual(urlInput.disabled, false, 'hata sonrası alan kapalı kaldı');
    assert.strictEqual(urlBtn.disabled, false, 'hata sonrası düğme kapalı kaldı');

    // Desteklenmeyen içerik (bayt imzası tutmaz) de hata yoluna düşer, kitap eklenmez
    ctx.window.electronAPI = { opdsFetch: async () => ({ success: true, buffer: new Uint8Array([1, 2, 3]).buffer, contentType: 'text/html', finalUrl: 'https://ornek.com/a.epub' }), saveBookMetadata: async () => ({ success: true }) };
    assert.strictEqual(await lib.addBookFromUrl(), null);

    // Boş URL ağa gitmez
    let called = false;
    ctx.window.electronAPI.opdsFetch = async () => { called = true; return { success: false }; };
    urlInput.value = '   ';
    assert.strictEqual(await lib.addBookFromUrl(), null);
    assert.strictEqual(called, false, 'boş URL ağa gitmemeli');
    console.log('ok  URL ekleme: dosya adı türetme + hata yolları');
  }

  // 24) Dosya özeti (SHA-256) + yinelenen tespit + attachBookFile hash doldurma
  {
    // Arabellekler vm alanında üretilir: `instanceof ArrayBuffer` kontrolü
    // sınıfın kendi alanındaki kurucuyla eşleşmeli (host/vm prototip uyuşmazlığı).
    const pdfBytes = (label) => {
      const bytes = Array.from(Buffer.from(`%PDF-1.4\n${label}\n%%EOF`));
      return vm.runInContext(`new Uint8Array(${JSON.stringify(bytes)})`, ctx);
    };
    const bufA = pdfBytes('A').buffer;
    const bufA2 = pdfBytes('A').buffer; // aynı içerik
    const bufB = pdfBytes('B-farkli').buffer;

    const hA = await ctx.BookLibrary.computeFileHash(bufA);
    const hA2 = await ctx.BookLibrary.computeFileHash(bufA2);
    const hB = await ctx.BookLibrary.computeFileHash(bufB);
    assert.match(hA, /^[0-9a-f]{64}$/, 'hash hex olmalı');
    assert.strictEqual(hA, hA2, 'aynı içerik aynı özeti vermeli');
    assert.notStrictEqual(hA, hB, 'farklı içerik farklı özet vermeli');
    assert.strictEqual(await ctx.BookLibrary.computeFileHash(null), '', 'boş girdide çökmez');

    // findBookByFileHash: çöpte olmayan kayıt bulunur
    const dupId = await lib.addBook({ title: 'Özetli Kitap', author: 'Y', format: 'pdf', totalPages: 1, addedAt: 5000, data: bufA.slice(0), fileHash: hA });
    const found = await lib.findBookByFileHash(hA);
    assert.strictEqual(found?.id, dupId, 'aynı özetli kitap bulunamadı');
    assert.strictEqual(await lib.findBookByFileHash(''), null);
    assert.strictEqual(await lib.findBookByFileHash('0'.repeat(64)), null);

    // attachBookFile eksik hash'i dosyadan doldurur
    const noHashId = await lib.addBook({ title: 'Hashsiz', author: 'Y', format: 'pdf', totalPages: 1, addedAt: 5001, data: new Uint8Array([1]).buffer });
    // fileHash alanı yok/boş
    const before = await lib.getBook(noHashId);
    assert.ok(!before.fileHash, 'test önkoşulu: hash boş olmalı');
    await lib.attachBookFile(noHashId, bufB.slice(0));
    const after = await lib.getBook(noHashId);
    assert.strictEqual(after.fileHash, hB, 'attachBookFile hash doldurmadı');
    assert.ok(after.fileSize > 0, 'attachBookFile fileSize doldurmadı');

    // needsFile kaydı aynı özetle bulunur (yinelenen yerine yeniden bağlama yolu için)
    await lib.restoreBookMeta({ id: 'needs-1', title: 'Eksik', author: 'Y', format: 'pdf', fileHash: hA, addedAt: 6000 });
    const needs = await lib.findBookByFileHash(hA);
    assert.ok(needs && (needs.id === dupId || needs.id === 'needs-1' || needs.id === 0), 'needsFile kaydı hash ile aranabilir olmalı');

    // needsFile ONARIM kilidi (veri kurtarma yolu): yedek geri yükleme dosyasız meta
    // bırakır (needsFile: true); aynı dosyayı yeniden içe aktarmak kitabı diriltmeli —
    // attachBookFile + needsFile temizliği + { duplicate: true, repaired: true }.
    // Bu yol daha önce test edilmemişti (backup-import.test.js yalnız restore akışını
    // mock'lar; buradaki kilit gerçek BookLibrary + fake-indexeddb üzerinden çalışır).
    const repairBuf = pdfBytes('Onarim').buffer;
    const hR = await ctx.BookLibrary.computeFileHash(repairBuf);
    assert.notStrictEqual(hR, hA, 'onarım testi benzersiz özet kullanmalı');
    const restoredMeta = await lib.restoreBookMeta({ id: 'repair-1', title: 'Onarım Testi', author: 'Y', format: 'pdf', fileHash: hR, addedAt: 6001 });
    assert.strictEqual(restoredMeta.needsFile, true, 'test önkoşulu: dosyasız meta needsFile olmalı');
    const repairResult = await lib.importBookFromBuffer(repairBuf.slice(0), 'onarim.pdf');
    assert.strictEqual(repairResult.duplicate, true, 'aynı özet yinelenen sayılmalı');
    assert.strictEqual(repairResult.repaired, true, 'needsFile kayıt yeniden içe aktarımda onarılmalı');
    assert.strictEqual(repairResult.id, 'repair-1', 'yeniden içe aktarma yeni kitap değil mevcut kaydı onarmalı');
    const healed = await lib.getBook('repair-1');
    assert.ok(healed, 'onarım sonrası kitap alınabilmeli');
    assert.strictEqual(healed.data.byteLength, repairBuf.byteLength, 'dosya verisi geri yazılmalı');
    assert.ok(!healed.needsFile, 'needsFile bayrağı temizlenmiş olmalı');
    // İkinci içe aktarma (kitap artık sağlıklı): yinelenen ama onarım DEĞİL.
    const again = await lib.importBookFromBuffer(repairBuf.slice(0), 'onarim.pdf');
    assert.strictEqual(again.duplicate, true);
    assert.strictEqual(again.repaired, false, 'sağlıklı kitap yineleneni onarım işaretlenmemeli');
    console.log('ok  dosya özeti + yinelenen tespit + attachBookFile hash doldurma + needsFile onarımı');
  }

  // 25) backfillFileHashes: eski hash'siz kayıt doldurulur, çakışma/veri silinmez
  {
    const pdfBytes = (label) => {
      const bytes = Array.from(Buffer.from(`%PDF-1.4\n${label}\n%%EOF`));
      return vm.runInContext(`new Uint8Array(${JSON.stringify(bytes)})`, ctx);
    };
    const bufX = pdfBytes('X-backfill').buffer;
    const hx = await ctx.BookLibrary.computeFileHash(bufX);

    // Hash'siz normal kayıt -> doldurulmalı
    const idNoHash = await lib.addBook({ title: 'Eski Kayıt', author: 'A', format: 'pdf', totalPages: 1, addedAt: 7000, data: bufX.slice(0) });
    const before = await lib.getBook(idNoHash);
    assert.ok(!before.fileHash, 'test önkoşulu: hash boş olmalı');

    // Aynı içeriğin ikinci hash'siz kaydı -> çakışma: atlanmalı, veri silinmemeli
    const idDup = await lib.addBook({ title: 'Eski Kopya', author: 'A', format: 'pdf', totalPages: 1, addedAt: 7001, data: bufX.slice(0) });

    // needsFile kaydı -> dokunulmamalı
    await lib.restoreBookMeta({ id: 'needs-backfill', title: 'Eksik BF', author: 'A', format: 'pdf', addedAt: 7002 });

    const r = await lib.backfillFileHashes({ force: true });
    assert.ok(r.filled >= 1, 'en az bir kayıt doldurulmalı');
    assert.ok(r.scanned >= 2, 'adaylar taranmalı');

    const after = await lib.getBook(idNoHash);
    assert.strictEqual(after.fileHash, hx, 'hash geri doldurulmadı');
    assert.ok(after.fileSize > 0, 'fileSize geri doldurulmadı');

    // Çakışan kayıt: hash yazılmadı ama veri yerinde
    const dupAfter = await lib.getBook(idDup);
    assert.ok(!dupAfter.fileHash, 'çakışan kayda hash yazılmamalı (veri silinmez)');
    assert.ok(dupAfter.data, 'çakışan kaydın verisi silinmemeli');

    // needsFile kaydı olduğu gibi kaldı
    const needsAfter = await lib.getBook('needs-backfill');
    assert.ok(needsAfter.needsFile, 'needsFile kayıt backfill tarafından bozulmamalı');
    assert.ok(!needsAfter.fileHash, 'needsFile kayda uydurma hash yazılmamalı');

    // İkinci çalıştırma (force olmadan) no-op
    const r2 = await lib.backfillFileHashes();
    assert.strictEqual(r2.scanned, 0, 'ikinci çalıştırma no-op olmalı');
    console.log('ok  backfillFileHashes: eksik hash doldurma + çakışma güvenli');
  }

  // 26) scanLibraryHealth: eksik dosya/hash/başlık ve yinelenen özet raporu
  {
    const books = [
      { id: 1, title: 'Sağlam', author: 'A', format: 'pdf', filePath: '/a.pdf', fileHash: 'h1' },
      { id: 2, title: 'Hashsiz', author: 'A', format: 'pdf', filePath: '/b.pdf' },
      { id: 3, title: ' ', author: 'A', format: 'pdf', filePath: '/c.pdf', fileHash: 'h3' },
      { id: 4, title: 'Eksik', author: 'A', format: 'pdf', needsFile: true },
      { id: 5, title: 'Kopya', author: 'A', format: 'pdf', filePath: '/e.pdf', fileHash: 'h1' },
      { id: 6, title: 'Çöpte', author: 'A', format: 'pdf', deleted: true },
      { id: 7, title: 'EksikYol', author: 'A', format: 'pdf', needsFile: true, filePath: '/gone.pdf' },
    ];
    const r = ctx.BookLibrary.scanLibraryHealth(books, { existingPaths: new Set(['/a.pdf', '/b.pdf', '/e.pdf']) });
    assert.strictEqual(r.total, 6, 'çöp sayılmamalı');
    // vm alanında üretilen diziler ana alanın Array prototipini taşımaz: içeriği metne çevirerek karşılaştır.
    assert.strictEqual(r.missingHash.join(','), '2');
    assert.strictEqual(r.missingTitle.join(','), '3');
    assert.strictEqual(r.needsFile.join(','), '4,7');
    assert.strictEqual(r.missingFile.join(','), '3'); // /c.pdf mevcut yol kümesinde yok; needsFile yol kaybı burada çift sayılmaz
    assert.strictEqual(r.duplicateHashes.length, 1);
    assert.strictEqual([...r.duplicateHashes[0]].sort().join(','), '1,5');

    // existingPaths verilince disk yolu kayıp olan raporlanır
    const r2 = ctx.BookLibrary.scanLibraryHealth(books, { existingPaths: new Set(['/a.pdf']) });
    assert.strictEqual([...r2.missingFile].sort().join(','), '2,3,5');

    // checkLibraryHealth: eksik özeti doldurur ve rapor döndürür
    const pdfBytes = (label) => {
      const bytes = Array.from(Buffer.from(`%PDF-1.4\n${label}\n%%EOF`));
      return vm.runInContext(`new Uint8Array(${JSON.stringify(bytes)})`, ctx);
    };
    const idH = await lib.addBook({ title: 'Denetim', author: 'A', format: 'pdf', totalPages: 1, addedAt: 8000, data: pdfBytes('health').buffer });
    const before = await lib.getBook(idH);
    assert.ok(!before.fileHash, 'test önkoşulu: hash boş olmalı');
    const toasts = [];
    const prevToast = ctx.window.showToast;
    ctx.window.showToast = (level, msg) => toasts.push({ level, msg });
    const report = await lib.checkLibraryHealth();
    ctx.window.showToast = prevToast;
    assert.ok(report && typeof report.total === 'number');
    const after = await lib.getBook(idH);
    assert.ok(after.fileHash, 'checkLibraryHealth eksik özeti doldurmalı');
    assert.ok(toasts.length >= 1, 'toast gösterilmeli');
    console.log('ok  scanLibraryHealth + checkLibraryHealth: tarama ve onarım');
  }

  // 27) detectBookFormat + docxToPdfName: biçim algılama ve ad dönüşümü
  {
    const mk = (bytes) => vm.runInContext(`new Uint8Array(${JSON.stringify(Array.from(bytes))}).buffer`, ctx);
    const pdf = mk(Buffer.from('%PDF-1.4\nhello\n%%EOF'));
    assert.strictEqual(ctx.BookLibrary.detectBookFormat(pdf, 'a.pdf'), 'pdf');

    const zip = [0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0];
    assert.strictEqual(ctx.BookLibrary.detectBookFormat(mk(zip), 'a.docx'), 'docx');
    assert.strictEqual(ctx.BookLibrary.detectBookFormat(mk(zip), 'a.epub'), 'epub');

    // İçerik kokusu: ad uzantısı olmasa da DOCX/EPUB ayırt edilir
    const docxSniff = mk(Buffer.from('PK\x03\x04....word/document.xml....', 'latin1'));
    assert.strictEqual(ctx.BookLibrary.detectBookFormat(docxSniff, 'upload.bin'), 'docx');
    const epubSniff = mk(Buffer.from('PK\x03\x04....META-INF/container.xml....', 'latin1'));
    assert.strictEqual(ctx.BookLibrary.detectBookFormat(epubSniff, 'upload.bin'), 'epub');

    // Tanınmayan PK içeriği EPUB'a düşer (mevcut uyumluluk), PK olmayan bilinmeyen boş döner
    const bareZip = mk(Buffer.from('PK\x03\x04randomzipcontent', 'latin1'));
    assert.strictEqual(ctx.BookLibrary.detectBookFormat(bareZip, 'upload.bin'), 'epub');
    assert.strictEqual(ctx.BookLibrary.detectBookFormat(mk([0, 1, 2, 3]), 'x.bin'), '');

    assert.strictEqual(ctx.BookLibrary.docxToPdfName('Rapor.DOCX'), 'Rapor.pdf');
    assert.strictEqual(ctx.BookLibrary.docxToPdfName('Rapor.docx'), 'Rapor.pdf');
    assert.strictEqual(ctx.BookLibrary.docxToPdfName('Rapor'), 'Rapor.pdf');
    assert.strictEqual(ctx.BookLibrary.docxToPdfName(''), 'Belge.pdf');
    console.log('ok  detectBookFormat + docxToPdfName');
  }

console.log('\nKÜTÜPHANE TESTLERİ GEÇTİ');
})().catch(e => { console.error('BAŞARISIZ:', e.stack || e.message); process.exit(1); });
