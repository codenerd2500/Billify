const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const multer = require('multer');
const { OcrError } = require('../ocr/errors');
const { MAX_FILES, MAX_TOTAL_BYTES, validateImages } = require('../ocr/validate');
const { extractBill, getProviderName } = require('../ocr/adapter');
const { DEFAULT_GEMINI_MODEL } = require('../ocr/gemini');
const { connectDB } = require('../db');

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 15;

/**
 * Simple in-memory per-IP rate limiter.
 * NOTE: On Vercel serverless, memory is per-warm-instance and resets on cold starts,
 * so this provides basic burst protection rather than strict global enforcement.
 */
function createRateLimiter({ windowMs = RATE_LIMIT_WINDOW_MS, maxRequests = RATE_LIMIT_MAX_REQUESTS } = {}) {
    const hits = new Map();

    return function rateLimit(req, res, next) {
        const ip = (req.headers['x-forwarded-for'] || req.ip || 'unknown').toString().split(',')[0].trim();
        const now = Date.now();
        const entry = hits.get(ip);

        if (!entry || now > entry.resetAt) {
            hits.set(ip, { count: 1, resetAt: now + windowMs });
            return next();
        }

        if (entry.count >= maxRequests) {
            return res.status(429).json({
                error: 'Too many scan requests. Please wait a minute and try again.',
                code: 'RATE_LIMITED'
            });
        }

        entry.count += 1;
        return next();
    };
}

function createOcrRouter({ extractBillFn = extractBill, rateLimiterOptions } = {}) {
    const router = express.Router();
    const rateLimit = createRateLimiter(rateLimiterOptions);

    const upload = multer({
        storage: multer.memoryStorage(),
        limits: {
            files: MAX_FILES,
            fileSize: MAX_TOTAL_BYTES
        }
    });

    const handleUpload = (req, res, next) => {
        upload.array('images', MAX_FILES)(req, res, (err) => {
            if (!err) return next();

            if (err instanceof multer.MulterError) {
                if (err.code === 'LIMIT_FILE_SIZE') {
                    return res.status(413).json({
                        error: 'File exceeds the 4 MB server upload limit.',
                        code: 'PAYLOAD_TOO_LARGE'
                    });
                }
                if (err.code === 'LIMIT_FILE_COUNT') {
                    return res.status(400).json({
                        error: `Maximum ${MAX_FILES} images allowed per scan.`,
                        code: 'TOO_MANY_FILES'
                    });
                }
                return res.status(400).json({
                    error: 'Invalid upload request. Send images under the "images" field.',
                    code: err.code || 'UPLOAD_ERROR'
                });
            }

            return next(err);
        });
    };

    router.get('/health', async (_req, res) => {
        const issues = [];
        const provider = getProviderName();
        const validProviders = ['gemini', 'tesseract', 'mock', 'ocrspace', 'ocrspace-stub'];
        if (!validProviders.includes(provider)) {
            issues.push(`Invalid OCR_PROVIDER "${provider}". Use one of: gemini, tesseract, mock.`);
        }

        const model = String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
        const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
        const hasGeminiKey = Boolean(apiKey);
        const fallbackEnabled = process.env.OCR_FALLBACK !== 'false';

        // 1. Check Gemini API connectivity, key validity, and model availability
        const gemini = {
            configured: hasGeminiKey,
            model,
            reachable: false,
            error: null
        };

        if (!hasGeminiKey) {
            if (provider === 'gemini') {
                issues.push('GEMINI_API_KEY is missing in environment variables.');
            }
        } else {
            try {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`;
                const resp = await fetch(url, {
                    method: 'GET',
                    headers: { 'x-goog-api-key': apiKey },
                    signal: AbortSignal.timeout(5000)
                });
                if (resp.ok) {
                    gemini.reachable = true;
                } else {
                    const errBody = await resp.json().catch(() => ({}));
                    const detail = errBody?.error?.message || `HTTP ${resp.status}`;
                    gemini.error = detail;
                    issues.push(`Gemini API check failed (${resp.status}): ${detail}`);
                }
            } catch (err) {
                gemini.error = err.message;
                issues.push(`Gemini API unreachable: ${err.message}`);
            }
        }

        // 2. Check MongoDB connectivity (for /api/items and /api/record)
        const hasMongoUri = Boolean(String(process.env.MONGODB_URI || '').trim());
        const mongodb = {
            configured: hasMongoUri,
            connected: false,
            error: null
        };

        if (!hasMongoUri) {
            issues.push('MONGODB_URI is not set (only needed for /api/items and /api/record).');
        } else {
            try {
                await connectDB({ requireUri: true });
                mongodb.connected = true;
            } catch (err) {
                mongodb.error = err.message;
                issues.push(`MongoDB connection failed: ${err.message}`);
            }
        }

        // 3. Check Tesseract serverless temp directory & cached traineddata
        const tmpDir = os.tmpdir();
        let tmpWritable = false;
        try {
            fs.accessSync(tmpDir, fs.constants.W_OK);
            tmpWritable = true;
        } catch {
            issues.push(`Temp directory "${tmpDir}" is not writable for Tesseract cache.`);
        }
        const tesseract = {
            fallbackEnabled,
            tmpDir,
            tmpWritable,
            traineddataCached: fs.existsSync(path.join(tmpDir, 'eng.traineddata'))
        };

        res.status(issues.length ? 200 : 200).json({
            ok: issues.length === 0,
            issues,
            ocr: {
                provider,
                fallbackEnabled
            },
            gemini,
            mongodb,
            tesseract
        });
    });

    router.post('/scan', rateLimit, handleUpload, async (req, res) => {
        try {
            const images = validateImages(req.files);
            const result = await extractBillFn(images);
            res.json(result);
        } catch (err) {
            if (err instanceof OcrError) {
                return res.status(err.statusCode).json({
                    error: err.message,
                    code: err.code
                });
            }
            console.error('Unexpected OCR error:', err.message);
            return res.status(500).json({
                error: 'Failed to process bill scan.',
                code: 'INTERNAL_ERROR'
            });
        }
    });

    return router;
}

module.exports = { createOcrRouter };
