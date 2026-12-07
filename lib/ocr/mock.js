/**
 * Mock OCR provider returning a realistic Indian retail/laundry bill fixture
 * for local development and automated testing without a Gemini API key.
 */
async function extractBill(_images) {
    return {
        vendor: 'Shree Ganesh Supermart',
        date: '2026-12-07',
        currency: 'INR',
        items: [
            { name: 'Tata Salt 1kg', qty: 2, unitPrice: 28, lineTotal: 56, confidence: 0.96 },
            { name: 'Amul Taaza Milk 500ml', qty: 4, unitPrice: 27, lineTotal: 108, confidence: 0.94 },
            { name: 'Fortune Sunflower Oil 1L', qty: 1, unitPrice: 145, lineTotal: 145, confidence: 0.91 }
        ],
        subtotal: 309,
        tax: 15.45,
        total: 324.45,
        handwritten: false,
        confidence: 0.94,
        warnings: []
    };
}

module.exports = { extractBill };
