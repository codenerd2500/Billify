(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BillifyMatcher = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Normalize an item name: lowercase, remove punctuation, collapse whitespace.
     * @param {string} name
     * @returns {string}
     */
    function normalizeItemName(name) {
        return String(name || '')
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /**
     * Compute Levenshtein edit distance between two strings.
     */
    function levenshteinDistance(a, b) {
        if (a === b) return 0;
        if (!a.length) return b.length;
        if (!b.length) return a.length;

        const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
        const curr = new Array(b.length + 1);

        for (let i = 1; i <= a.length; i++) {
            curr[0] = i;
            for (let j = 1; j <= b.length; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                curr[j] = Math.min(
                    curr[j - 1] + 1,
                    prev[j] + 1,
                    prev[j - 1] + cost
                );
            }
            for (let j = 0; j <= b.length; j++) {
                prev[j] = curr[j];
            }
        }
        return prev[b.length];
    }

    /**
     * Compute similarity in [0, 1] combining normalized Levenshtein and token overlap.
     */
    function similarityScore(rawA, rawB) {
        const a = normalizeItemName(rawA);
        const b = normalizeItemName(rawB);
        if (!a || !b) return 0;
        if (a === b) return 1;

        const maxLen = Math.max(a.length, b.length);
        const levSim = 1 - levenshteinDistance(a, b) / maxLen;

        const tokensA = new Set(a.split(' '));
        const tokensB = new Set(b.split(' '));
        let overlap = 0;
        tokensA.forEach((t) => {
            if (tokensB.has(t)) overlap++;
        });
        const unionSize = new Set([...tokensA, ...tokensB]).size;
        const jaccard = unionSize > 0 ? overlap / unionSize : 0;

        // Substring boost for cases like "Ironed Shirt" vs "Shirt"
        const containsBoost = (a.includes(b) || b.includes(a)) ? 0.15 : 0;

        return Math.min(1, Math.max(levSim, jaccard * 0.9 + levSim * 0.1) + containsBoost);
    }

    /**
     * Fuzzy-match a scanned item name against the local catalog.
     * @param {string} itemName
     * @param {Array<{ _id: string, name: string, price: number }>} catalog
     * @param {number} threshold
     */
    function matchCatalogItem(itemName, catalog, threshold = 0.55) {
        if (!Array.isArray(catalog) || catalog.length === 0) {
            return { matchedItem: null, score: 0, status: 'new' };
        }

        let bestItem = null;
        let bestScore = 0;

        for (const catItem of catalog) {
            if (!catItem || !catItem.name) continue;
            const score = similarityScore(itemName, catItem.name);
            if (score > bestScore) {
                bestScore = score;
                bestItem = catItem;
            }
        }

        const roundedScore = Math.round(bestScore * 100) / 100;
        if (bestItem && roundedScore >= threshold) {
            return { matchedItem: bestItem, score: roundedScore, status: 'matched' };
        }
        return { matchedItem: null, score: roundedScore, status: 'new' };
    }

    return {
        normalizeItemName,
        levenshteinDistance,
        similarityScore,
        matchCatalogItem
    };
}));
