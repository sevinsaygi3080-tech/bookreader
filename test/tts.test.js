const assert = require('assert');
const { sanitizeText, speechChunks, pickVoice, normalizeRate, shouldContinue, firstPhrase } = require('../src/shared/tts.js');

assert.strictEqual(sanitizeText('  a\nb\tc  '), 'a b c');
assert.strictEqual(sanitizeText('x'.repeat(50), 10), 'x'.repeat(10));
assert.strictEqual(sanitizeText(''), '');

const chunks = speechChunks('Birinci cümle. İkinci cümle! Üçüncü cümle?', 20);
assert.ok(chunks.length >= 2, `parça sayısı az: ${JSON.stringify(chunks)}`);
assert.ok(
    chunks.every((part) => part.length <= 20),
    'parça sınırı aşıldı'
);
assert.ok(chunks.join(' ').includes('Birinci cümle'));
assert.deepStrictEqual(speechChunks('   '), []);

const longWord = speechChunks('a'.repeat(45), 20);
assert.deepStrictEqual(longWord, ['a'.repeat(20), 'a'.repeat(20), 'a'.repeat(5)]);

const voices = [
    { name: 'English', lang: 'en-US', default: true },
    { name: 'Turkish', lang: 'tr-TR', default: false },
];
assert.strictEqual(pickVoice(voices, 'tr-TR').name, 'Turkish');
assert.strictEqual(pickVoice(voices, 'de-DE').name, 'Turkish');
assert.strictEqual(pickVoice([voices[0]], 'tr-TR').name, 'English');
assert.strictEqual(pickVoice([], 'tr-TR'), null);
// Dil eşleşmesi ve varsayılan yoksa listedeki ilk ses seçilir
assert.strictEqual(pickVoice([{ name: 'Deutsch', lang: 'de-DE', default: false }], 'tr-TR').name, 'Deutsch');

assert.strictEqual(normalizeRate('1.5'), 1.5);
assert.strictEqual(normalizeRate('2'), 1);
assert.strictEqual(normalizeRate('bilinmeyen'), 1);
assert.strictEqual(normalizeRate('0.75'), 0.75);

assert.strictEqual(shouldContinue({ continuous: true, format: 'pdf', page: 1, totalPages: 3 }), true);
assert.strictEqual(shouldContinue({ continuous: true, format: 'pdf', page: 3, totalPages: 3 }), false);
assert.strictEqual(shouldContinue({ continuous: false, format: 'pdf', page: 1, totalPages: 3 }), false);
assert.strictEqual(shouldContinue({ continuous: true, format: 'epub', page: 1, totalPages: 3 }), false);

assert.strictEqual(firstPhrase('bir iki üç dört beş altı yedi sekiz dokuz on', 4), 'bir iki üç dört');
assert.strictEqual(firstPhrase('  kısa metin  ', 8), 'kısa metin');

console.log('ok  sesli okuma metin, ses, hız ve sürekli okuma yardımcıları');
