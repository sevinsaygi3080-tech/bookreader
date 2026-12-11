const assert = require('assert');
const { move, isNavKey } = require('../src/shared/library-nav.js');

// Yatay hareket
assert.equal(move(0, 'ArrowRight', 10, 4), 1, 'sağ bir ileri');
assert.equal(move(5, 'ArrowLeft', 10, 4), 4, 'sol bir geri');
assert.equal(move(0, 'ArrowLeft', 10, 4), 0, 'sol sınırda yerinde kalır');
assert.equal(move(9, 'ArrowRight', 10, 4), 9, 'sağ sınırda yerinde kalır');

// Dikey hareket sütun adımıyla
assert.equal(move(0, 'ArrowDown', 10, 4), 4, 'aşağı ilk karta');
assert.equal(move(4, 'ArrowUp', 10, 4), 0, 'yukarı ilk karta');
assert.equal(move(8, 'ArrowDown', 10, 4), 9, 'aşağı son satırda son karta kırpılır');
assert.equal(move(1, 'ArrowUp', 10, 4), 0, 'yukarı ilk satırda ilk karta kırpılır');

// Home / End
assert.equal(move(5, 'Home', 10, 4), 0, 'Home ilk karta');
assert.equal(move(5, 'End', 10, 4), 9, 'End son karta');

// Geçersiz girdilerde güvenli
assert.equal(move(0, 'ArrowRight', 0, 4), -1, 'boş listede -1');
assert.equal(move(0, 'ArrowRight', -3, 4), -1, 'negatif sayıda -1');
assert.equal(move(3, 'x', 10, 4), 3, 'bilinmeyen tuş yerinde kalır');
assert.equal(move(3, 'ArrowDown', 10, 0), 4, 'sütun 0 ise 1 sayılır');
assert.equal(move(3, 'ArrowDown', 10, NaN), 4, 'sütun NaN ise 1 sayılır');
assert.equal(move(NaN, 'ArrowRight', 10, 4), 1, 'NaN indeks 0 sayılır');
assert.equal(move(99, 'ArrowLeft', 10, 4), 8, 'taşan indeks kırpılıp hareket eder');
assert.equal(move(0, 'ArrowRight', 1, 4), 0, 'tek kitapta yerinde kalır');

// Tuş kümesi
assert.ok(isNavKey('ArrowDown') && isNavKey('Home') && isNavKey('End'), 'gezinti tuşları tanınır');
assert.ok(!isNavKey('Enter') && !isNavKey(' ') && !isNavKey('a'), 'Enter/boşluk/harf gezinti değildir');

console.log('ok  kitaplık ızgara klavye gezinmesi indeks hesabı');
