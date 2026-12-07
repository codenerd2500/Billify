const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    normalizeItemName,
    similarityScore,
    matchCatalogItem
} = require('../matcher');

const SAMPLE_CATALOG = [
    { _id: '1', name: 'Ironed Shirt', price: 15 },
    { _id: '2', name: 'Tata Salt 1kg', price: 28 },
    { _id: '3', name: 'Amul Taaza Milk 500ml', price: 27 }
];

describe('Catalog Fuzzy Matcher', () => {
    it('normalizes case, punctuation, and extra spaces', () => {
        assert.equal(normalizeItemName('  Tata-Salt (1kg)! '), 'tata salt 1kg');
        assert.equal(normalizeItemName('IRONED   SHIRT'), 'ironed shirt');
    });

    it('matches exact and punctuation-varied catalog items', () => {
        const res = matchCatalogItem('tata salt - 1kg', SAMPLE_CATALOG);
        assert.equal(res.status, 'matched');
        assert.equal(res.matchedItem._id, '2');
        assert.equal(res.score, 1);
    });

    it('matches minor typos and reordered words', () => {
        const res = matchCatalogItem('Shirt Ironed', SAMPLE_CATALOG);
        assert.equal(res.status, 'matched');
        assert.equal(res.matchedItem._id, '1');
        assert.ok(res.score >= 0.55);

        const typo = matchCatalogItem('Amul Taza Milk 500ml', SAMPLE_CATALOG);
        assert.equal(typo.status, 'matched');
        assert.equal(typo.matchedItem._id, '3');
    });

    it('marks unrelated items as new', () => {
        const res = matchCatalogItem('Fresh Alphonso Mango 1kg', SAMPLE_CATALOG);
        assert.equal(res.status, 'new');
        assert.equal(res.matchedItem, null);
    });

    it('handles empty catalog gracefully', () => {
        const res = matchCatalogItem('Ironed Shirt', []);
        assert.equal(res.status, 'new');
        assert.equal(res.matchedItem, null);
        assert.equal(similarityScore('', 'Shirt'), 0);
    });
});
