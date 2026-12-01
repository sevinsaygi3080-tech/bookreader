const assert = require('assert');
const { findMatches } = require('../src/shared/search-matches.js');

const cases = findMatches('test first test second', 'test', 'test');
assert.equal(cases.length, 2);
assert.deepStrictEqual(cases.map(m => m.index), [0, 11]);
assert.equal(cases[0].text, 'test');

assert.equal(findMatches('bir iki bir', 'bir', 'bir').length, 2);
assert.equal(findMatches('abc', 'xyz', 'xyz').length, 0);
assert.equal(findMatches('x test y', 'test', 'test', { wholeWord: true }).length, 1);
assert.equal(findMatches('x testing y', 'test', 'test', { wholeWord: true }).length, 0);

const validated = findMatches('a a a', 'a', 'a', {
    validate: true,
    validateFn: (matchedText, query, page, idx) => ({ valid: idx !== 2 }),
});
assert.equal(validated.length, 2);

console.log('ok  PDF arama eşleşme modülü');
