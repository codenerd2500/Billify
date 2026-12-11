const os = require('os');
const { createWorker } = require('tesseract.js');
const { OcrError } = require('./errors');
const { parseReceiptText } = require('./textParser');

const TESSERACT_TIMEOUT_MS = 20000;

function withTimeout(promise, ms, message) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => {
                reject(new OcrError(message, 504, 'TESSERACT_TIMEOUT'));
            }, ms);
        })
    ]).finally(() => clearTimeout(timer));
}

/**
 * Extract bill data locally using Tesseract.js (no API key required).
 * @param {Array<{ buffer: Buffer, mimeType: string }>} images
 */
async function extractBill(images) {
    let worker;
    try {
        worker = await withTimeout(
            createWorker('eng', 1, {
                cachePath: os.tmpdir(),
                workerPath: require.resolve('tesseract.js/src/worker-script/node/index.js'),
                errorHandler: (err) => {
                    console.error('Tesseract worker error:', err);
                }
            }),
            TESSERACT_TIMEOUT_MS,
            'Local OCR initialization timed out. Please configure GEMINI_API_KEY or try again.'
        );
        const texts = [];
        let confSum = 0;

        for (const img of images) {
            const { data } = await withTimeout(
                worker.recognize(img.buffer),
                TESSERACT_TIMEOUT_MS,
                'Local OCR timed out while reading the image. Please try a smaller or clearer image.'
            );
            if (data && data.text) {
                texts.push(data.text);
            }
            confSum += typeof data?.confidence === 'number' ? data.confidence : 0;
        }

        const combinedText = texts.join('\n').trim();
        if (!combinedText) {
            throw new OcrError(
                'No readable text found in the image. Please try a clearer, well-lit photo.',
                422,
                'UNREADABLE_IMAGE'
            );
        }

        const avgConfidence = images.length > 0 ? confSum / images.length : 0;
        return parseReceiptText(combinedText, avgConfidence);
    } catch (err) {
        if (err instanceof OcrError) throw err;
        throw new OcrError(
            'Local OCR failed to process this image. Please try a clearer JPEG or PNG photo.',
            500,
            'TESSERACT_ERROR'
        );
    } finally {
        if (worker) {
            try {
                await worker.terminate();
            } catch {
                // ignore worker cleanup error
            }
        }
    }
}

module.exports = { extractBill };
