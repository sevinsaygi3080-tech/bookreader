const assert = require('assert');
const { sanitizeText, speechChunks, pickVoice } = require('../src/shared/tts.js');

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

console.log('ok  sesli okuma metin ve ses yardımcıları');
