/**
 * Custom error class for OCR pipeline with HTTP status codes and user-friendly messages.
 */
class OcrError extends Error {
    constructor(message, statusCode = 500, code = 'OCR_ERROR') {
        super(message);
        this.name = 'OcrError';
        this.statusCode = statusCode;
        this.code = code;
    }
}

module.exports = { OcrError };
