const { OcrError } = require('./errors');
const { normalizeAndValidate } = require('./validate');
const geminiProvider = require('./gemini');
const mockProvider = require('./mock');
const ocrspaceProvider = require('./ocrspace');

const PROVIDERS = {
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
            `Unknown OCR_PROVIDER "${key}". Expected one of: gemini, mock, ocrspace.`,
            500,
            'INVALID_PROVIDER'
        );
    }
    return { name: key, extractBill: provider.extractBill };
}

/**
 * Extract structured bill data from validated images using the configured OCR provider,
 * then normalize and validate totals.
 * @param {Array<{ buffer: Buffer, mimeType: string }>} images
 * @param {{ provider?: string, providerOptions?: object }} options
 */
async function extractBill(images, options = {}) {
    const adapter = getAdapter(options.provider);
    const rawResult = await adapter.extractBill(images, options.providerOptions);
    return normalizeAndValidate(rawResult);
}

module.exports = {
    getProviderName,
    getAdapter,
    extractBill
};
