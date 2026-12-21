// SharedOpds: XML parser, Atom feed ayrıştırma, SSRF koruması, katalog listesi + kablo testleri
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const O = require('../src/shared/opds.js');

const MAIN = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
const PRELOAD = fs.readFileSync(path.join(__dirname, '..', 'src/preload/preload.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const LIB = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/library.js'), 'utf8');
const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/library-template.js'), 'utf8');
const BROWSER = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/opds-browser.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/style.css'), 'utf8');
const I18N = fs.readFileSync(path.join(__dirname, '..', 'src/shared/i18n.js'), 'utf8');

const SAMPLE_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog">
  <title>Test Catalog</title>
  <subtitle>Alt başlık</subtitle>
  <updated>2026-01-01T00:00:00Z</updated>
  <link rel="self" href="/catalog.xml" type="application/atom+xml;profile=opds-catalog"/>
  <entry>
    <title>Alt Katalog</title>
    <id>urn:uuid:1</id>
    <updated>2026-01-01T00:00:00Z</updated>
    <link rel="subsection" href="/sub/catalog.xml" type="application/atom+xml;type=feed"/>
  </entry>
  <entry>
    <title>Örnek EPUB &amp; Kitap</title>
    <id>urn:uuid:2</id>
    <author><name>Yazar A</name></author>
    <author><name>Yazar B</name></author>
    <summary><![CDATA[Özet <b>metin</b>]]></summary>
    <category term="Roman" label="Roman"/>
    <link rel="http://opds-spec.org/acquisition" href="/books/sample.epub" type="application/epub+zip" length="12345"/>
    <link rel="http://opds-spec.org/image" href="/covers/sample.jpg" type="image/jpeg"/>
  </entry>
  <entry>
    <title>Örnek PDF</title>
    <id>urn:uuid:3</id>
    <link rel="http://opds-spec.org/acquisition/open-access" href="https://cdn.example.com/doc.pdf" type="application/pdf"/>
  </entry>
</feed>`;

test('opds: parseXml — deklarasyon, namespace, CDATA, entity, self-closing', () => {
    const root = O.parseXml(SAMPLE_FEED);
    assert.ok(root, 'kök eleman dönmeli');
    assert.strictEqual(O.localName(root.tag), 'feed');
    const entries = O.children(root, 'entry');
    assert.strictEqual(entries.length, 3);
    // entity çözülür
    const t2 = O.childText(entries[1], 'title');
    assert.strictEqual(t2, 'Örnek EPUB & Kitap');
    // CDATA düz metin olarak gelir
    const summary = O.childText(entries[1], 'summary');
    assert.strictEqual(summary, 'Özet <b>metin</b>');
    // self-closing link elemanları children'da
    const links = O.children(entries[1], 'link');
    assert.strictEqual(links.length, 2);
    assert.strictEqual(links[0].attrs.rel, 'http://opds-spec.org/acquisition');
    assert.strictEqual(links[0].attrs.length, '12345');
    // geçersiz XML null
    assert.strictEqual(O.parseXml(''), null);
    assert.strictEqual(O.parseXml('metin <feed>'), null);
});

test('opds: sayısal entityler ve tırnaksız öznitelik değeri', () => {
    assert.strictEqual(O.decodeEntities('&#72;&#x69; &apos;ok&apos;'), "Hi 'ok'");
    assert.strictEqual(O.decodeEntities('&bilinmeyen;'), '&bilinmeyen;');
    const el = O.parseXml('<a href="/kitap.pdf" rel=next><b>x</b></a>');
    assert.strictEqual(el.attrs.href, '/kitap.pdf');
    assert.strictEqual(el.attrs.rel, 'next');
});

test('opds: parseFeed — başlık, linkler, entry alanları, göreli URL çözümleme', () => {
    const feed = O.parseFeed(SAMPLE_FEED, 'https://catalog.example.com/opds/');
    assert.strictEqual(feed.title, 'Test Catalog');
    assert.strictEqual(feed.subtitle, 'Alt başlık');
    assert.strictEqual(feed.entries.length, 3);
    // göreli href mutlak URL olur
    assert.strictEqual(feed.entries[0].links[0].href, 'https://catalog.example.com/sub/catalog.xml');
    // yazarlar + kategoriler
    assert.deepStrictEqual(feed.entries[1].authors, ['Yazar A', 'Yazar B']);
    assert.deepStrictEqual(feed.entries[1].categories, ['Roman']);
    // feed değilse hata fırlatır
    assert.throws(() => O.parseFeed('<html></html>', 'https://x.example.com'), /feed/);
});

test('opds: entryKind / acquisitionLink / feedLink / formatFromLink', () => {
    const feed = O.parseFeed(SAMPLE_FEED, 'https://catalog.example.com/');
    const [nav, epub, pdf] = feed.entries;
    assert.strictEqual(O.entryKind(nav), 'feed');
    assert.strictEqual(O.entryKind(epub), 'book');
    assert.strictEqual(O.entryKind(pdf), 'book');
    assert.strictEqual(O.feedLink(nav).href, 'https://catalog.example.com/sub/catalog.xml');
    assert.ok(O.acquisitionLink(epub).href.endsWith('/books/sample.epub'));
    assert.strictEqual(O.formatFromLink(O.acquisitionLink(epub)), 'epub');
    assert.strictEqual(O.formatFromLink(O.acquisitionLink(pdf)), 'pdf');
    // uzantıdan da tahmin
    assert.strictEqual(O.formatFromLink({ type: '', href: 'https://x.com/a.epub?x=1' }), 'epub');
    assert.strictEqual(O.formatFromLink({ type: '', href: 'https://x.com/a' }), null);
    // other tipi
    assert.strictEqual(O.entryKind({ links: [{ rel: 'related', href: 'https://x.com', type: 'text/html' }] }), 'other');
});

test('opds: parseXml değersiz özniteliği boş dize sayar; bozuk tabanda resolveUrl ham değeri döner', () => {
    const el = O.parseXml('<a x="1" y><b>metin</b></a>');
    assert.strictEqual(el.attrs.x, '1');
    assert.strictEqual(el.attrs.y, '');
    assert.strictEqual(el.children[0].text, 'metin');
    assert.strictEqual(O.resolveUrl('bozuk basis', '/goreceli'), '/goreceli');
    assert.strictEqual(O.resolveUrl('https://ornek.com/a/b/', 'c.epub'), 'https://ornek.com/a/b/c.epub');
});

test('opds: fileNameFromUrl', () => {
    assert.strictEqual(O.fileNameFromUrl('https://x.com/books/my-book.epub?dl=1'), 'my-book.epub');
    assert.strictEqual(O.fileNameFromUrl('https://x.com/books/doc.pdf'), 'doc.pdf');
    assert.strictEqual(O.fileNameFromUrl('https://x.com/download?id=5', 'kitap'), 'kitap-download');
    assert.strictEqual(O.fileNameFromUrl('', 'kitap'), 'kitap');
    // Biçim/tür ipucu uzantısız adları tamamlar
    assert.strictEqual(O.fileNameFromUrl('https://x.com/download?id=5', 'kitap', { format: 'pdf' }), 'download.pdf');
    assert.strictEqual(O.fileNameFromUrl('https://x.com/download?id=5', 'kitap', { contentType: 'application/epub+zip' }), 'download.epub');
    // Content-Disposition öncelikli ve güvenli
    assert.strictEqual(O.fileNameFromUrl('https://x.com/download?id=5', 'kitap', { contentDisposition: 'attachment; filename="Rapor.PDF"' }), 'Rapor.PDF');
    assert.strictEqual(O.fileNameFromUrl('https://x.com/download?id=5', 'kitap', { contentDisposition: "attachment; filename*=UTF-8''T%C3%BCrk%C3%A7e.epub" }), 'Türkçe.epub');
    assert.strictEqual(O.fileNameFromUrl('https://x.com/download?id=5', 'kitap', { contentDisposition: 'attachment; filename="../../etc/passwd.pdf"' }), 'passwd.pdf');
    // CD'de uzantı yoksa tür ipucuyla tamamlanır
    assert.strictEqual(O.fileNameFromUrl('https://x.com/download?id=5', 'kitap', { contentDisposition: 'attachment; filename="belge"', contentType: 'application/pdf' }), 'belge.pdf');
    // Bilinen biçim (bayt imzası) uzantıyla çelişiyorsa düzeltilir
    assert.strictEqual(O.fileNameFromUrl('https://x.com/a.epub', 'kitap', { contentDisposition: 'attachment; filename="yanlis.epub"', format: 'pdf' }), 'yanlis.pdf');
});

test('opds: nextAction — feed için browse, kitap için download, desteklenmeyen için unsupported/none', () => {
    const feed = O.parseFeed(SAMPLE_FEED, 'https://catalog.example.com/');
    const [nav, epub, pdf] = feed.entries;
    // alt katalog: browse + mutlak URL + başlık
    assert.deepStrictEqual(O.nextAction(nav), {
        action: 'browse',
        url: 'https://catalog.example.com/sub/catalog.xml',
        title: nav.title || ''
    });
    // epub acquisition: download + format + dosya adı URL'den
    const a1 = O.nextAction(epub);
    assert.strictEqual(a1.action, 'download');
    assert.strictEqual(a1.format, 'epub');
    assert.strictEqual(a1.fileName, 'sample.epub');
    assert.ok(a1.url.endsWith('/books/sample.epub'));
    // pdf acquisition
    const a2 = O.nextAction(pdf);
    assert.strictEqual(a2.action, 'download');
    assert.strictEqual(a2.format, 'pdf');
    // acquisition link'i olmayan kitap -> none
    assert.strictEqual(O.nextAction({ title: 'X', links: [{ rel: 'related', href: 'https://x.com', type: 'text/html' }] }).action, 'none');
    // desteklenmeyen format -> unsupported (url korunur)
    const weird = O.nextAction({ title: 'X', links: [{ rel: 'http://opds-spec.org/acquisition', href: 'https://x.com/f.mobi', type: 'application/x-mobipocket' }] });
    assert.strictEqual(weird.action, 'unsupported');
    assert.strictEqual(weird.url, 'https://x.com/f.mobi');
    // uzantıdan format tahmini: mime tipi boş ama .pdf uzantılı
    const extOnly = O.nextAction({ title: 'Belge', links: [{ rel: 'http://opds-spec.org/acquisition/open-access', href: 'https://x.com/dl/book.pdf?token=abc', type: '' }] });
    assert.strictEqual(extOnly.action, 'download');
    assert.strictEqual(extOnly.format, 'pdf');
    assert.strictEqual(extOnly.fileName, 'book.pdf');
    // başlık boşsa ama URL segmenti + biçim biliniyorsa anlamlı ad+uzantı üretilir
    const noName = O.nextAction({ title: '', links: [{ rel: 'http://opds-spec.org/acquisition', href: 'https://x.com/get?id=9', type: 'application/epub+zip' }] });
    assert.strictEqual(noName.action, 'download');
    assert.match(noName.fileName, /\.epub$/i);
    // tamamen adsız URL + boş başlık -> güvenli fallback
    const noName2 = O.nextAction({ title: '', links: [{ rel: 'http://opds-spec.org/acquisition', href: 'https://x.com/', type: 'application/epub+zip' }] });
    assert.strictEqual(noName2.fileName, 'kitap.epub');
    // feed entry'de atom link'i yoksa (örn. yalnızca html link) none
    assert.strictEqual(O.nextAction({ title: 'Boş', links: [{ rel: 'self', href: 'https://x.com/page', type: 'text/html' }] }).action, 'none');
});

test('opds: normalizeIPv4 tuhaf yazımları yakalar', () => {
    assert.strictEqual(O.normalizeIPv4('127.0.0.1'), '127.0.0.1');
    assert.strictEqual(O.normalizeIPv4('2130706433'), '127.0.0.1');
    assert.strictEqual(O.normalizeIPv4('0x7f000001'), '127.0.0.1');
    assert.strictEqual(O.normalizeIPv4('0177.0.0.1'), '127.0.0.1');
    assert.strictEqual(O.normalizeIPv4('127.1'), '127.0.0.1');
    assert.strictEqual(O.normalizeIPv4('10.0.0.5'), '10.0.0.5');
    assert.strictEqual(O.normalizeIPv4('example.com'), null);
    assert.strictEqual(O.normalizeIPv4('1.2.3.4.5'), null);
    assert.strictEqual(O.normalizeIPv4('1a'), null, 'rakam olmayan parça reddedilmeli');
    assert.strictEqual(O.normalizeIPv4('127.1a'), null);
});

test('opds: isBlockedHost — SSRF adresleri engellenir', () => {
    for (const h of ['localhost', 'x.localhost', 'foo.local', 'a.internal', '127.0.0.1', '127.1', '2130706433',
        '0x7f000001', '0.0.0.0', '10.1.2.3', '192.168.0.1', '172.16.5.5', '172.31.255.255', '169.254.169.254',
        '100.64.0.1', '224.0.0.1', '[::1]', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
        assert.ok(O.isBlockedHost(h), `engellenmeli: ${h}`);
    }
    // Çözülemeyen IPv4-mapped adres de kapalıdır; genel eşleniği açıktır
    assert.ok(O.isBlockedHost('::ffff:1.2.3.4.5'), 'çözülemeyen mapped adres engellenmeli');
    assert.ok(!O.isBlockedHost('::ffff:8.8.8.8'), 'genel mapped adres engellenmemeli');
    // 172.32.x engellenmez (özel aralık dışı)
    assert.ok(!O.isBlockedHost('172.32.0.1'));
    assert.ok(!O.isBlockedHost('8.8.8.8'));
    assert.ok(!O.isBlockedHost('catalog.example.com'));
});

test('opds: validateFetchUrl — protokol, kimlik bilgisi ve host doğrulama', () => {
    assert.ok(O.validateFetchUrl('https://catalog.example.com/opds').ok);
    assert.ok(O.validateFetchUrl('http://public.example.org/feed.xml').ok);
    // protokol dışı reddedilir
    assert.ok(!O.validateFetchUrl('ftp://x.com').ok);
    assert.ok(!O.validateFetchUrl('file:///etc/passwd').ok);
    assert.ok(!O.validateFetchUrl('app://bundle/x').ok);
    // kimlik bilgisi reddedilir
    assert.ok(!O.validateFetchUrl('https://user:pass@example.com').ok);
    // yerel adresler reddedilir
    assert.ok(!O.validateFetchUrl('http://127.0.0.1/opds').ok);
    assert.ok(!O.validateFetchUrl('http://169.254.169.254/latest/meta-data').ok);
    assert.ok(!O.validateFetchUrl('https://[::1]/').ok);
    // geçersiz
    assert.ok(!O.validateFetchUrl('').ok);
    assert.ok(!O.validateFetchUrl('not a url').ok);
});

test('opds: katalog listesi — parse/add/remove, dedupe ve üst sınır', () => {
    assert.deepStrictEqual(O.parseCatalogs('bozuk'), []);
    assert.deepStrictEqual(O.parseCatalogs('{"x":1}'), []);
    const r1 = O.addCatalog([], 'Katalog', 'https://a.example.com/opds');
    assert.ok(r1.added);
    assert.strictEqual(r1.list[0].name, 'Katalog');
    // aynı URL tekrar eklenmez
    const r2 = O.addCatalog(r1.list, 'Başka', 'https://a.example.com/opds');
    assert.ok(!r2.added);
    // geçersiz URL eklenmez
    const r3 = O.addCatalog(r1.list, 'x', 'http://127.0.0.1/feed');
    assert.ok(!r3.added);
    // ad verilmezse hostname kullanılır
    const r4 = O.addCatalog([], '', 'https://b.example.com/cat.xml');
    assert.strictEqual(r4.catalog.name, 'b.example.com');
    // parseCatalogs dedupe + engelli URL temizliği
    const raw = JSON.stringify([
        { name: 'A', url: 'https://a.example.com/opds' },
        { name: 'A2', url: 'https://a.example.com/opds' },
        { name: 'bad', url: 'http://192.168.1.1/x' },
        { name: 'B', url: 'https://b.example.com/' },
    ]);
    const list = O.parseCatalogs(raw);
    assert.strictEqual(list.length, 2);
    // remove
    const after = O.removeCatalog(list, 'https://a.example.com/opds');
    assert.strictEqual(after.length, 1);
    // üst sınır
    let big = [];
    for (let i = 0; i < O.MAX_CATALOGS + 10; i++) big = O.addCatalog(big, `c${i}`, `https://c${i}.example.com/`).list;
    assert.strictEqual(big.length, O.MAX_CATALOGS);
});

test('opds: katalog kullanıcı adı temizlenir, parola asla saklanmaz', () => {
    const withUser = O.addCatalog([], 'Korumalı', 'https://korumali.example.com/opds', 'kullanici');
    assert.ok(withUser.added);
    assert.strictEqual(withUser.catalog.username, 'kullanici');
    // Boşluk/iki nokta/kontrol karakterleri temizlenir; boş kalırsa alan düşer.
    const dirty = O.sanitizeCatalog({ name: 'x', url: 'https://x.example.com/', username: 'a b:c\nd' });
    assert.strictEqual(dirty.username, 'abcd');
    assert.ok(!('username' in O.sanitizeCatalog({ name: 'x', url: 'https://x.example.com/', username: '  ' })));
    // Kayıtlı JSON'da parola alanı bile olsa sanitize düşürür; kullanıcı adı korunur.
    const raw = JSON.stringify([{ name: 'K', url: 'https://k.example.com/opds', username: 'kadi', password: 'gizli' }]);
    const parsed = O.parseCatalogs(raw);
    assert.strictEqual(parsed[0].username, 'kadi');
    assert.ok(!('password' in parsed[0]), 'parola katalog kaydına girmemeli');
    assert.ok(!JSON.stringify(parsed).includes('gizli'));
});

test("opds: kablo — IPC handler, preload, CSP, UI ve i18n tanımlı", () => {
    // main: opds-fetch handler + SSRF doğrulaması + boyut sınırı + timeout
    assert.ok(MAIN.includes("ipcMain.handle('opds-fetch'"), 'opds-fetch IPC yok');
    assert.ok(MAIN.includes('SharedOpds.validateFetchUrl'), 'SSRF doğrulaması yok');
    assert.ok(MAIN.includes('SharedOpds.MAX_BOOK_BYTES'), 'boyut sınırı yok');
    assert.ok(MAIN.includes('AbortController'), 'timeout yok');
    assert.ok(MAIN.includes("require('../shared/opds.js')"), 'shared/opds require yok');
    // preload: opdsFetch + base64->ArrayBuffer dönüşümü
    assert.ok(PRELOAD.includes("opdsFetch:"), 'preload opdsFetch yok');
    assert.ok(PRELOAD.includes("ipcRenderer.invoke('opds-fetch'"), 'preload IPC çağrısı yok');
    assert.ok(PRELOAD.includes('buffer: base64ToArrayBuffer(result.data)'), 'binary dönüşüm yok');
    // CSP: connect-src dış ağ içermemeli (ağ main süreçte)
    assert.ok(HTML.includes("connect-src 'self' app: data: blob:"), 'CSP connect-src değişmiş!');
    assert.ok(HTML.includes("script-src 'self' app: 'wasm-unsafe-eval'"), 'CSP script-src değişmiş!');
    // renderer kablosu
    assert.ok(HTML.includes('../shared/opds.js'), 'shared/opds script etiketi yok');
    assert.ok(HTML.includes('opds-browser.js'), 'opds-browser script etiketi yok');
    assert.ok(TEMPLATE.includes('id="opds-open-btn"'), 'kitaplık OPDS butonu yok');
    assert.ok(BROWSER.includes("window.OpdsBrowser"), 'OpdsBrowser export yok');
    // Katalog ekle -> feed -> indir -> kitaplığa ekle akışı artık gerçek modül +
    // sahte opdsFetch ile koşturuluyor (test/opds-flow.test.js); kaynak-metin iddiaları kaldırıldı.
    const flow = fs.readFileSync(path.join(__dirname, 'opds-flow.test.js'), 'utf8');
    assert.ok(flow.includes('opdsFetch') && flow.includes('loadBookFromBuffer') && flow.includes('opds-catalog-name'), 'OPDS akış davranış testi yok');
    assert.ok(STYLE.includes('.opds-modal'), 'modal CSS yok');
    assert.ok(STYLE.includes('.opds-entry-book'), 'entry CSS yok');
    // i18n anahtarları her iki dilde
    for (const key of ['opds.button', 'opds.title', 'opds.add', 'opds.download', 'opds.added', 'opds.invalidUrl', 'opds.loading']) {
        const n = I18N.split(`'${key}'`).length - 1;
        assert.strictEqual(n, 2, `i18n anahtarı her iki dilde olmalı: ${key}`);
    }
});
