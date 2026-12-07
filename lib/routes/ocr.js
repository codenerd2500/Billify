const express = require('express');
const multer = require('multer');
const { OcrError } = require('../ocr/errors');
const { MAX_FILES, MAX_TOTAL_BYTES, validateImages } = require('../ocr/validate');
const { extractBill } = require('../ocr/adapter');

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
