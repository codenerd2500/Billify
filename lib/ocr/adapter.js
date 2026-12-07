const { OcrError } = require('./errors');
const { normalizeAndValidate } = require('./validate');
const tesseractProvider = require('./tesseract');
const geminiProvider = require('./gemini');
const mockProvider = require('./mock');
const ocrspaceProvider = require('./ocrspace');

const PROVIDERS = {
    tesseract: tesseractProvider,
    gemini: geminiProvider,
    mock: mockProvider,
    ocrspace: ocrspaceProvider,
    'ocrspace-stub': ocrspaceProvider
};

function getProviderName(override) {
    return String(override || process.env.OCR_PROVIDER || 'gemini').trim().toLowerCase();
}

function getAdapter(providerName) {
    const key = getProviderName(providerName);
    const provider = PROVIDERS[key];
    if (!provider) {
        throw new OcrError(
            `Unknown OCR_PROVIDER "${key}". Expected one of: gemini, tesseract, mock, ocrspace.`,
            500,
            'INVALID_PROVIDER'
        );
    }
    return { name: key, extractBill: provider.extractBill };
}

/**
 * Extract structured bill data from validated images using the configured OCR provider,
 * automatically falling back to Tesseract if Gemini fails (unless disabled).
 * @param {Array<{ buffer: Buffer, mimeType: string }>} images
 * @param {{ provider?: string, providerOptions?: object, allowFallback?: boolean, primaryFn?: Function, fallbackFn?: Function }} options
 */
async function extractBill(images, options = {}) {
    const adapter = getAdapter(options.provider);
    const allowFallback = options.allowFallback !== false && process.env.OCR_FALLBACK !== 'false';
    const runPrimary = options.primaryFn || adapter.extractBill;

    let rawResult;
    let usedFallback = false;

    try {
        rawResult = await runPrimary(images, options.providerOptions);
    } catch (err) {
        if (adapter.name === 'gemini' && allowFallback) {
            const runFallback = options.fallbackFn || tesseractProvider.extractBill;
            rawResult = await runFallback(images, options.providerOptions);
            usedFallback = true;
        } else {
            throw err;
        }
    }

    const normalized = normalizeAndValidate(rawResult);
    if (usedFallback) {
        normalized.warnings.unshift('Gemini OCR was unavailable; used local Tesseract fallback — please verify all fields.');
    }
    return normalized;
}

module.exports = {
    getProviderName,
    getAdapter,
    extractBill
};
