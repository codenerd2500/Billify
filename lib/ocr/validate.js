const { OcrError } = require('./errors');

const MAX_FILES = 3;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024; // 4 MB hard limit (Vercel serverless body cap is ~4.5 MB)
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Detect image MIME type from magic bytes. Returns null if not JPEG, PNG, or WEBP.
 * @param {Buffer} buffer
 * @returns {string|null}
 */
function detectImageMime(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return 'image/jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
        buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
    ) {
        return 'image/png';
    }

    // WEBP: "RIFF" .... "WEBP"
    if (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
        return 'image/webp';
    }

    return null;
}

/**
 * Reject truncated images before passing them to OCR workers.
 * Full decoding is provider-specific; these checks catch common corrupt uploads
 * that only pass the MIME magic-byte check.
 */
function hasCompleteImageStructure(buffer, mime) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;

    if (mime === 'image/jpeg') {
        if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return false;
        const endOffset = buffer.length - 2;
        return buffer[endOffset] === 0xff && buffer[endOffset + 1] === 0xd9;
    }

    if (mime === 'image/png') {
        if (buffer.length < 45) return false;
        if (buffer.subarray(12, 16).toString('ascii') !== 'IHDR') return false;

        let offset = 8;
        let foundIend = false;
        while (offset + 12 <= buffer.length) {
            const length = buffer.readUInt32BE(offset);
            const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
            offset += 12 + length;
            if (type === 'IEND') {
                foundIend = true;
                break;
            }
        }
        return foundIend && offset <= buffer.length;
    }

    if (mime === 'image/webp') {
        if (buffer.length < 20) return false;
        if (buffer.subarray(0, 4).toString('ascii') !== 'RIFF') return false;
        if (buffer.subarray(8, 12).toString('ascii') !== 'WEBP') return false;

        const declaredSize = buffer.readUInt32LE(4);
        if (declaredSize + 8 > buffer.length) return false;

        const chunkType = buffer.subarray(12, 16).toString('ascii');
        return ['VP8 ', 'VP8L', 'VP8X'].includes(chunkType);
    }

    return false;
}

/**
 * Validate uploaded image files (count, total size, declared MIME, and magic bytes).
 * @param {Array<{ buffer: Buffer, mimetype?: string, size?: number }>} files
 * @returns {Array<{ buffer: Buffer, mimeType: string }>}
 */
function validateImages(files) {
    if (!Array.isArray(files) || files.length === 0) {
        throw new OcrError('Please upload at least one bill image.', 400, 'NO_FILES');
    }

    if (files.length > MAX_FILES) {
        throw new OcrError(`Maximum ${MAX_FILES} images allowed per scan.`, 400, 'TOO_MANY_FILES');
    }

    let totalBytes = 0;
    const validated = [];

    for (const file of files) {
        if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
            throw new OcrError('Uploaded file is empty or unreadable.', 400, 'EMPTY_FILE');
        }

        totalBytes += file.buffer.length;
        if (totalBytes > MAX_TOTAL_BYTES) {
            throw new OcrError('Total upload size exceeds the 4 MB server limit.', 413, 'PAYLOAD_TOO_LARGE');
        }

        const declaredMime = String(file.mimetype || '').toLowerCase();
        const detectedMime = detectImageMime(file.buffer);

        if (!ALLOWED_MIMES.has(declaredMime) || !detectedMime || declaredMime !== detectedMime) {
            throw new OcrError(
                'Unsupported or invalid image format. Only JPEG, PNG, and WEBP images are allowed.',
                400,
                'INVALID_FILE_TYPE'
            );
        }

        if (!hasCompleteImageStructure(file.buffer, detectedMime)) {
            throw new OcrError(
                'The uploaded image appears to be truncated or corrupted. Please export or re-save it, then try again.',
                422,
                'UNREADABLE_IMAGE'
            );
        }

        validated.push({ buffer: file.buffer, mimeType: detectedMime });
    }

    return validated;
}

/**
 * Parse numbers including Indian currency formatting ("Rs. 50", "₹1,00,000.50", etc.).
 * @param {*} value
 * @returns {number|null}
 */
function parseNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') {
        return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
    }
    if (typeof value === 'string') {
        const cleaned = value
            .replace(/(?:rs\.?|inr|₹)/gi, '')
            .replace(/,/g, '')
            .replace(/\s+/g, '')
            .trim();
        if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
        const num = Number(cleaned);
        return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
    }
    return null;
}

/**
 * Clamp a confidence value to [0, 1].
 */
function clampConfidence(value, fallback = 0.5) {
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(1, Math.max(0, Math.round(num * 100) / 100));
}

/**
 * Normalize date strings into YYYY-MM-DD or null.
 */
function normalizeDate(value) {
    if (!value || typeof value !== 'string') return null;
    const trimmed = value.trim();

    // Already YYYY-MM-DD
    const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (isoMatch) {
        const [, y, m, d] = isoMatch;
        return formatValidDate(Number(y), Number(m), Number(d));
    }

    // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (common on Indian bills)
    const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (dmyMatch) {
        const day = Number(dmyMatch[1]);
        const month = Number(dmyMatch[2]);
        let year = Number(dmyMatch[3]);
        if (year < 100) year += 2000;
        return formatValidDate(year, month, day);
    }

    return null;
}

function formatValidDate(year, month, day) {
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
        return null;
    }
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function approxEqual(a, b) {
    const tolerance = Math.max(1, Math.abs(b) * 0.02);
    return Math.abs(a - b) <= tolerance;
}

/**
 * Normalize raw OCR output into the standard Billify result shape and attach math/quality warnings.
 * Never silently mutates extracted numbers to force them to add up.
 */
function normalizeAndValidate(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const warnings = Array.isArray(src.warnings)
        ? src.warnings.filter(w => typeof w === 'string' && w.trim()).map(w => w.trim())
        : [];

    const addWarning = (msg) => {
        if (!warnings.includes(msg)) warnings.push(msg);
    };

    const vendor = typeof src.vendor === 'string' && src.vendor.trim() ? src.vendor.trim() : null;
    const date = normalizeDate(src.date);
    const handwritten = Boolean(src.handwritten);
    const confidence = clampConfidence(src.confidence, 0.5);

    const rawItems = Array.isArray(src.items) ? src.items : [];
    const items = rawItems
        .filter(item => item && typeof item === 'object')
        .map(item => {
            const name = typeof item.name === 'string' ? item.name.trim() : '';
            const qty = parseNumber(item.qty);
            const unitPrice = parseNumber(item.unitPrice);
            const lineTotal = parseNumber(item.lineTotal);
            const itemConfidence = clampConfidence(item.confidence, confidence);
            return {
                name: name || 'Unnamed item',
                qty,
                unitPrice,
                lineTotal,
                confidence: itemConfidence
            };
        });

    const subtotal = parseNumber(src.subtotal);
    const tax = parseNumber(src.tax);
    const total = parseNumber(src.total);

    if (items.length === 0) {
        addWarning('No line items could be extracted. Please add items manually.');
    }

    let itemsSum = 0;
    let hasAnyLineTotal = false;

    for (const item of items) {
        if (item.qty !== null && item.unitPrice !== null && item.lineTotal !== null) {
            const expectedLine = Math.round(item.qty * item.unitPrice * 100) / 100;
            if (!approxEqual(expectedLine, item.lineTotal)) {
                addWarning(
                    `Item "${item.name}": qty (${item.qty}) × unit price (${item.unitPrice}) = ${expectedLine.toFixed(2)}, but bill shows ${item.lineTotal.toFixed(2)}.`
                );
            }
        }
        if (item.lineTotal !== null) {
            itemsSum += item.lineTotal;
            hasAnyLineTotal = true;
        }
    }
    itemsSum = Math.round(itemsSum * 100) / 100;

    if (hasAnyLineTotal && subtotal !== null && !approxEqual(itemsSum, subtotal)) {
        addWarning(`Sum of item totals (${itemsSum.toFixed(2)}) does not match subtotal (${subtotal.toFixed(2)}).`);
    }

    if (total !== null && (hasAnyLineTotal || subtotal !== null)) {
        const base = subtotal !== null ? subtotal : itemsSum;
        const expectedTotal = Math.round((base + (tax || 0)) * 100) / 100;
        if (!approxEqual(expectedTotal, total)) {
            addWarning(`Calculated total (${expectedTotal.toFixed(2)}) does not match bill total (${total.toFixed(2)}).`);
        }
    }

    if (handwritten) {
        addWarning('Handwritten bill detected — please double check all values.');
    }

    if (confidence < 0.6) {
        addWarning('Low overall scan confidence — please review all fields carefully.');
    }

    return {
        vendor,
        date,
        currency: 'INR',
        items,
        subtotal,
        tax,
        total,
        handwritten,
        confidence,
        warnings
    };
}

module.exports = {
    MAX_FILES,
    MAX_TOTAL_BYTES,
    ALLOWED_MIMES,
    detectImageMime,
    hasCompleteImageStructure,
    validateImages,
    parseNumber,
    normalizeDate,
    normalizeAndValidate
};
