const { OcrError } = require('./errors');

// Current recommended Flash model per Gemini API docs (overridable via GEMINI_MODEL)
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT_MS = 18000;
const RATE_LIMIT_BACKOFF_MS = 1500;

const RESPONSE_SCHEMA = {
    type: 'OBJECT',
    properties: {
        vendor: { type: 'STRING', nullable: true, description: 'Store or vendor name as written on the bill, or null if unreadable.' },
        date: { type: 'STRING', nullable: true, description: 'Bill date in YYYY-MM-DD format, or null if missing/unreadable.' },
        currency: { type: 'STRING', description: 'Currency code, use INR for Indian bills.' },
        items: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    name: { type: 'STRING', description: 'Item name exactly as written on the bill.' },
                    qty: { type: 'NUMBER', nullable: true, description: 'Quantity as a plain number, or null if unreadable.' },
                    unitPrice: { type: 'NUMBER', nullable: true, description: 'Unit price as a plain number, or null if unreadable.' },
                    lineTotal: { type: 'NUMBER', nullable: true, description: 'Line total as a plain number, or null if unreadable.' },
                    confidence: { type: 'NUMBER', description: 'Confidence from 0.0 to 1.0 for this line item.' }
                },
                required: ['name', 'confidence']
            }
        },
        subtotal: { type: 'NUMBER', nullable: true, description: 'Subtotal before tax as a plain number, or null.' },
        tax: { type: 'NUMBER', nullable: true, description: 'Total tax (e.g. GST or CGST+SGST combined) as a plain number, or null.' },
        total: { type: 'NUMBER', nullable: true, description: 'Final bill total as a plain number, or null.' },
        handwritten: { type: 'BOOLEAN', description: 'True if the bill is handwritten or contains significant handwritten entries.' },
        confidence: { type: 'NUMBER', description: 'Overall extraction confidence from 0.0 to 1.0.' },
        warnings: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'Any legibility or ambiguity notes.'
        }
    },
    required: ['currency', 'items', 'handwritten', 'confidence', 'warnings']
};

const EXTRACTION_PROMPT = [
    'You are an accurate bill and receipt OCR extractor for Indian billing.',
    'Read the attached bill image(s) — they may be PRINTED or HANDWRITTEN, or multi-page.',
    'Rules:',
    '1. Extract vendor, date (convert to YYYY-MM-DD if present), line items, subtotal, tax, and total.',
    '2. Handle Indian formats: Rs, Rs., ₹, INR, GST / CGST + SGST (sum CGST+SGST into tax if separate), and Indian digit grouping like 1,00,000.',
    '3. Return ALL numeric fields as plain numbers (no currency symbols, no commas).',
    '4. Keep item names exactly as written on the bill.',
    '5. If a field or number is unreadable or uncertain, set it to null and lower the confidence score — NEVER invent or guess values.',
    '6. NEVER fabricate line items that are not visible on the bill. If the image is blank or not a bill, return an empty items array, confidence 0, and a warning.',
    '7. Set handwritten=true if the bill is handwritten.'
].join('\n');

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function callGeminiOnce({ apiKey, model, payload, fetchFn }) {
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
    const response = await fetchFn(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    if (!response.ok) {
        let errorDetail = '';
        try {
            const errJson = await response.json();
            errorDetail = errJson?.error?.message || '';
        } catch {
            // ignore non-JSON error body
        }
        const err = new Error(errorDetail || `Gemini API returned HTTP ${response.status}`);
        err.httpStatus = response.status;
        throw err;
    }

    return response.json();
}

function parseGeminiResponse(data) {
    if (data?.promptFeedback?.blockReason) {
        throw new OcrError(
            'This image could not be processed by the scanner. Please try a clearer photo of the bill.',
            422,
            'BLOCKED_IMAGE'
        );
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text || typeof text !== 'string') {
        const err = new Error('Empty response from Gemini');
        err.isInvalidJson = true;
        throw err;
    }

    try {
        return JSON.parse(text);
    } catch {
        const err = new Error('Invalid JSON returned by Gemini');
        err.isInvalidJson = true;
        throw err;
    }
}

/**
 * Extract bill data using Google Gemini API (REST).
 * @param {Array<{ buffer: Buffer, mimeType: string }>} images
 * @param {{ fetchFn?: typeof fetch, backoffMs?: number }} options
 */
async function extractBill(images, { fetchFn = fetch, backoffMs = RATE_LIMIT_BACKOFF_MS } = {}) {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        throw new OcrError(
            'GEMINI_API_KEY is not configured on the server.',
            500,
            'MISSING_API_KEY'
        );
    }

    const model = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;

    const parts = [
        { text: EXTRACTION_PROMPT },
        ...images.map(img => ({
            inlineData: {
                mimeType: img.mimeType,
                data: img.buffer.toString('base64')
            }
        }))
    ];

    const payload = {
        contents: [{ parts }],
        generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
            temperature: 0.1
        }
    };

    let retriedRateLimit = false;
    let retriedJson = false;

    while (true) {
        try {
            const data = await callGeminiOnce({ apiKey, model, payload, fetchFn });
            return parseGeminiResponse(data);
        } catch (err) {
            if (err instanceof OcrError) {
                throw err;
            }

            if (err.name === 'TimeoutError' || err.name === 'AbortError') {
                throw new OcrError(
                    'Bill scan timed out. Please try again with a clearer or smaller image.',
                    504,
                    'OCR_TIMEOUT'
                );
            }

            if (err.httpStatus === 429) {
                if (!retriedRateLimit) {
                    retriedRateLimit = true;
                    await sleep(backoffMs);
                    continue;
                }
                throw new OcrError(
                    'Scanner is busy, try again shortly.',
                    429,
                    'RATE_LIMITED'
                );
            }

            if (err.isInvalidJson) {
                if (!retriedJson) {
                    retriedJson = true;
                    continue;
                }
                throw new OcrError(
                    'Could not read structured data from this bill image. Please try a clearer photo.',
                    422,
                    'INVALID_MODEL_OUTPUT'
                );
            }

            if (err.httpStatus === 400) {
                if (/model|unexpected model/i.test(err.message)) {
                    throw new OcrError(
                        `Invalid GEMINI_MODEL "${model}". Use a valid Gemini model such as "gemini-2.5-flash".`,
                        500,
                        'INVALID_MODEL'
                    );
                }
                if (/api key|api_key/i.test(err.message)) {
                    throw new OcrError(
                        'Invalid GEMINI_API_KEY configured on the server.',
                        500,
                        'INVALID_API_KEY'
                    );
                }
                throw new OcrError(
                    'The image could not be read. Please upload a clear JPEG, PNG, or WEBP photo.',
                    400,
                    'UNREADABLE_IMAGE'
                );
            }

            if (err.httpStatus === 401 || err.httpStatus === 403) {
                throw new OcrError(
                    'OCR service authentication failed on the server.',
                    502,
                    'PROVIDER_AUTH_ERROR'
                );
            }

            if (err.httpStatus === 404) {
                throw new OcrError(
                    `Gemini model "${model}" is not available. Update GEMINI_MODEL (e.g. "${DEFAULT_GEMINI_MODEL}").`,
                    500,
                    'MODEL_NOT_FOUND'
                );
            }

            throw new OcrError(
                'Bill scanning failed due to an upstream service error. Please try again.',
                502,
                'UPSTREAM_ERROR'
            );
        }
    }
}

module.exports = {
    DEFAULT_GEMINI_MODEL,
    RESPONSE_SCHEMA,
    extractBill
};
