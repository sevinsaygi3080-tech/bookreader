const assert = require('assert');
const test = require('node:test');
const { verifyRemoteRelease } = require('./verify-release-artifacts.js');

test('taslak release etiket sorgusunda yoksa listeden bulunur', async (t) => {
    const original = global.fetch;
    t.after(() => { global.fetch = original; });
    global.fetch = async (url) => (url.includes('/releases/tags/')
        ? { ok: false, status: 404 }
        : { ok: true, json: async () => [{ tag_name: 'v1.2.3', draft: true, assets: [] }] });
    // Bulunan taslakta varlık yok: hata "bulunamadı" değil "varlık eksik" olmalı.
    await assert.rejects(verifyRemoteRelease({ tag: 'v1.2.3', repo: 'o/r', token: 't', allowDraft: true, quiet: true }), /varlığı eksik/);
    await assert.rejects(verifyRemoteRelease({ tag: 'v1.2.3', repo: 'o/r', token: 't', quiet: true }), /bulunamadı/);
});
