const { parseNumber, normalizeDate } = require('./validate');

const MONTH_MAP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12
};

const SKIP_VENDOR_RE = /^(tax\s*invoice|invoice|receipt|cash\s*memo|bill|estimate|draft|original|duplicate|page\s*\d+|gstin|tel|ph|phone|mobile|date|invoice\s*(no|number|#))/i;
const HEADER_LINE_RE = /\b(description|item\s*name|particulars|qty|quantity|rate|unit\s*price|price|amount|total)\b.*\b(qty|quantity|rate|price|amount|total)\b/i;
const METADATA_LINE_RE = /^(invoice\s*(date|no|number|#)|date\b|bill\s*to|client\b|customer\b|address\b|gstin\b|pan\b|ph\b|phone\b|tel\b|email\b|notes?:|terms\b|thank\s*you)/i;

function extractDateFromText(text) {
    // 1. YYYY-MM-DD or DD/MM/YYYY or DD-MM-YYYY
    const numericMatch = text.match(/\b(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})\b/);
    if (numericMatch) {
        const normalized = normalizeDate(numericMatch[1]);
        if (normalized) return normalized;
    }

    // 2. "April 6, 2024" or "Apr 6 2024"
    const mdyMatch = text.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/);
    if (mdyMatch) {
        const month = MONTH_MAP[mdyMatch[1].toLowerCase()];
        if (month) {
            return `${mdyMatch[3]}-${String(month).padStart(2, '0')}-${String(Number(mdyMatch[2])).padStart(2, '0')}`;
        }
    }

    // 3. "6 April 2024" or "06-Apr-2024"
    const dmyNamedMatch = text.match(/\b(\d{1,2})[\s\-]([A-Za-z]{3,9})[\s\-,]+(\d{4})\b/);
    if (dmyNamedMatch) {
        const month = MONTH_MAP[dmyNamedMatch[2].toLowerCase()];
        if (month) {
            return `${dmyNamedMatch[3]}-${String(month).padStart(2, '0')}-${String(Number(dmyNamedMatch[1])).padStart(2, '0')}`;
        }
    }

    return null;
}

function cleanAmountToken(token) {
    if (!token) return null;
    const cleaned = token.replace(/[$₹]/g, '').replace(/^(?:rs\.?|inr)\s*/i, '');
    return parseNumber(cleaned);
}

function extractNumbersInLine(line) {
    const matches = line.match(/-?\s*(?:rs\.?|inr|₹|\$)?\s*\d[\d,]*(?:\.\d{1,2})?/gi) || [];
    const nums = [];
    for (const m of matches) {
        const val = cleanAmountToken(m.replace(/\s+/g, ''));
        if (val !== null) nums.push({ raw: m, value: val, index: line.indexOf(m) });
    }
    return nums;
}

function extractVendor(lines) {
    for (const line of lines.slice(0, 6)) {
        const cleaned = line.replace(/\b(draft|original|copy)\b/gi, '').trim();
        if (!cleaned || cleaned.length < 2) continue;
        if (SKIP_VENDOR_RE.test(cleaned)) continue;
        if (/^\d[\d\s\-\/.,:]+$/.test(cleaned)) continue;
        return cleaned;
    }
    return null;
}

function parseItemLine(line) {
    // Match trailing numeric columns: [name] [qty] [unitPrice] [lineTotal]
    // Supports optional "x" or "@" between qty and unitPrice
    const cleanedLine = line.replace(/\s*[x×@]\s*/gi, ' ');

    // 3 trailing numbers: name, qty, unitPrice, lineTotal
    const threeCol = cleanedLine.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s+(?:rs\.?|inr|₹|\$)?\s*(-?[\d,]+(?:\.\d{1,2})?)\s+(?:rs\.?|inr|₹|\$)?\s*(-?[\d,]+(?:\.\d{1,2})?)$/i);
    if (threeCol) {
        const name = threeCol[1].trim();
        const qty = parseNumber(threeCol[2]);
        const unitPrice = parseNumber(threeCol[3]);
        const lineTotal = parseNumber(threeCol[4]);
        if (name.length >= 2 && qty !== null && unitPrice !== null && lineTotal !== null) {
            return { name, qty, unitPrice, lineTotal };
        }
    }

    // 2 trailing numbers: name, qty, lineTotal
    const twoCol = cleanedLine.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s+(?:rs\.?|inr|₹|\$)?\s*(-?[\d,]+(?:\.\d{1,2})?)$/i);
    if (twoCol) {
        const name = twoCol[1].trim();
        const qty = parseNumber(twoCol[2]);
        const lineTotal = parseNumber(twoCol[3]);
        if (name.length >= 2 && qty !== null && qty > 0 && qty <= 1000 && lineTotal !== null) {
            const unitPrice = Math.round((lineTotal / qty) * 100) / 100;
            return { name, qty, unitPrice, lineTotal };
        }
    }

    // 1 trailing currency/decimal number: name, lineTotal
    const oneCol = cleanedLine.match(/^([A-Za-z][A-Za-z0-9\s\-&().,/]+?)\s+(?:rs\.?|inr|₹|\$)\s*(-?[\d,]+(?:\.\d{1,2})?)$/i);
    if (oneCol) {
        const name = oneCol[1].trim();
        const lineTotal = parseNumber(oneCol[2]);
        if (name.length >= 2 && lineTotal !== null) {
            return { name, qty: 1, unitPrice: lineTotal, lineTotal };
        }
    }

    return null;
}

/**
 * Parse raw OCR text (from Tesseract) into the standard Billify receipt shape.
 * @param {string} rawText
 * @param {number} avgConfidence 0..100 from Tesseract
 */
function parseReceiptText(rawText, avgConfidence = 70) {
    const lines = String(rawText || '')
        .split(/\r?\n/)
        .map(l => l.replace(/\s+/g, ' ').trim())
        .filter(Boolean);

    const confidence = Math.min(1, Math.max(0, Math.round(avgConfidence) / 100));
    const vendor = extractVendor(lines);
    const date = extractDateFromText(rawText || '');

    let subtotal = null;
    let tax = null;
    let total = null;
    let taxSum = 0;
    let foundTax = false;

    const items = [];
    let inTable = false;

    for (const line of lines) {
        if (HEADER_LINE_RE.test(line)) {
            inTable = true;
            continue;
        }

        // Summary lines
        if (/\bsub[\s\-]?total\b/i.test(line)) {
            const nums = extractNumbersInLine(line);
            if (nums.length) subtotal = nums[nums.length - 1].value;
            inTable = false;
            continue;
        }

        if (/\b(cgst|sgst|igst|gst|vat|tax)\b/i.test(line) && !/\bgstin\b/i.test(line)) {
            const nums = extractNumbersInLine(line);
            if (nums.length) {
                taxSum += nums[nums.length - 1].value;
                foundTax = true;
            }
            continue;
        }

        if (/\b(grand\s*total|net\s*total|total\s*amount|amount\s*payable|balance\s*due|total)\b/i.test(line) && !/\bsub[\s\-]?total\b/i.test(line)) {
            const nums = extractNumbersInLine(line);
            if (nums.length) total = nums[nums.length - 1].value;
            inTable = false;
            continue;
        }

        if (METADATA_LINE_RE.test(line)) continue;

        const parsed = parseItemLine(line);
        if (parsed) {
            items.push({
                ...parsed,
                confidence
            });
        } else if (inTable && /^[A-Za-z]/.test(line) && !/\d/.test(line)) {
            // Stop table parsing once we hit prose notes after items
            inTable = false;
        }
    }

    if (foundTax) {
        tax = Math.round(taxSum * 100) / 100;
    }

    if (total === null && subtotal !== null) {
        total = Math.round((subtotal + (tax || 0)) * 100) / 100;
    }

    const warnings = [];
    if (confidence < 0.7) {
        warnings.push('Tesseract OCR confidence is moderate/low — please review numbers and item names.');
    }

    return {
        vendor,
        date,
        currency: 'INR',
        items,
        subtotal,
        tax,
        total,
        handwritten: false,
        confidence,
        warnings
    };
}

module.exports = {
    parseReceiptText,
    extractDateFromText,
    extractVendor,
    parseItemLine
};
