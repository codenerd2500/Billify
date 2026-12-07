const express = require('express');
const cors = require('cors');
const { connectDB } = require('./db');
const { createBillingRouter } = require('./routes/billing');
const { createOcrRouter } = require('./routes/ocr');

/**
 * Create configured Express app shared by local server.js and Vercel api/index.js.
 * @param {{ requireMongoUri?: boolean, mountLegacyRootRoutes?: boolean }} options
 */
function createApp({ requireMongoUri = true, mountLegacyRootRoutes = false } = {}) {
    const app = express();

    app.use(cors());
    app.use(express.json());

    const requireDB = async (req, res, next) => {
        try {
            await connectDB({ requireUri: requireMongoUri });
            next();
        } catch (err) {
            console.error('DB Connection error:', err);
            res.status(500).json({ error: 'DB Connection Error: ' + err.message });
        }
    };

    app.use('/api/ocr', createOcrRouter());

    const billingRouter = createBillingRouter(requireDB);
    app.use('/api', billingRouter);

    // Local frontend (script.js) calls root paths like /items when on localhost:3000
    if (mountLegacyRootRoutes) {
        app.use('/', billingRouter);
    }

    return app;
}

module.exports = { createApp };
