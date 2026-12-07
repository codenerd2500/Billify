const { OcrError } = require('./errors');

/**
 * OCR.space provider stub (future implementation).
 *
 * TODO:
 * 1. Read process.env.OCRSPACE_API_KEY (throw OcrError 500 if missing).
 * 2. POST multipart/form-data to https://api.ocr.space/parse/image with:
 *    - apikey header
 *    - language: 'eng'
 *    - isTable: true, OCREngine: 2
 * 3. Parse ParsedText lines into { vendor, date, currency: 'INR', items, subtotal, tax, total, handwritten, confidence, warnings }.
 * 4. Return the standard result shape (normalized by lib/ocr/validate.js).
 */
async function extractBill(_images) {
    throw new OcrError(
        'OCR.space provider is not implemented yet. Set OCR_PROVIDER=gemini or mock.',
        501,
        'PROVIDER_NOT_IMPLEMENTED'
    );
}

module.exports = { extractBill };
