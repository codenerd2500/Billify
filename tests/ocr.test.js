const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const {
    parseNumber,
    normalizeDate,
    normalizeAndValidate,
    hasCompleteImageStructure
} = require('../lib/ocr/validate');
const { getAdapter, extractBill } = require('../lib/ocr/adapter');
const { parseReceiptText } = require('../lib/ocr/textParser');
const { extractBill: extractGeminiBill } = require('../lib/ocr/gemini');
const { OcrError } = require('../lib/ocr/errors');
const { createOcrRouter } = require('../lib/routes/ocr');

const printedFixture = require('./fixtures/printed-bill.json');
const handwrittenFixture = require('./fixtures/handwritten-bill.json');
const mismatchedFixture = require('./fixtures/mismatched-totals.json');

// Minimal valid image headers for magic-byte checks
const VALID_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
);
const VALID_JPEG = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    0x49, 0x46, 0x00, 0x01, 0xff, 0xd9
]);

describe('OCR Validator & Normaliser', () => {
    it('rejects structurally truncated PNG uploads', () => {
        const truncatedPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
        assert.equal(hasCompleteImageStructure(truncatedPng, 'image/png'), false);
    });

    it('parses Indian currency formats and plain numbers', () => {
        assert.equal(parseNumber(50), 50);
        assert.equal(parseNumber('Rs. 50'), 50);
        assert.equal(parseNumber('₹1,00,000'), 100000);
        assert.equal(parseNumber('INR 1,234.56'), 1234.56);
        assert.equal(parseNumber('abc'), null);
        assert.equal(parseNumber(null), null);
    });

    it('normalises ISO and DD/MM/YYYY dates', () => {
        assert.equal(normalizeDate('2026-12-07'), '2026-12-07');
        assert.equal(normalizeDate('07/12/2026'), '2026-12-07');
        assert.equal(normalizeDate('7-1-26'), '2026-01-07');
        assert.equal(normalizeDate('32/13/2026'), null);
        assert.equal(normalizeDate('not-a-date'), null);
    });

    it('normalises a clean printed bill with no warnings', () => {
        const result = normalizeAndValidate(printedFixture);
        assert.equal(result.vendor, 'Metro Kirana & General Store');
        assert.equal(result.date, '2026-12-07');
        assert.equal(result.currency, 'INR');
        assert.equal(result.items.length, 2);
        assert.equal(result.items[0].unitPrice, 450);
        assert.equal(result.items[0].lineTotal, 900);
        assert.equal(result.subtotal, 1380);
        assert.equal(result.tax, 69);
        assert.equal(result.total, 1449);
        assert.equal(result.handwritten, false);
        assert.deepEqual(result.warnings, []);
    });

    it('flags handwritten and low-confidence bills while preserving Indian numbers', () => {
        const result = normalizeAndValidate(handwrittenFixture);
        assert.equal(result.handwritten, true);
        assert.equal(result.items[0].unitPrice, 50);
        assert.equal(result.items[1].unitPrice, 100000);
        assert.equal(result.total, 100500);
        assert.ok(result.warnings.some(w => w.includes('Some digits were faint.')));
        assert.ok(result.warnings.some(w => /handwritten/i.test(w)));
        assert.ok(result.warnings.some(w => /low overall scan confidence/i.test(w)));
    });

    it('adds warnings for mismatched line/subtotal/total without mutating numbers', () => {
        const result = normalizeAndValidate(mismatchedFixture);
        // Numbers remain untouched
        assert.equal(result.items[0].lineTotal, 900);
        assert.equal(result.subtotal, 950);
        assert.equal(result.total, 1200);
        // Three mismatch warnings: item 1 (2*400=800 vs 900), items sum (1000 vs 950), total (997.5 vs 1200)
        assert.ok(result.warnings.some(w => w.includes('Kaju Katli 500g')));
        assert.ok(result.warnings.some(w => w.includes('does not match subtotal')));
        assert.ok(result.warnings.some(w => w.includes('does not match bill total')));
    });

    it('warns when items array is empty or missing', () => {
        const result = normalizeAndValidate({ vendor: 'Blank', items: [] });
        assert.equal(result.items.length, 0);
        assert.ok(result.warnings.some(w => /no line items/i.test(w)));
    });
});

describe('OCR Adapter Selection', () => {
    it('defaults to gemini adapter and selects mock/tesseract/ocrspace/unknown properly', async () => {
        const prev = process.env.OCR_PROVIDER;
        delete process.env.OCR_PROVIDER;
        try {
            assert.equal(getAdapter().name, 'gemini');
            assert.equal(getAdapter('tesseract').name, 'tesseract');
        } finally {
            if (prev !== undefined) process.env.OCR_PROVIDER = prev;
        }

        const result = await extractBill([{ buffer: VALID_PNG, mimeType: 'image/png' }], { provider: 'mock' });
        assert.equal(result.currency, 'INR');
        assert.ok(result.items.length > 0);
        assert.equal(typeof result.total, 'number');
    });

    it('falls back to tesseract when gemini fails', async () => {
        const result = await extractBill([{ buffer: VALID_PNG, mimeType: 'image/png' }], {
            provider: 'gemini',
            primaryFn: async () => { throw new OcrError('Scanner is busy', 429, 'RATE_LIMITED'); },
            fallbackFn: async () => ({
                vendor: 'Fallback Store',
                date: '2026-12-07',
                currency: 'INR',
                items: [{ name: 'Soap', qty: 2, unitPrice: 30, lineTotal: 60, confidence: 0.7 }],
                subtotal: 60,
                tax: 0,
                total: 60,
                handwritten: false,
                confidence: 0.7,
                warnings: []
            })
        });
        assert.equal(result.vendor, 'Fallback Store');
        assert.ok(result.warnings.some(w => /tesseract fallback/i.test(w)));
    });

    it('throws 501 for ocrspace stub', async () => {
        await assert.rejects(
            () => extractBill([{ buffer: VALID_PNG, mimeType: 'image/png' }], { provider: 'ocrspace' }),
            (err) => err instanceof OcrError && err.statusCode === 501
        );
    });

    it('throws 500 for unknown provider', () => {
        assert.throws(
            () => getAdapter('unknown-engine'),
            (err) => err instanceof OcrError && err.statusCode === 500 && err.code === 'INVALID_PROVIDER'
        );
    });
});

describe('Tesseract Receipt Text Parser', () => {
    it('extracts vendor, date, items, tax, and total from raw OCR text', () => {
        const sampleText = [
            'Metro Kirana Store',
            'Invoice Date: 07/12/2026',
            'Description Qty Rate Total',
            'Basmati Rice 2 450.00 900.00',
            'Toor Dal 3 160.00 480.00',
            'Subtotal 1380.00',
            'GST 69.00',
            'Grand Total 1449.00'
        ].join('\n');

        const parsed = parseReceiptText(sampleText, 86);
        assert.equal(parsed.vendor, 'Metro Kirana Store');
        assert.equal(parsed.date, '2026-12-07');
        assert.equal(parsed.items.length, 2);
        assert.equal(parsed.items[0].name, 'Basmati Rice');
        assert.equal(parsed.items[0].qty, 2);
        assert.equal(parsed.items[0].unitPrice, 450);
        assert.equal(parsed.subtotal, 1380);
        assert.equal(parsed.tax, 69);
        assert.equal(parsed.total, 1449);
        assert.equal(parsed.confidence, 0.86);
    });

    it('parses named-month dates and single-price item lines', () => {
        const sampleText = [
            'Summit Builders Inc.',
            'Invoice Date: April 6, 2024',
            'Framing Labor 1 $3500.00 $3500.00',
            'Concrete Delivery Rs. 1,200.00',
            'Subtotal 4700.00'
        ].join('\n');

        const parsed = parseReceiptText(sampleText, 62);
        assert.equal(parsed.vendor, 'Summit Builders Inc.');
        assert.equal(parsed.date, '2024-04-06');
        assert.equal(parsed.items.length, 2);
        assert.equal(parsed.items[0].lineTotal, 3500);
        assert.equal(parsed.items[1].lineTotal, 1200);
        assert.equal(parsed.total, 4700);
        assert.ok(parsed.warnings.some(w => /moderate\/low/i.test(w)));
    });
});

describe('Gemini Provider (mocked fetch)', () => {
    it('parses valid structured JSON and sends x-goog-api-key header', async () => {
        const prevKey = process.env.GEMINI_API_KEY;
        process.env.GEMINI_API_KEY = 'test-fake-key';
        try {
            let capturedHeaders = null;
            const fakeFetch = async (_url, opts) => {
                capturedHeaders = opts.headers;
                return {
                    ok: true,
                    json: async () => ({
                        candidates: [{ content: { parts: [{ text: JSON.stringify(printedFixture) }] } }]
                    })
                };
            };

            const raw = await extractGeminiBill([{ buffer: VALID_JPEG, mimeType: 'image/jpeg' }], {
                fetchFn: fakeFetch,
                backoffMs: 1
            });
            assert.equal(capturedHeaders['x-goog-api-key'], 'test-fake-key');
            assert.equal(raw.vendor, 'Metro Kirana & General Store');
        } finally {
            if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
            else process.env.GEMINI_API_KEY = prevKey;
        }
    });

    it('retries once on 429 then succeeds, and fails cleanly on repeated 429', async () => {
        const prevKey = process.env.GEMINI_API_KEY;
        process.env.GEMINI_API_KEY = 'test-fake-key';
        try {
            let calls = 0;
            const retrySuccessFetch = async () => {
                calls++;
                if (calls === 1) return { ok: false, status: 429, json: async () => ({}) };
                return {
                    ok: true,
                    json: async () => ({
                        candidates: [{ content: { parts: [{ text: JSON.stringify(printedFixture) }] } }]
                    })
                };
            };
            const res = await extractGeminiBill([{ buffer: VALID_PNG, mimeType: 'image/png' }], {
                fetchFn: retrySuccessFetch,
                backoffMs: 1
            });
            assert.equal(calls, 2);
            assert.equal(res.vendor, 'Metro Kirana & General Store');

            const always429Fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
            await assert.rejects(
                () => extractGeminiBill([{ buffer: VALID_PNG, mimeType: 'image/png' }], {
                    fetchFn: always429Fetch,
                    backoffMs: 1
                }),
                (err) => err instanceof OcrError && err.statusCode === 429 && /busy/i.test(err.message)
            );
        } finally {
            if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
            else process.env.GEMINI_API_KEY = prevKey;
        }
    });

    it('retries once on invalid JSON then fails clearly with 422', async () => {
        const prevKey = process.env.GEMINI_API_KEY;
        process.env.GEMINI_API_KEY = 'test-fake-key';
        try {
            let calls = 0;
            const badJsonFetch = async () => {
                calls++;
                return {
                    ok: true,
                    json: async () => ({ candidates: [{ content: { parts: [{ text: '{not-json' }] } }] })
                };
            };
            await assert.rejects(
                () => extractGeminiBill([{ buffer: VALID_PNG, mimeType: 'image/png' }], {
                    fetchFn: badJsonFetch,
                    backoffMs: 1
                }),
                (err) => err instanceof OcrError && err.statusCode === 422 && err.code === 'INVALID_MODEL_OUTPUT'
            );
            assert.equal(calls, 2);
        } finally {
            if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
            else process.env.GEMINI_API_KEY = prevKey;
        }
    });

    it('maps TimeoutError to 504 OCR_TIMEOUT', async () => {
        const prevKey = process.env.GEMINI_API_KEY;
        process.env.GEMINI_API_KEY = 'test-fake-key';
        try {
            const timeoutFetch = async () => {
                const err = new Error('The operation was aborted due to timeout');
                err.name = 'TimeoutError';
                throw err;
            };
            await assert.rejects(
                () => extractGeminiBill([{ buffer: VALID_PNG, mimeType: 'image/png' }], {
                    fetchFn: timeoutFetch,
                    backoffMs: 1
                }),
                (err) => err instanceof OcrError && err.statusCode === 504 && err.code === 'OCR_TIMEOUT'
            );
        } finally {
            if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
            else process.env.GEMINI_API_KEY = prevKey;
        }
    });
});

describe('POST /api/ocr/scan Route Validation', () => {
    function startTestServer() {
        const app = express();
        app.use('/api/ocr', createOcrRouter({
            extractBillFn: (imgs) => extractBill(imgs, { provider: 'mock' }),
            rateLimiterOptions: { maxRequests: 100 }
        }));
        return new Promise((resolve) => {
            const server = app.listen(0, () => {
                const { port } = server.address();
                resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
            });
        });
    }

    it('rejects empty upload, wrong file type, >3 files, and >4MB file, and accepts valid PNG', async () => {
        const { server, baseUrl } = await startTestServer();
        try {
            // 1. No files
            const rEmpty = await fetch(`${baseUrl}/api/ocr/scan`, { method: 'POST', body: new FormData() });
            assert.equal(rEmpty.status, 400);
            assert.equal((await rEmpty.json()).code, 'NO_FILES');

            // 2. Wrong file type (spoofed PNG)
            const fdBad = new FormData();
            fdBad.append('images', new Blob([Buffer.from('hello world text')], { type: 'image/png' }), 'bad.png');
            const rBad = await fetch(`${baseUrl}/api/ocr/scan`, { method: 'POST', body: fdBad });
            assert.equal(rBad.status, 400);
            assert.equal((await rBad.json()).code, 'INVALID_FILE_TYPE');

            // 3. Too many files (4 files)
            const fdMany = new FormData();
            for (let i = 0; i < 4; i++) {
                fdMany.append('images', new Blob([VALID_PNG], { type: 'image/png' }), `p${i}.png`);
            }
            const rMany = await fetch(`${baseUrl}/api/ocr/scan`, { method: 'POST', body: fdMany });
            assert.equal(rMany.status, 400);
            assert.equal((await rMany.json()).code, 'TOO_MANY_FILES');

            // 4. Too big (> 4 MB)
            const bigBuf = Buffer.concat([VALID_PNG, Buffer.alloc(4 * 1024 * 1024 + 100)]);
            const fdBig = new FormData();
            fdBig.append('images', new Blob([bigBuf], { type: 'image/png' }), 'big.png');
            const rBig = await fetch(`${baseUrl}/api/ocr/scan`, { method: 'POST', body: fdBig });
            assert.equal(rBig.status, 413);
            assert.equal((await rBig.json()).code, 'PAYLOAD_TOO_LARGE');

            // 5. Valid PNG
            const fdOk = new FormData();
            fdOk.append('images', new Blob([VALID_PNG], { type: 'image/png' }), 'bill.png');
            const rOk = await fetch(`${baseUrl}/api/ocr/scan`, { method: 'POST', body: fdOk });
            assert.equal(rOk.status, 200);
            const body = await rOk.json();
            assert.equal(body.currency, 'INR');
            assert.equal(body.items.length, 3);
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    });
});
