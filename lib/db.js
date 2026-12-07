const mongoose = require('mongoose');

const DEFAULT_LOCAL_URI = 'mongodb://127.0.0.1:27017/bill_maker_db';
let isConnected = false;

/**
 * Connect to MongoDB with connection caching for serverless reuse.
 * @param {{ uri?: string, requireUri?: boolean }} options
 */
async function connectDB({ uri, requireUri = true } = {}) {
    if (isConnected && mongoose.connection.readyState === 1) {
        return mongoose.connection;
    }

    const mongoUri = uri || process.env.MONGODB_URI || (requireUri ? '' : DEFAULT_LOCAL_URI);
    if (!mongoUri) {
        throw new Error('MONGODB_URI environment variable is missing.');
    }

    await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 5000
    });
    isConnected = true;
    return mongoose.connection;
}

module.exports = { connectDB, DEFAULT_LOCAL_URI };
